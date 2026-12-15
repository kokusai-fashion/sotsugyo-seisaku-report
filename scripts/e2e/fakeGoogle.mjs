// Google のログインとドライブの偽物（本物の Google には一切つながない）。
// ドライブへの保存の通しテスト（drive.mjs）と、使い方の手引きの画面の画像（make-guides.mjs）で使う。

/** 偽物のドライブ（ファイルはこの中だけに置く）。email：ログインしたことにするアカウント */
export function fakeDrive(email = '00zz901@bunka-wu.ac.jp') {
  const files = new Map()
  let seq = 0
  let clock = Date.now()
  // 学生のアカウント（@ より前は学籍番号の小文字）。pdfCopies：学科の Apps Script（配信の窓口）に届いた PDF の控え（PDF の中身は先頭と大きさだけ）。
  // uploadDelay：ファイルを送るのに、わざと時間をかける（ミリ秒。「置いています…」の表示を見るため）。
  // delay：どの呼び出しにも、わざと時間をかける（ミリ秒。ログイン・読み込み直すときの「待つ間の表示」を見るため。waiting.mjs）
  // apiPosts：PDF の控えのほかの窓口（学生の名簿 register・点検表の行 checkStatus・touchAfterFinal）。checkRow：checkStatus に返す自分の行（null はまだ載っていない）
  // gisFail：Google のログインの部品（gsi/client）を、はじめのこの回数だけ読み込めなかったことにする。gisDelay：部品を返すのを、わざと遅らせる（ミリ秒）。
  // gisLoads：部品を読み込もうとした回数（loginLog1207.mjs）
  // lastPdf：checkStatus に返す、名簿の最後の PDF（{ at, errorsKnown, draft }。null は PDF なし。前の PDF のエラー・原稿の写しをあとから送る：drive.mjs）
  // myDraft：自分の原稿の写し（先生のフォルダの「原稿の写し」。JSON の文字。null はない：changeMarks1215.mjs）
  const drive = { files, email, failNext: null, logins: 0, pdfCopies: [], apiPosts: [], checkRow: null, lastPdf: null, myDraft: null, uploadDelay: 0, delay: 0, gisFail: 0, gisDelay: 0, gisLoads: 0 }
  // 1回ごとに1秒進めるが、本当の時刻より遅れない（遅れると、開き直したときの「保存 10:39」が前に出ていた時刻より古く見えた：学生の試し 8回目）
  const now = () => new Date((clock = Math.max(Date.now(), clock + 1000))).toISOString()
  const meta = (f) => ({ id: f.id, name: f.name, size: String(f.content?.length ?? 0), modifiedTime: f.modifiedTime, appProperties: f.appProperties })
  const unquote = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  const matches = (f, q) => {
    const name = q.match(/name = '((?:\\.|[^'])*)'/)
    const mime = q.match(/mimeType = '((?:\\.|[^'])*)'/)
    const parent = q.match(/'([^']+)' in parents/)
    return (!name || f.name === unquote(name[1])) && (!mime || f.mimeType === unquote(mime[1])) && (!parent || f.parents.includes(parent[1])) && (!/trashed = false/.test(q) || !f.trashed)
  }
  const create = (m, content) => {
    const f = { id: `f${++seq}`, name: m.name, mimeType: m.mimeType ?? 'application/octet-stream', parents: m.parents ?? ['root'], appProperties: m.appProperties, trashed: false, modifiedTime: now(), content }
    files.set(f.id, f)
    return f
  }
  const multipart = (body, contentType) => {
    const boundary = contentType.match(/boundary=(.+)$/)[1]
    // 画像など文字でない中身は、base64 で渡ってくる
    const binary = !body.includes(`--${boundary}`)
    const text = binary ? Buffer.from(body, 'base64').toString('latin1') : body
    const [first, second] = text.split(`--${boundary}`).filter((p) => p.trim() && p.trim() !== '--')
    const part = (p) => p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, '')
    const metadata = JSON.parse(binary ? Buffer.from(part(first), 'latin1').toString('utf8') : part(first))
    return { metadata, content: Buffer.from(part(second), binary ? 'latin1' : 'utf8') }
  }
  /** ドライブの API の1回の呼び出しに答える（[状態, 返す中身, 中身の種類]） */
  drive.answer = async (method, url, headers, body) => {
    const u = new URL(url)
    if (drive.delay) await new Promise((resolve) => setTimeout(resolve, drive.delay))
    if (drive.failNext) {
      const status = drive.failNext
      drive.failNext = null
      return [status, { error: { code: status, message: 'fake error', errors: [{ reason: status === 401 ? 'authError' : 'backendError' }] } }]
    }
    if (drive.uploadDelay && u.pathname.startsWith('/upload/')) await new Promise((resolve) => setTimeout(resolve, drive.uploadDelay))
    if (u.pathname === '/drive/v3/about') return [200, { user: { emailAddress: drive.email }, storageQuota: { usage: '1000' } }]
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const q = u.searchParams.get('q') ?? ''
      const list = [...files.values()].filter((f) => matches(f, q)).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
      return [200, { files: list.map(meta) }]
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') return [200, meta(create(JSON.parse(body), Buffer.alloc(0)))]
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const { metadata, content } = multipart(body, headers['content-type'])
      return [200, meta(create(metadata, content))]
    }
    const upload = u.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/)
    if (upload && method === 'PATCH') {
      const f = files.get(upload[1])
      if (!f) return [404, { error: { code: 404, errors: [{ reason: 'notFound' }] } }]
      const { metadata, content } = multipart(body, headers['content-type'])
      f.content = content
      // 名前を送ってきたら変える（書き出した PDF。名前を直して書き出し直したとき）
      if (metadata.name) f.name = metadata.name
      // 本物のドライブと同じく、appProperties は足し合わせる
      if (metadata.appProperties) f.appProperties = { ...f.appProperties, ...metadata.appProperties }
      f.modifiedTime = now()
      return [200, meta(f)]
    }
    const one = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
    if (one) {
      const f = files.get(one[1])
      if (!f) return [404, { error: { code: 404, errors: [{ reason: 'notFound' }] } }]
      if (method === 'PATCH') {
        Object.assign(f, JSON.parse(body), { modifiedTime: now() })
        return [200, { id: f.id }]
      }
      if (u.searchParams.get('alt') === 'media') return [200, f.content, f.mimeType]
      return [200, { ...meta(f), trashed: f.trashed }]
    }
    return [400, { error: { code: 400, message: `unknown ${method} ${u.pathname}` } }]
  }
  /** ドライブの原稿（原稿.json の中身） */
  drive.report = () => {
    const f = [...files.values()].find((x) => x.name === '原稿.json' && !x.trashed)
    return f ? JSON.parse(f.content.toString('utf8')) : null
  }
  /** 「卒業制作報告書」フォルダに置いた PDF（書き出した PDF。app/useDrivePdf.ts）：名前・置き場所のフォルダの名前・印・中身の先頭と大きさ・最後に変わった時刻 */
  drive.pdfs = () =>
    [...files.values()]
      .filter((f) => f.mimeType === 'application/pdf' && !f.trashed)
      .map((f) => ({ id: f.id, name: f.name, folder: f.parents.map((p) => files.get(p)?.name ?? p).join(','), appProperties: f.appProperties, head: f.content.subarray(0, 5).toString('latin1'), bytes: f.content.length, modifiedTime: f.modifiedTime }))
  return drive
}

