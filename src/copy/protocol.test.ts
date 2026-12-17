import { describe, expect, it } from 'vitest'
import { currentConfig } from '../config'
import { draftCopyOf, draftCopyText } from '../drive/draftCopy'
import { migrateReport } from '../model/migrate'
import { copyMode, scoped } from '../model/scope'
import { FROM_ADMIN, newNonce } from '../template/protocol'
import { DEV_TRIAL_SAMPLE } from '../trial/devSample'
import { copyKeyOf, copyToolUrls, copyWhen, isCopyMessage, readCopyPayload } from './protocol'

const draft = (kind: 'pdf' | 'open' = 'pdf') => draftCopyText(draftCopyOf(migrateReport(JSON.parse(JSON.stringify(DEV_TRIAL_SAMPLE.report))), [], kind, new Date(2026, 11, 10, 14, 5)))!

describe('原稿の写し（点検表の「原稿」）のやり取り', () => {
  it('写しで開く URL は、ツールの URL に ?copy=1 と開くたびの合言葉だけを付ける（前の ? や # は外す）', () => {
    const nonce = newNonce()
    const { href, origin } = copyToolUrls('https://example.github.io/tool/?x=1#a', nonce)
    expect(href).toBe(`https://example.github.io/tool/?copy=1&k=${nonce}`)
    expect(origin).toBe('https://example.github.io')
    expect(copyKeyOf(new URL(href).search)).toBe(nonce)
    // 形の違う合言葉は使わない
    expect(copyKeyOf('?copy=1&k=abc')).toBe('')
    expect(copyKeyOf('?copy=1')).toBe('')
  })

  it('受け取ったもの：使える年度の設定・崩れていない写し・氏名と学籍番号がそろっていれば受け取る', () => {
    const ok = readCopyPayload({ config: currentConfig, draft: draft(), name: ' 文化　花子 ', studentId: '00ZZ0123' })
    expect(ok?.config.fiscalYear).toBe(currentConfig.fiscalYear)
    expect(ok?.copy.report.basicInfo.name).toBe('文化　花子')
    expect(ok?.name).toBe('文化　花子')
    expect(readCopyPayload({ config: { ...currentConfig, courses: 'x' }, draft: draft(), name: 'a', studentId: 'b' })).toBeNull()
    expect(readCopyPayload({ config: currentConfig, draft: '{"v":2}', name: 'a', studentId: 'b' })).toBeNull()
    expect(readCopyPayload({ config: currentConfig, draft: draft(), name: 'あ'.repeat(101), studentId: 'b' })).toBeNull()
    expect(readCopyPayload({ config: currentConfig, draft: draft(), name: 'a' })).toBeNull()
    expect(readCopyPayload(null)).toBeNull()
  })

  it('ツールが受け取る知らせは、管理ページの印・copy・決まった形の合言葉のものだけ', () => {
    const nonce = newNonce()
    expect(isCopyMessage({ source: FROM_ADMIN, type: 'copy', nonce, payload: {} })).toBe(true)
    expect(isCopyMessage({ source: FROM_ADMIN, type: 'trial', nonce, payload: {} })).toBe(false)
    expect(isCopyMessage({ source: 'someone', type: 'copy', nonce, payload: {} })).toBe(false)
    expect(isCopyMessage({ source: FROM_ADMIN, type: 'copy', nonce: 'short', payload: {} })).toBe(false)
  })

  it('上の帯の「いつの原稿か」：PDF を作ったとき・ツールを開いたとき', () => {
    expect(copyWhen({ kind: 'pdf', at: new Date(2026, 11, 10, 14, 5).toISOString() })).toBe('12月10日 14:05 に PDF を作ったとき')
    expect(copyWhen({ kind: 'open', at: new Date(2026, 0, 9, 9, 0).toISOString() })).toBe('1月9日 9:00 にツールを開いたとき')
    expect(copyWhen({ kind: 'check', at: new Date(2026, 11, 17, 18, 30).toISOString() })).toBe('12月17日 18:30 に確かめ用の PDF を作ったとき')
  })

  it('ふだん（?copy=1 でない）は、この端末に保存する名前を変えない', () => {
    expect(copyMode).toBe(false)
    expect(scoped('sotsugyo-seisaku-report')).toBe('sotsugyo-seisaku-report')
  })
})
