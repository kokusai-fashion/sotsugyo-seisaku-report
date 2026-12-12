import { describe, expect, it, vi } from 'vitest'
import { explainApiError, explainAuthError, explainPopupError, multipartBody, quote, saveFile, signIn, signInReady } from './driveApi'

describe('ドライブのエラーの説明', () => {
  it('大学の設定で止められているときは、そうと分かる言葉にする', () => {
    expect(explainAuthError('admin_policy_enforced')).toMatchObject({ code: 'blocked', message: expect.stringContaining('大学の管理者の設定') })
    expect(explainApiError(403, 'domainPolicy', 'The domain administrators have disabled Drive apps.')).toMatchObject({ code: 'blocked', raw: '403 domainPolicy The domain administrators have disabled Drive apps.' })
  })

  it('ツールの登録の不備・容量・期限切れ・ポップアップを見分ける', () => {
    expect(explainApiError(403, 'accessNotConfigured').code).toBe('api')
    expect(explainApiError(403, 'storageQuotaExceeded').code).toBe('quota')
    expect(explainApiError(401, '').code).toBe('expired')
    expect(explainApiError(403, 'insufficientPermissions').code).toBe('scope')
    expect(explainApiError(503, '').code).toBe('server')
    expect(explainPopupError('popup_failed_to_open').code).toBe('popup')
    expect(explainPopupError('popup_closed').message).toContain('admin_policy_enforced')
  })
})

describe('ドライブへの送り方', () => {
  it('情報と中身を1回で送る本文を作る', async () => {
    const body = await multipartBody({ name: 'a.json' }, new Blob(['{"x":1}'], { type: 'application/json' }), 'B').text()
    expect(body).toBe('--B\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"name":"a.json"}\r\n--B\r\nContent-Type: application/json\r\n\r\n{"x":1}\r\n--B--')
  })

  it('上書きするとき、rename なら名前も今の名前にする（書き出した PDF）。rename でなければ名前は送らない（原稿.json）', async () => {
    const sent: { at: string; body: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ at: `${init.method} ${url}`, body: await (init.body as Blob).text() })
      return new Response(JSON.stringify({ id: 'f1', name: 'x', modifiedTime: 't' }), { status: 200 })
    })
    try {
      const token = { accessToken: 'tok', expiresAt: Date.now() + 3600_000 }
      const content = new Blob(['%PDF-1'], { type: 'application/pdf' })
      await saveFile(token, { name: '00ZZ0123_文化花子.pdf', content, folderId: 'folder', fileId: 'f1', appProperties: { kind: 'pdf' }, rename: true })
      await saveFile(token, { name: '原稿.json', content, folderId: 'folder', fileId: 'f2', appProperties: { writer: 'w' } })
      // 本文の1つめの部分（情報）
      const metadata = (body: string) => JSON.parse(body.split('\r\n\r\n')[1].split('\r\n')[0])
      expect(sent[0].at).toMatch(/^PATCH https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\/f1\?uploadType=multipart/)
      expect(metadata(sent[0].body)).toEqual({ name: '00ZZ0123_文化花子.pdf', appProperties: { kind: 'pdf' } })
      expect(metadata(sent[1].body)).toEqual({ appProperties: { writer: 'w' } })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('大きい PDF（4MB を超える）は分けて送れる方式で送り、上書きのときも、はじめの問い合わせで名前を今の名前にする', async () => {
    const sent: { at: string; body: unknown; type?: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ at: `${init.method} ${url}`, body: init.body, type: (init.headers as Record<string, string> | undefined)?.['X-Upload-Content-Type'] })
      if (url.includes('uploadType=resumable')) return new Response('', { status: 200, headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files/f1?upload_id=u1' } })
      return new Response(JSON.stringify({ id: 'f1', name: 'x', modifiedTime: 't' }), { status: 200 })
    })
    try {
      const content = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: 'application/pdf' })
      await saveFile({ accessToken: 'tok', expiresAt: Date.now() + 3600_000 }, { name: '00ZZ0123_文化花子.pdf', content, folderId: 'folder', fileId: 'f1', appProperties: { kind: 'pdf' }, rename: true })
      expect(sent.map((s) => s.at.replace(/\?.*$/, ''))).toEqual(['PATCH https://www.googleapis.com/upload/drive/v3/files/f1', 'PUT https://www.googleapis.com/upload/drive/v3/files/f1'])
      expect(JSON.parse(sent[0].body as string)).toEqual({ name: '00ZZ0123_文化花子.pdf', appProperties: { kind: 'pdf' } })
      expect(sent[0].type).toBe('application/pdf')
      expect(sent[1].body).toBe(content)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('検索の条件に入れる名前の \' と \\ をエスケープする', () => {
    expect(quote("学生's 報告書\\")).toBe("'学生\\'s 報告書\\\\'")
  })
})