/**
 * Google のログインの部品（偽物）：押すとすぐ許可が出る。
 * 窓を開いた回数（__logins）と、そのときの指定（__loginOptions：prompt・hint）を覚えておく。
 * __fakeExpiresIn（秒）を入れておくと、その長さの許可を出す（ふだんは1時間）。
 * __fakeLoginError（'popup_closed' など）を入れておくと、許可を出さずに、窓が閉じられた・開けなかったことにする
 */
export const FAKE_GIS = `window.google = window.google || {};
window.google.accounts = { oauth2: {
  initTokenClient: (cfg) => ({ requestAccessToken: (options) => { window.__logins = (window.__logins || 0) + 1; (window.__loginOptions = window.__loginOptions || []).push(options || {}); if (window.__fakeLoginError) { const type = window.__fakeLoginError; return setTimeout(() => cfg.error_callback && cfg.error_callback({ type: type, message: 'fake' }), 30) } setTimeout(() => cfg.callback({ access_token: 'fake-' + Date.now(), expires_in: window.__fakeExpiresIn || 3600, scope: 'openid email https://www.googleapis.com/auth/drive.file' }), 30) } }),
  hasGrantedAllScopes: () => true,
  revoke: (t, done) => done && done(),
} };`

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'Location' }

/**
 * ページの Google への通信を、偽物に答えさせる。
 * 学科の設定（Apps Script）は config を返す（返すたびに読むので、あとから config を書き換えると次から変わる）。
 * 同じ窓口への POST（書き出した PDF の控え。app/usePdfCopy.ts）は、中身を drive.pdfCopies に残して { ok: true } を返す
 */
