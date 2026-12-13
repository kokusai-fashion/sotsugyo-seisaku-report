// PDF：Safari・Firefox で、写真が描けるまで描き直す（Mac の Safari で、PDF に書き出すと写真が何枚も消えた：届いた声 1213-001）。
// これだけを流すときは node scripts/e2e/run.mjs pdfPhotos1213
// Safari の「SVG の中の写真を読み込み終える前に描いてしまう」ことは、Chrome（Edge）では起きないので、ここでは
// - Edge に Safari のふり（navigator.vendor が Apple）をさせて、写真の見つけ方・描けたかの見方が、ちゃんとした写真を「無地」と見誤らないか
//   （見誤ると、上限まで待つので遅くなる）、できる PDF が、ふだんの Edge と同じ絵か、かかる時間がどれだけ増えるかを確かめる
// - 写真を真っ白な絵にしたページ（Safari で写真が描けないままのページのまね）では、上限まで描き直してから「無地のまま」を知らせ、エラーの記録に送る
// 描き直しの判断そのもの（写真が遅れて入る場合）は、単体テスト src/pdf/pagesToPdf.test.ts で確かめる
import { readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const fixture = JSON.parse(readFileSync(new URL('./config-fixture.json', import.meta.url), 'utf8'))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const SAFARI = () => Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' })

/** 学生のツールを開き、見本の原稿（図3枚・素材表の見本3枚・作品写真1枚）にする。safari：Safari のふり */
async function openStudent(browser, safari) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (safari) await page.evaluateOnNewDocument(SAFARI)
  await page.setViewport({ width: 1366, height: 900 })
  await stubConfig(page, { courses: fixture.courses })
  await answerConfirms(page, () => true)
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 90000 })
  const ready = () => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
  await ready()
  await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt.no')
  await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
  await page.waitForSelector('.guide .g-later')
  await page.evaluate(() => document.querySelector('.guide .g-later').click())
  await ready()
  await page.evaluate(setupWriting)
  await wait(600)
  await ready()
  return { context, page }
}

/**
 * 紙面の全ページを PDF にする（「PDF を書き出す」と同じ部品）。ページごとの絵の特徴・写真の数・無地のままの写真・かかった時間。
 * whiten：'one' は、はじめの図の写真を、'all' は、すべての写真を、真っ白な絵にする（Safari で写真が描けないままのページのまね）
 */
const makePdf = (page, { whiten = '' } = {}) =>
  page.evaluate(async (whiten) => {
    const { pagesToPdf } = await window.__import('pdf/pagesToPdf.ts')
    const pages = window.__editor.pageElements()
    let whitened = -1
    if (whiten) {
      whitened = pages.findIndex((p) => p.querySelector('figure img'))
      const imgs = whiten === 'all' ? pages.flatMap((p) => [...p.querySelectorAll('img')]) : [pages[whitened].querySelector('figure img')]
      for (const img of imgs) {
        // 元の写真と同じ大きさの真っ白な絵（大きさが変わると、表の枠などの組み方が変わってしまう）
        const white = document.createElement('canvas')
        white.width = img.naturalWidth
        white.height = img.naturalHeight
        const g = white.getContext('2d')
        g.fillStyle = '#fff'
        g.fillRect(0, 0, white.width, white.height)
        img.src = white.toDataURL('image/png')
        await img.decode().catch(() => {})
      }
    }
    const photos = pages.map((p) => p.querySelectorAll('img').length)
    const prints = []
    const started = performance.now()
    const result = await pagesToPdf(pages, {
      dpi: 150,
      quality: 0.8,
      title: 'photo-check',
      onPage: ({ canvas }) => {
        const small = document.createElement('canvas')
        small.width = 60
        small.height = 85
        const ctx = small.getContext('2d')
        ctx.drawImage(canvas, 0, 0, 60, 85)
        const d = ctx.getImageData(0, 0, 60, 85).data
        let h = 0
        for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0
        prints.push(h)
      },
    })
    return { ms: Math.round(performance.now() - started), photos, prints, blank: result.blankPhotos, whitened, pageCount: result.pageCount }
  }, whiten)