describe('ログイン（Google の窓）', () => {
  it('窓を開く準備は一度だけ作り、押したら待たずにその場で窓を開く（続けて開いたときは、どちらにも同じ返事を渡す）', async () => {
    const opened: unknown[] = []
    let answer: ((r: { access_token: string; expires_in: number; scope: string }) => void) | null = null
    const initTokenClient = vi.fn((cfg: { callback: typeof answer }) => {
      answer = cfg.callback
      return { requestAccessToken: (options: unknown) => opened.push(options) }
    })
    vi.stubGlobal('window', { google: { accounts: { oauth2: { initTokenClient, hasGrantedAllScopes: () => true, revoke: () => {} } } } })
    try {
      expect(signInReady()).toBe(true)
      const first = signIn('client', { prompt: '', hint: 'a@example.ac.jp' })
      // 待たずに、この場で窓を開いている（間に待ちが入ると、ブラウザが窓を止める）
      expect(opened).toEqual([{ prompt: '', login_hint: 'a@example.ac.jp', hint: 'a@example.ac.jp' }])
      const second = signIn('client')
      expect(opened).toEqual([{ prompt: '', login_hint: 'a@example.ac.jp', hint: 'a@example.ac.jp' }, { prompt: 'select_account' }])
      expect(initTokenClient).toHaveBeenCalledTimes(1)
      answer!({ access_token: 'tok', expires_in: 3600, scope: 'x' })
      expect((await first).accessToken).toBe('tok')
      expect((await second).accessToken).toBe('tok')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // 押したときに部品をまだ読み込めていないと、読み込みを待ってから窓を開いていたため、ブラウザが窓を止めていた（エラーの記録 2026-12-07）
  describe('部品の読み込み', () => {
    type FakeScript = { src: string; onload?: () => void; onerror?: () => void; remove: ReturnType<typeof vi.fn>; addEventListener: (type: string, fn: () => void) => void }
    const fakeScript = (): FakeScript => {
      const s: FakeScript = { src: '', remove: vi.fn(), addEventListener: (type, fn) => (type === 'load' ? (s.onload = fn) : (s.onerror = fn)) }
      return s
    }
    const fakeGoogle = (initTokenClient = vi.fn(() => ({ requestAccessToken: () => {} }))) => ({ accounts: { oauth2: { initTokenClient, hasGrantedAllScopes: () => true, revoke: () => {} } } })
    /** early：ページを開いてすぐ読み始めた部品（public/gis-start.js が window.sotsugyoGis に残すもの） */
    const setup = async (early?: { state: 'loading' | 'loaded' | 'failed'; since: number }) => {
      vi.resetModules()
      vi.useFakeTimers()
      const scripts: FakeScript[] = []
      const earlyScript = fakeScript()
      const win: { google?: unknown; sotsugyoGis?: unknown } = early ? { sotsugyoGis: { script: earlyScript, ...early } } : {}
      vi.stubGlobal('window', win)
      vi.stubGlobal('document', { createElement: fakeScript, head: { append: (s: FakeScript) => scripts.push(s) } })
      return { api: await import('./driveApi'), scripts, win, earlyScript }
    }
    const done = () => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }

    it('まだ読み込み中に押されたら、窓を開かずに、もう一度押してもらう。読み込めなければ5秒おいて読み込み直し、読み込めたら次に押したときに、すぐ窓を開く', async () => {
      const { api, scripts, win } = await setup()
      try {
        const preloading = api.preloadGis('client')
        expect(scripts).toHaveLength(1)
        expect(api.signInReady()).toBe(false)
        await expect(api.signIn('client')).rejects.toMatchObject({ code: 'notReady', message: 'ログインの準備をしています。数秒待ってから、もう一度押してください' })
        // 読み込み中のものを使い回す（もう1つ読み込み始めない）
        expect(scripts).toHaveLength(1)
        // 読み込めなかった：消して、5秒おいて読み込み直す
        scripts[0].onerror!()
        await vi.advanceTimersByTimeAsync(4999)
        expect(scripts).toHaveLength(1)
        expect(scripts[0].remove).toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(scripts).toHaveLength(2)
        // 読み込めた：窓を開く準備も先に作り、押したら待たずにその場で開く
        const opened: unknown[] = []
        const initTokenClient = vi.fn(() => ({ requestAccessToken: (options: unknown) => opened.push(options) }))
        win.google = { accounts: { oauth2: { initTokenClient, hasGrantedAllScopes: () => true, revoke: () => {} } } }
        scripts[1].onload!()
        await preloading
        expect(initTokenClient).toHaveBeenCalledTimes(1)
        expect(api.signInReady()).toBe(true)
        void api.signIn('client')
        expect(opened).toEqual([{ prompt: 'select_account' }])
      } finally {
        done()
      }
    })

    it('30秒たっても読み込めなければ、待ってもらわずに、つながりを確かめて読み込み直してもらう（押すと、もう一度読み込み始める）', async () => {
      const { api, scripts } = await setup()
      try {
        const preloading = api.preloadGis('client').catch((e: unknown) => e)
        // はじめの1回と、5秒おきに6回（30秒）
        for (let i = 0; i < 7; i++) {
          if (i) await vi.advanceTimersByTimeAsync(5000)
          expect(scripts).toHaveLength(i + 1)
          scripts[i].onerror!()
        }
        expect(await preloading).toMatchObject({ code: 'gis' })
        await vi.advanceTimersByTimeAsync(1)
        await expect(api.signIn('client')).rejects.toMatchObject({ code: 'gis', message: expect.stringContaining('インターネットにつながっているかを確かめて、ページを読み込み直してください') })
        expect(scripts).toHaveLength(8)
      } finally {
        done()
      }
    })

    // ページを開いてすぐ読み始める（前は画面ができてから読み始めていて、開いて1〜4秒で押すと「数秒待って」になっていた：エラーの記録 2026-12-07〜11）
    it('ページを開いたときに読み始めた部品があれば、それを待つ（もう1つ読み込み始めない）', async () => {
      const { api, scripts, win, earlyScript } = await setup({ state: 'loading', since: Date.now() })
      try {
        const preloading = api.preloadGis('client')
        expect(scripts).toHaveLength(0)
        expect(win.sotsugyoGis).toBeUndefined()
        const initTokenClient = vi.fn(() => ({ requestAccessToken: () => {} }))
        win.google = fakeGoogle(initTokenClient)
        earlyScript.onload!()
        await preloading
        expect(initTokenClient).toHaveBeenCalledTimes(1)
        expect(scripts).toHaveLength(0)
      } finally {
        done()
      }
    })

    it('ページを開いたときの読み込みが、もう終わっていればすぐ使い、読めなかったものは片づけて、すぐ読み込み直す', async () => {
      const loadedButEmpty = await setup({ state: 'loaded', since: Date.now() })
      try {
        // 読み終えたのに部品がない：読めなかったことにして、5秒おいて読み込み直す
        const preloading = loadedButEmpty.api.preloadGis('client')
        await vi.advanceTimersByTimeAsync(0)
        expect(loadedButEmpty.earlyScript.remove).toHaveBeenCalled()
        expect(loadedButEmpty.scripts).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(4999)
        expect(loadedButEmpty.scripts).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(loadedButEmpty.scripts).toHaveLength(1)
        loadedButEmpty.win.google = fakeGoogle()
        loadedButEmpty.scripts[0].onload!()
        await preloading
      } finally {
        done()
      }
      const failed = await setup({ state: 'failed', since: Date.now() })
      try {
        void failed.api.preloadGis('client')
        expect(failed.earlyScript.remove).toHaveBeenCalled()
        expect(failed.scripts).toHaveLength(1)
      } finally {
        done()
      }
    })

    it('ボタンを押せるようになるのは、部品の準備ができたとき。読み込めなければ、読み始めてから30秒で押せるようにする（押すと、つながりを確かめる案内）', async () => {
      const quick = await setup({ state: 'loading', since: Date.now() })
      try {
        let ready = false
        void quick.api.whenSignInReady('client').then(() => (ready = true))
        await vi.advanceTimersByTimeAsync(3000)
        expect(ready).toBe(false)
        quick.win.google = fakeGoogle()
        quick.earlyScript.onload!()
        await vi.advanceTimersByTimeAsync(0)
        expect(ready).toBe(true)
      } finally {
        done()
      }
      // ページを開いて10秒たってから待ち始めても、読み始めた時刻から数える
      const stuck = await setup({ state: 'loading', since: Date.now() - 10_000 })
      try {
        let ready = false
        void stuck.api.whenSignInReady('client').then(() => (ready = true))
        await vi.advanceTimersByTimeAsync(19_999)
        expect(ready).toBe(false)
        await vi.advanceTimersByTimeAsync(100)
        expect(ready).toBe(true)
        await expect(stuck.api.signIn('client')).rejects.toMatchObject({ code: 'gis' })
      } finally {
        done()
      }
    })
  })
})
