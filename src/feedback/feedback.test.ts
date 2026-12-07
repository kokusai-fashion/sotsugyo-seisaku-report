import { describe, expect, it, vi } from 'vitest'
import { deviceText, ignorableError, inAppBrowser, recentErrors, reportProblem, summaryOf, watchErrors } from './feedback'

describe('困ったこと・おかしいことを知らせる', () => {
  it('端末の説明は、画面の種類・OS・ブラウザ・画面の大きさだけ', () => {
    expect(deviceText('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', false, 1440, 900)).toBe('パソコンの画面・Windows・Chrome（画面 1440×900）')
    expect(deviceText('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', true, 390, 844)).toBe('スマホの画面・iPhone・Safari（画面 390×844）')
    expect(deviceText('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0', false, 1366, 768)).toContain('Edge')
  })
  it('アプリの中の画面（LINE など）で開いているときは、端末の説明にそう書く（Google がログインをさせないことがある）', () => {
    const line = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0'
    expect(deviceText(line, true, 390, 844)).toBe('スマホの画面・iPhone・LINE のアプリの中（画面 390×844）')
    expect(inAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0')).toBe('Instagram のアプリの中')
    expect(inAppBrowser('Mozilla/5.0 (Linux; Android 14; SH-M26 Build/x; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36')).toBe('アプリの中')
    expect(inAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')).toBe('アプリの中')
    // ふつうのブラウザ（iPhone の Chrome も Safari の名前を持つ）は、今までどおり
    expect(deviceText('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', true, 390, 844)).toBe('スマホの画面・iPhone・Chrome（画面 390×844）')
    expect(inAppBrowser('Mozilla/5.0 (Linux; Android 14; SH-M26) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('')
  })
  it('ツールが受け止めたエラー（ログインできなかったなど）も、見張っている間は窓口に送る', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const send = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ ok: true })))
    reportProblem('見張る前のエラー')
    const stop = watchErrors(() => ({ version: 'v1', device: 'スマホの画面・iPhone・LINE のアプリの中（画面 390×844）', page: '' }), 'https://example.test/api', send as unknown as typeof fetch)
    reportProblem('ログインでつまずいた（closed）：ログインの窓が閉じられました', 'popup_closed Popup window closed')
    stop()
    reportProblem('見張りをやめたあとのエラー')
    vi.unstubAllGlobals()
    expect(send).toHaveBeenCalledTimes(1)
    const body = JSON.parse(String(send.mock.calls[0][1]?.body))
    expect(body).toMatchObject({ action: 'errorLog', version: 'v1', message: 'ログインでつまずいた（closed）：ログインの窓が閉じられました', stack: 'popup_closed Popup window closed' })
    expect(body.device).toContain('LINE のアプリの中')
    expect(recentErrors()).toContain('ログインでつまずいた（closed）：ログインの窓が閉じられました')
  })
  it('書いた内容のはじめ（知らせに出す）は 24字まで', () => {
    expect(summaryOf('表の写真の入れ方が分かりません')).toBe('表の写真の入れ方が分かりません')
    expect(summaryOf('あ'.repeat(30))).toBe(`${'あ'.repeat(24)}…`)
    expect(summaryOf(' 改行\nあり ')).toBe('改行 あり')
  })
  it('中身の分からないエラー・拡張機能のエラー・害のない知らせは送らない', () => {
    expect(ignorableError('Script error.', '')).toBe(true)
    expect(ignorableError('ResizeObserver loop completed with undelivered notifications.', '')).toBe(true)
    expect(ignorableError('x is undefined', 'at f (chrome-extension://abc/x.js:1:1)')).toBe(true)
    expect(ignorableError('TypeError: a is null', 'at render (index-abc.js:1:2)')).toBe(false)
  })
})
