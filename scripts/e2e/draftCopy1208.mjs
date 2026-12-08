// 点検表の「原稿」：学生の原稿の写しを、学生の画面で別のタブに開く（見るだけ。依頼者の選択 2026-12-08 mockups/v137 案A）。
// これだけを流すときは node scripts/e2e/run.mjs draftCopy1208
// - 「PDF 12/10」の横に「原稿」（写しのある学生だけ）。押すと、学生のツールが ?copy=1 で別のタブに開く
// - 上の帯：見るだけ・原稿の写し 氏名（学籍番号）・いつの原稿・写真は灰色の枠・閉じる
// - 写真は同じ大きさの灰色の枠。PDF のボタンの代わりに「これは写しです…」。書き換えても、読み込み直すと写しに戻る
// - 学生の原稿（この端末のふだんの入れ物）には触れない。ほかの学生の「原稿」を押すと、同じタブで開き直す
// - 管理ページから開いていないときは、管理ページから開くよう知らせる
// 画面の写真は poc-output/draftCopy1208/ に置く
import { mkdirSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { readFileSync } from 'node:fs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = 'poc-output/draftCopy1208'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** 帯の氏名（姓と名の間は半角の空白1つ：CopyBanner.tsx） */
const bandName = (name) => name.replace(/[\s　]+/g, ' ')
const fixture = JSON.parse(readFileSync(new URL('./config-fixture.json', import.meta.url), 'utf8'))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
/** 紙面が落ち着くまで待つ */
const ready = (p) => p.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
/** その名前の IndexedDB の、原稿（current）の氏名（なければ null） */
const savedName = (p, db) =>
  p.evaluate(
    (db) =>
      new Promise((resolve) => {
        const req = indexedDB.open(db)
        req.onsuccess = () => {
          const d = req.result
          if (!d.objectStoreNames.contains('report')) return resolve(null)
          const get = d.transaction('report').objectStore('report').get('current')
          get.onsuccess = () => resolve(get.result?.basicInfo?.name ?? null)
          get.onerror = () => resolve(null)
        }
        req.onerror = () => resolve(null)
      }),
    db,
  )
/** このページが、手元のサーバーのほかに読みに行った所 */
const outsideRequests = (p) => p.evaluate((origin) => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')), new URL(APP).origin)
/** 写しのタブの様子 */
const copyView = (p) =>
  p.evaluate(async () => {
    const { allImages } = await window.__import('model/storage.ts')
    const r = window.__editor.getSnapshot().report
    const images = await allImages()
    // 写真の画像の色（枠の内側の 20% の所。灰色の枠なら #d5d9df）
    const colors = await Promise.all(
      images.map(async (img) => {
        const bitmap = await createImageBitmap(img.blob)
        const c = new OffscreenCanvas(bitmap.width, bitmap.height)
        const ctx = c.getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        const d = ctx.getImageData(Math.floor(bitmap.width * 0.2), Math.floor(bitmap.height * 0.2), 1, 1).data
        return { id: img.id, rgb: [d[0], d[1], d[2]].join(','), w: img.widthPx, h: img.heightPx, ratio: bitmap.width / bitmap.height }
      }),
    )
    return {
      band: document.querySelector('.copy-band')?.textContent ?? '',
      top: document.querySelector('.app')?.getBoundingClientRect().top ?? 0,
      name: r.basicInfo.name,
      studentId: r.basicInfo.studentId,
      paragraphs: r.body.flatMap((c) => c.blocks).filter((b) => b.type === 'paragraph').length,
      images: colors,
      exportButton: !!document.querySelector('.side .export'),
      note: document.querySelector('.copy-note')?.textContent ?? '',
      chip: !!document.querySelector('.side .meta-chip, .drive-chip'),
      tour: !!document.querySelector('.tour, .guide'),
      login: !!document.querySelector('.login-over'),
    }
  })

await withEdge(async (browser) => {
  const context = await browser.createBrowserContext()
  // ふだんのツールで、学生の原稿をこの端末に置いておく（写しと混ざらないことを確かめるため）
  const student = await context.newPage()
  await stubConfig(student)
  student.on('dialog', (d) => d.accept())
  await student.setViewport({ width: 1366, height: 768 })
  await student.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0' })
  await ready(student)
  await student.evaluate(() => window.__editor.update((r) => ({ ...r, basicInfo: { ...r.basicInfo, name: '本物の学生' } })))
  await sleep(1500)
  check('（準備）ふだんのツールの原稿が、この端末に保存された', (await savedName(student, 'sotsugyo-seisaku-report')) === '本物の学生')

  // 管理ページの点検表（管理者）
  const admin = await context.newPage()
  admin.on('pageerror', (e) => console.log('pageerror(admin):', e.message))
  await admin.setViewport({ width: 1440, height: 900 })
  // 試験用サーバーの保存：決まった年度の設定と、映画・舞台衣装のコースの点検表
  await admin.goto(`${APP}/admin.html`, { waitUntil: 'networkidle0' })
  await admin.evaluate((config) => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('sotsugyo-admin')) localStorage.removeItem(key)
    localStorage.setItem('sotsugyo-admin-mock', JSON.stringify({ years: [{ year: config.fiscalYear, status: '公開中', config, updatedAt: new Date().toISOString(), updatedBy: 'admin@example.ac.jp' }], history: [] }))
    localStorage.setItem('sotsugyo-admin-mock-checksheets', JSON.stringify({ [`${config.fiscalYear}:film-stage-costume`]: 'about:blank#sheet' }))
    localStorage.setItem('sotsugyo-admin-check-course', 'film-stage-costume')
  }, fixture)
  await admin.goto(`${APP}/admin.html?view=check`, { waitUntil: 'networkidle0' })
  await admin.waitForSelector('.ck-ta tbody tr', { timeout: 30000 })
  await sleep(300)
  const rows = await admin.evaluate(() =>
    [...document.querySelectorAll('.ck-ta:not(.assign) tbody tr:not(.gh)')].map((tr) => ({
      name: tr.querySelector('.nm')?.textContent ?? '',
      pdf: tr.querySelector('.ck-pdf')?.textContent ?? '',
      draft: tr.querySelector('.ck-draft')?.textContent ?? '',
      sameCell: !!tr.querySelector('.ck-pdfs .ck-pdf + .ck-draft'),
    })),
  )
  const withDraft = rows.filter((r) => r.draft)
  check(
    '点検表の「PDF 12/10」の横に「原稿」（写しのある学生だけ。PDF のない学生・写しがまだない学生には出ない）',
    withDraft.length >= 3 && withDraft.every((r) => r.draft === '原稿' && r.pdf.startsWith('PDF') && r.sameCell) && rows.some((r) => r.pdf && !r.draft) && rows.filter((r) => !r.pdf).every((r) => !r.draft),
    rows.map((r) => `${r.name}:${r.pdf}${r.draft ? '+原稿' : ''}`).join(' | '),
  )
  await admin.screenshot({ path: `${OUT}/1-admin-table.png` })

  // 「原稿」を押すと、別のタブで ?copy=1 が開く
  const first = withDraft[0]
  let opened = browser.waitForTarget((t) => t.url().includes('copy=1'), { timeout: 20000 })
  await admin.evaluate((name) => [...document.querySelectorAll('.ck-ta tbody tr')].find((tr) => tr.querySelector('.nm')?.textContent === name).querySelector('.ck-draft').click(), first.name)
  const copyTarget = await opened
  const copy = await copyTarget.page()
  copy.on('pageerror', (e) => console.log('pageerror(copy):', e.message))
  await copy.setViewport({ width: 1366, height: 768 })
  await ready(copy)
  await copy.waitForSelector('.copy-band', { timeout: 30000 })
  await sleep(800)
  const url = new URL(copy.url())
  check('押すと、学生のツールが ?copy=1（開くたびの合言葉つき）で別のタブに開く', url.searchParams.get('copy') === '1' && /^[0-9a-f]{32}$/.test(url.searchParams.get('k') ?? ''), url.search)
  let view = await copyView(copy)
  check(
    '上の帯に「見るだけ」「原稿の写し 氏名（学籍番号）」「いつの原稿」「写真は灰色の枠」「閉じる」。画面は帯の下から',
    view.band.startsWith('見るだけ') && view.band.includes(`原稿の写し　${bandName(first.name)}（`) && /月\d+日 \d+:\d\d に ?(PDF を作った|ツールを開いた)ときの原稿/.test(view.band) && view.band.includes('写真は灰色の枠で出しています') && view.band.endsWith('閉じる') && view.top >= 30,
    `${view.band} / top ${view.top}`,
  )
  check('写しの原稿が開く（その学生の氏名・本文の段落）', view.name === first.name && view.paragraphs >= 1, JSON.stringify({ name: view.name, paragraphs: view.paragraphs }))
  check(
    '写真は、もとの写真と同じ縦横の比の灰色の枠',
    view.images.length >= 1 && view.images.every((i) => i.rgb === '213,217,223' && Math.abs(i.ratio - i.w / i.h) < 0.01),
    JSON.stringify(view.images),
  )
  check('PDF のボタンの代わりに「これは写しです。ここで書き換えても、学生の原稿には届きません。」', !view.exportButton && view.note === 'これは写しです。ここで書き換えても、学生の原稿には届きません。', JSON.stringify({ exportButton: view.exportButton, note: view.note }))
  check('写しのタブは、ログインを求めず、はじめての案内も出さない', !view.login && !view.tour, JSON.stringify({ login: view.login, tour: view.tour }))
  await copy.screenshot({ path: `${OUT}/2-copy-opened.png` })

  // 書き換えても、読み込み直すと写しに戻る
  await copy.evaluate(() => window.__editor.update((r) => ({ ...r, basicInfo: { ...r.basicInfo, name: '書き換えた名前' } })))
  await sleep(1500)
  const t0 = Date.now()
  await copy.reload({ waitUntil: 'networkidle0' })
  await ready(copy)
  await copy.waitForSelector('.copy-band', { timeout: 30000 })
  const reopened = await copy.evaluate(() => window.__editor.getSnapshot().report.basicInfo.name)
  check('ここで書き換えても、読み込み直すと写しのまま（管理ページを待たずに、すぐ開く）', reopened === first.name && Date.now() - t0 < 20000, `${reopened}・${Date.now() - t0}ms`)

  // 学生の原稿（ふだんの入れ物）は、そのまま
  check('ふだんの入れ物の学生の原稿は変わらない（写しは、写しの入れ物にだけ）', (await savedName(copy, 'sotsugyo-seisaku-report')) === '本物の学生' && (await savedName(copy, 'sotsugyo-seisaku-report-copy')) === first.name)
  const outside = await outsideRequests(copy)
  check('写しのタブは、手元のサーバーのほかにつながない（Google・Apps Script など）', outside.length === 0, outside.slice(0, 3).join(' '))

  // ほかの学生の「原稿」：同じタブで開き直す
  const second = withDraft[1]
  const pagesBefore = (await context.pages()).length
  await admin.bringToFront()
  await admin.evaluate((name) => [...document.querySelectorAll('.ck-ta tbody tr')].find((tr) => tr.querySelector('.nm')?.textContent === name).querySelector('.ck-draft').click(), second.name)
  await copy.waitForFunction((name) => document.querySelector('.copy-band')?.textContent.includes(name), { timeout: 30000 }, bandName(second.name))
  await ready(copy)
  view = await copyView(copy)
  check(
    'ほかの学生の「原稿」を押すと、同じタブで、その学生の写しに開き直す',
    (await context.pages()).length === pagesBefore && view.name === second.name && view.band.includes(`原稿の写し　${bandName(second.name)}（`) && /に ?(PDF を作った|ツールを開いた)ときの原稿/.test(view.band),
    `${(await context.pages()).length - pagesBefore}タブ増 / ${view.name} / ${view.band}`,
  )
  await copy.screenshot({ path: `${OUT}/3-copy-second.png` })

  // スマホの幅：帯は短く（説明の文を省く）
  await copy.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await sleep(800)
  const phone = await copy.evaluate(() => ({ notes: [...document.querySelectorAll('.copy-band .trial-note')].map((n) => getComputedStyle(n).display), button: document.querySelector('.copy-band .trial-reset').getBoundingClientRect().right, note: document.querySelector('.copy-note')?.textContent ?? '' }))
  check('スマホの幅では、帯の説明の文を省き、「閉じる」は画面の中', phone.notes.every((d) => d === 'none') && phone.button <= 390, JSON.stringify(phone))
  await copy.screenshot({ path: `${OUT}/4-copy-phone.png` })

  // カードの見せ方：学生を押したときの窓にも「原稿」
  await admin.bringToFront()
  await admin.evaluate(() => [...document.querySelectorAll('.ck button')].find((b) => b.textContent.trim() === 'カード').click())
  await admin.waitForSelector('.ck-card', { timeout: 10000 })
  await admin.evaluate((name) => [...document.querySelectorAll('.ck-card')].find((c) => c.textContent.includes(name)).click(), first.name)
  await admin.waitForSelector('.ck-panel', { timeout: 10000 })
  const panel = await admin.evaluate(() => document.querySelector('.ck-panel .ck-draft')?.textContent ?? '')
  check('カードの見せ方の、学生を押したときの窓にも「原稿」', panel === '原稿', panel)
  await admin.screenshot({ path: `${OUT}/5-admin-panel.png` })

  // 「閉じる」でタブを閉じる
  await copy.bringToFront()
  await copy.click('.copy-band .trial-reset')
  await sleep(1000)
  check('帯の「閉じる」で、写しのタブを閉じる', copy.isClosed(), String(copy.isClosed()))
  await context.close()

  // 管理ページから開いていない：知らせる
  const fresh = await browser.createBrowserContext()
  const none = await fresh.newPage()
  await none.goto(`${APP}/?copy=1`, { waitUntil: 'networkidle0' })
  await none.waitForSelector('.trial-missing', { timeout: 60000 })
  check('管理ページから開いていないと、「管理ページの点検表の「原稿」から開いて」と知らせる', /管理ページの点検表の「原稿」から開いてください/.test(await none.evaluate(() => document.querySelector('.trial-missing').textContent)))
  await none.screenshot({ path: `${OUT}/6-copy-missing.png` })
  await fresh.close()
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
process.exitCode = failed ? 1 : 0