await withEdge(async (browser) => {
  const edge = await openStudent(browser, false)
  const normal = await makePdf(edge.page)
  check('ふだんの Edge：写真を確かめずに書き出す（今までと同じ）', normal.blank.length === 0 && normal.pageCount > 3, `${normal.pageCount}ページ・${normal.ms}ms`)
  await edge.context.close()

  const safari = await openStudent(browser, true)
  check('Safari のふりをしている', await safari.page.evaluate(() => navigator.vendor.startsWith('Apple')))
  const as = await makePdf(safari.page)
  check('ちゃんと描けた写真を「無地のまま」と見誤らない（素材表の布の見本も）', as.blank.length === 0, JSON.stringify(as.blank))
  check('できる PDF は、ふだんの Edge と同じ絵', JSON.stringify(as.prints) === JSON.stringify(normal.prints), `${as.prints.filter((p, i) => p !== normal.prints[i]).length}ページ違う`)
  check('描けたかを確かめても、かかる時間は少ししか増えない（全ページで +3秒より少ない）', as.ms - normal.ms < 3000, `${normal.ms}ms → ${as.ms}ms`)

  // Safari で写真が描けないままのページのまね：上限（4秒）まで描き直してから、無地のままを知らせる
  const stuck = await makePdf(safari.page, { whiten: 'one' })
  check('写真が描けないままのページは、待つ時間の上限まで描き直してから「無地のまま」と知らせる（そのページの1枚だけ）', stuck.blank.length === 1 && stuck.blank[0].page === stuck.whitened + 1 && stuck.blank[0].count === 1, JSON.stringify({ blank: stuck.blank, page: stuck.whitened + 1 }))
  check('上限まで待つのは、そのページだけ（3〜4秒ほど増えるだけで、止まらない）', stuck.ms - as.ms > 2500 && stuck.ms - as.ms < 7000, `${as.ms}ms → ${stuck.ms}ms`)
  // 写真の見えている所を、どのページでも見つける：写真のあるページを開いて数える（開いていないページは、画面に出ていないので測れない。
  // PDF を作るときは、ページの複製を原寸で置いてから数える）
  const found = await safari.page.evaluate(async () => {
    const { photoAreas } = await window.__import('pdf/pagesToPdf.ts')
    const ed = window.__editor
    const out = []
    for (const [i, p] of ed.pageElements().entries()) {
      const n = p.querySelectorAll('img').length
      if (!n) continue
      ed.goToPage(i, 'none')
      await new Promise((r) => setTimeout(r, 400))
      out.push({ page: i + 1, photos: n, found: photoAreas(ed.pageElements()[i]).length })
    }
    return out
  })
  check('写真の見えている所を、どのページでも見つける（図・素材表の布の見本・作品写真）', found.length >= 3 && found.some((f) => f.photos >= 4) && found.every((f) => f.found === f.photos), JSON.stringify(found))
  // すべての写真が描けないまま：どのページでも、写真の数だけ「無地のまま」と数える（表の中の布の見本も）
  const all = await makePdf(safari.page, { whiten: 'all' })
  const expected = all.photos.map((n, i) => ({ page: i + 1, count: n })).filter((b) => b.count)
  check('どの写真が描けないままでも、無地と見分ける（図・素材表の布の見本・作品写真）', expected.length >= 3 && JSON.stringify(all.blank) === JSON.stringify(expected), `写真 ${JSON.stringify(expected)} → 無地と数えた ${JSON.stringify(all.blank)}`)

  // 「PDF を書き出す」の部品（buildPdf）は、無地のままがあればエラーの記録に送る
  const sent = await safari.page.evaluate(async () => {
    const { buildPdf } = await window.__import('pdf/exportPdf.ts')
    const { recentErrors } = await window.__import('feedback/feedback.ts')
    const pages = window.__editor.pageElements()
    const i = pages.findIndex((p) => p.querySelector('figure img'))
    const img = pages[i].querySelector('figure img')
    const white = document.createElement('canvas')
    white.width = white.height = 8
    const g = white.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 8, 8)
    img.src = white.toDataURL('image/png')
    await img.decode().catch(() => {})
    await buildPdf([pages[i]], { title: 'report-check' })
    return recentErrors()
  })
  check('無地のままがあれば、エラーの記録に送る（何ページ目・何枚。原稿の文は送らない）', sent.some((m) => m.startsWith('PDF：写真の所が無地のまま')), JSON.stringify(sent))
  await safari.context.close()
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