export async function routeGoogle(page, drive, config) {
  await page.setRequestInterception(true)
  page.on('request', async (request) => {
    const url = request.url()
    if (/script\.google(usercontent)?\.com/.test(url)) {
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: CORS })
      if (request.method() === 'POST') {
        let data = null
        try {
          data = JSON.parse((await request.fetchPostData()) ?? '')
        } catch {
          // JSON でなければ、data は null のまま残す
        }
        // 先生の許可の仕組み（点検表）の窓口：中身を残し、checkStatus には drive.checkRow を返す（docs/設計_許可の仕組み.md）
        // エラーの記録（errorLog。ログインできなかったときなど：loginLog1207）も、ここに残す
        if (data && ['register', 'checkStatus', 'touchAfterFinal', 'errorLog', 'pdfErrors', 'draftCopy', 'myDraft'].includes(data.action)) {
          drive.apiPosts.push(data)
          const body = data.action === 'checkStatus' ? { ok: true, row: drive.checkRow, pdf: drive.lastPdf } : data.action === 'myDraft' ? { ok: true, draft: drive.myDraft } : { ok: true }
          return request.respond({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) })
        }
        const { pdf, ...fields } = data ?? {}
        drive.pdfCopies.push({
          url,
          // 窓口が受け取った時刻（名簿の「PDF の日時」）
          receivedAt: new Date().toISOString(),
          contentType: request.headers()['content-type'] ?? '',
          cookie: request.headers().cookie ?? '',
          data: data && fields,
          pdfHead: typeof pdf === 'string' ? Buffer.from(pdf.slice(0, 16), 'base64').toString('latin1') : '',
          pdfBytes: typeof pdf === 'string' ? Buffer.from(pdf, 'base64').length : 0,
        })
        return request.respond({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) })
      }
      return request.respond({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, year: config.fiscalYear, config }) })
    }
    if (url.startsWith('https://accounts.google.com/gsi/client')) {
      drive.gisLoads += 1
      if (drive.gisFail > 0) {
        drive.gisFail -= 1
        return request.abort('failed').catch(() => {})
      }
      if (drive.gisDelay) await new Promise((resolve) => setTimeout(resolve, drive.gisDelay))
      return request.respond({ status: 200, contentType: 'text/javascript', body: FAKE_GIS }).catch(() => {})
    }
    if (url.startsWith('https://www.googleapis.com/')) {
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: CORS })
      // 試しを終えて画面を閉じている途中の呼び出しは、中身が読めないことがある。答えられなくても、試しの全体は止めない
      let answer
      try {
        const body = request.hasPostData() ? ((await request.fetchPostData()) ?? '') : ''
        answer = await drive.answer(request.method(), url, request.headers(), body)
      } catch (e) {
        console.log(`偽物のドライブ：答えられませんでした（${request.method()} ${url.slice(0, 80)}）：${e.message}`)
        return request.respond({ status: 500, headers: CORS, contentType: 'application/json', body: '{}' }).catch(() => {})
      }
      const [status, data, type] = answer
      return request.respond({
        status,
        headers: CORS,
        contentType: type ?? 'application/json',
        body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
      })
    }
    return request.continue()
  })
}
