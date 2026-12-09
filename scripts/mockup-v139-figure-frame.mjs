// デザイン案 v139：本文の図に枠をつける（依頼者 2026-12-09。ほかのコースの先生から「図に枠をつけさせたい」。
// 依頼者の選択：コースのスイッチでまとめて枠をつけ、学生が図ごとに外せる）。
// 学生用ツール（dist-e2e）と管理ページ（見本のサーバー）の画面に、枠と道具を仮に入れて撮る（ツール本体は変えない）。
//   node scripts/mockup-v139-figure-frame.mjs → mockups/v139/screens/*.png と mockups/v139/v139-figure-frame.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9383'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v139'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })
const PORT = 4176
const server = await serveBuilt(resolve('dist-e2e'), PORT)
const APP = `http://localhost:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const crop = (name, box) => {
  execFileSync('magick', [`${S}/${name}-full.png`, '-crop', `${Math.round(box.width)}x${Math.round(box.height)}+${Math.round(box.x)}+${Math.round(box.y)}`, '+repage', `${S}/${name}.png`])
  rmSync(`${S}/${name}-full.png`)
}

// 枠の見た目の案（写真の外側の線。outline を内側に引くので、図の大きさ・紙面の組み方は変わらない）
const LOOKS = {
  a: { name: '案A 黒の細い線（0.5pt）', css: 'outline: 0.5pt solid #000; outline-offset: -0.5pt;' },
  b: { name: '案B 灰色の細い線（0.5pt）', css: 'outline: 0.5pt solid #8a8a8a; outline-offset: -0.5pt;' },
  c: { name: '案C 黒のやや太い線（1pt）', css: 'outline: 1pt solid #000; outline-offset: -1pt;' },
}
const frameCss = (look) => `
  figure:not(.v139-noframe) > img, figure:not(.v139-noframe) > .fig-crop { ${LOOKS[look].css} }
`
const BASE_CSS = `
  .v139-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 8px; }
  :focus, :focus-visible { outline: none !important; }
`
// 枠の道具の絵（四角の線。外すときは、斜めの線を重ねる）
const FRAME_ICON = '<rect x="5" y="5" width="14" height="14" rx="0.5" />'
const UNFRAME_ICON = '<rect x="5" y="5" width="14" height="14" rx="0.5" stroke-dasharray="2.2 2" /><path d="M3.5 20.5 20.5 3.5" />'

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  await stubConfig(page)
  await answerConfirms(page, () => true)
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 120000 })
  const ready = () => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
  await ready()
  await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt.no')
  await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
  await closeGuide(page)
  await ready()
  await page.evaluate(setupWriting)
  await sleep(800)
  await ready()
  // デザイン画（f1）の載っているページへ
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('f1'), 'none'))
  await ready()
  await sleep(500)
  await page.addStyleTag({ content: BASE_CSS })
  await sleep(600)
  return { context, page, ready }
}

/** 紙面の、図（f1）のまわりの四角（画面の画素。2倍）。線の違いが見えるように、図とその上下の行だけ */
const figureBox = (page) =>
  page.evaluate(() => {
    const r = document.querySelector('.page-viewport.front figure[data-figure-id="f1"]').getBoundingClientRect()
    const padX = r.width * 0.45
    return { x: (r.left - padX) * 2, y: (r.top - 22) * 2, width: (r.width + padX * 2) * 2, height: (r.height + 30) * 2 }
  })

/** 道具のボタン（となりの道具のボタンを写して、絵と字だけ変える） */
const toolButton = (label, icon, title) => {
  const like = [...document.querySelectorAll('.tb')].find((b) => b.textContent.includes('トリミング') || b.textContent.includes('差し替え'))
  const b = like.cloneNode(true)
  b.classList.remove('on')
  b.removeAttribute('aria-expanded')
  b.title = title
  b.querySelector('svg').innerHTML = icon
  b.querySelector('span').textContent = label
  return b
}

try {
  await withEdge(async (browser) => {
    // ---- 枠の見た目（パソコンの紙面。図のまわり）----
    {
      const { page, context } = await open(browser, false)
      await page.evaluate(() => document.activeElement?.blur?.())
      await page.screenshot({ path: `${S}/look-none-full.png` })
      crop('look-none', await figureBox(page))
      for (const look of Object.keys(LOOKS)) {
        const tag = await page.addStyleTag({ content: frameCss(look) })
        await sleep(400)
        await page.screenshot({ path: `${S}/look-${look}-full.png` })
        crop(`look-${look}`, await figureBox(page))
        await tag.evaluate((el) => el.remove())
      }
      // 紙1枚の全体（案A）
      await page.addStyleTag({ content: frameCss('a') })
      await sleep(400)
      const paper = await page.evaluate(() => {
        const b = document.querySelector('.page-viewport.front figure[data-figure-id="f1"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
        return { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 2 }
      })
      await page.screenshot({ path: `${S}/page-a-full.png` })
      crop('page-a', paper)

      // ---- 学生の道具（パソコン）：図を選ぶと「枠を外す」----
      await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
      await sleep(800)
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const trim = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('トリミング'))
          const b = toolButton('枠を外す', icon, 'この図だけ、枠を外す（コースの決まりで、図には枠が付きます）')
          b.classList.add('v139-tool', 'v139-new')
          trim.after(b)
          document.activeElement?.blur?.()
        },
        toolButton.toString(),
        UNFRAME_ICON,
      )
      await sleep(500)
      const leftBox = await page.evaluate(() => {
        const pal = document.querySelector('.palette').getBoundingClientRect()
        const paper = document.querySelector('.page-viewport.front figure[data-figure-id="f1"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
        const fig = document.querySelector('.page-viewport.front figure[data-figure-id="f1"]').getBoundingClientRect()
        const top = Math.max(0, Math.min(pal.top, fig.top - 140))
        return { x: Math.max(0, pal.left - 12) * 2, y: top * 2, width: (paper.right + 12 - Math.max(0, pal.left - 12)) * 2, height: (Math.min(window.innerHeight, Math.max(pal.bottom, fig.bottom + 80)) - top) * 2 }
      })
      await page.screenshot({ path: `${S}/pc-on-full.png` })
      crop('pc-on', leftBox)
      // 押したあと：この図だけ枠が外れ、道具は「枠をつける」になる
      await page.evaluate(
        (icon) => {
          document.querySelector('.page-viewport.front figure[data-figure-id="f1"]').classList.add('v139-noframe')
          const b = document.querySelector('.v139-tool')
          b.querySelector('svg').innerHTML = icon
          b.querySelector('span').textContent = '枠をつける'
        },
        FRAME_ICON,
      )
      await sleep(400)
      await page.screenshot({ path: `${S}/pc-off-full.png` })
      crop('pc-off', leftBox)
      await context.close()
    }
    // ---- 学生の道具（スマホ）：「写真」の中に「枠を外す」----
    {
      const { page, context } = await open(browser, true)
      await page.addStyleTag({ content: frameCss('a') })
      await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
      await sleep(900)
      await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
      await sleep(500)
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const menu = document.querySelector('.fig-photo-menu')
          const b = toolButton('枠を外す', icon, 'この図だけ、枠を外す')
          b.classList.add('v139-new')
          menu.append(b)
          document.activeElement?.blur?.()
        },
        toolButton.toString(),
        UNFRAME_ICON,
      )
      await sleep(400)
      await page.screenshot({ path: `${S}/phone.png` })
      await context.close()
    }
    // ---- 管理ページ：コースの「コースで選べること」に「図の枠」----
    let rowHtml = null
    for (const teacher of [false, true]) {
      const context = await browser.createBrowserContext()
      const page = await context.newPage()
      page.on('dialog', (d) => void d.accept())
      await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 })
      await page.goto(`${APP}/admin.html${teacher ? '?as=teacher' : ''}`, { waitUntil: 'networkidle0' })
      await page.evaluate(() => {
        for (const key of ['sotsugyo-admin-mock', 'sotsugyo-admin-mock-order', 'sotsugyo-admin-mock-checksheets']) localStorage.removeItem(key)
        sessionStorage.removeItem('sotsugyo-admin-section')
      })
      await page.reload({ waitUntil: 'networkidle0' })
      await page.waitForSelector('.admin .side-nav button', { timeout: 30000 })
      await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find((b) => b.textContent.includes('コースごとの設定')).click())
      await sleep(500)
      await page.evaluate(() => {
        const c = document.querySelector('.course[data-course-id="film-stage-costume"]')
        if (!c.classList.contains('open')) c.querySelector('.open-btn').click()
      })
      await page.waitForSelector('#c-film-stage-costume-subtitle-use')
      await sleep(400)
      // 管理者の画面で、「表の空の行」の行を写して「図の枠」の行を作る（先生の画面にも同じ行を入れる：先生も切り替えられる）
      rowHtml ??= await page.evaluate((icon) => {
        const row = document.querySelector('#c-film-stage-costume-blankrows').closest('.set-row').cloneNode(true)
        row.querySelector('.set-ic').className = 'set-ic t-subtitle'
        row.querySelector('.set-ic svg').innerHTML = icon
        const lb = row.querySelector('.lb')
        lb.textContent = '図の枠'
        lb.removeAttribute('for')
        const input = row.querySelector('input')
        input.id = 'v139-frame'
        input.checked = true
        const label = row.querySelector('.toggle-label')
        label.lastChild.textContent = '本文の図に枠をつける'
        row.querySelector('.hint').textContent = '本文の図の写真に、細い線の枠が付きます。学生は、図ごとに枠を外せます（作品写真のページと、表の中の写真には付きません）'
        return row.outerHTML
      }, FRAME_ICON)
      const box = await page.evaluate((html) => {
        const anchor = document.querySelector('.course[data-course-id="film-stage-costume"] .set-group + .grid.set-list')
        const groups = [...document.querySelectorAll('.course[data-course-id="film-stage-costume"] .set-group')]
        const pick = groups.find((g) => g.textContent.includes('コースで選べること'))
        const list = pick ? pick.nextElementSibling : anchor
        const t = document.createElement('template')
        t.innerHTML = html
        const row = t.content.firstElementChild
        row.classList.add('v139-row')
        list.append(row)
        row.querySelector('input').checked = true
        const r = pick.getBoundingClientRect()
        const end = list.getBoundingClientRect()
        pick.scrollIntoView({ block: 'start' })
        window.scrollBy(0, -20)
        const r2 = pick.getBoundingClientRect()
        const e2 = list.getBoundingClientRect()
        return { x: (e2.left - 16) * 2, y: (r2.top - 12) * 2, width: (e2.width + 32) * 2, height: (e2.bottom - r2.top + 24) * 2 }
      }, rowHtml)
      await page.evaluate(() => document.activeElement?.blur?.())
      await sleep(400)
      const tag = teacher ? 'teacher' : 'admin'
      await page.screenshot({ path: `${S}/${tag}-full.png` })
      crop(tag, box)
      await context.close()
    }
  })
} finally {
  server.close()
}

// 一覧の1枚にまとめる
await withEdge(async (browser) => {
  const img = (name) => `data:image/png;base64,${readFileSync(`${S}/${name}.png`).toString('base64')}`
  const page = await browser.newPage()
  await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 })
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>
    body{font-family:"Yu Gothic UI","Meiryo",sans-serif;margin:0;padding:28px 32px;background:#f4f3ef;color:#2b2b2b;width:1336px}
    h1{font-size:24px;margin:0 0 6px} p.lead{margin:0 0 18px;font-size:15px;color:#444;line-height:1.7}
    h2{font-size:18px;margin:26px 0 10px;border-left:5px solid #2f4a7a;padding-left:10px}
    .row{display:grid;gap:14px;align-items:start}
    .c4{grid-template-columns:repeat(4,1fr)} .c2{grid-template-columns:1fr 1fr} .c3{grid-template-columns:1.1fr 1.1fr .8fr}
    figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
    figure.rec{border:2px solid #2f4a7a}
    figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
    figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px}
    figure img{width:100%;display:block;border-radius:3px}
    .note{font-size:14px;color:#444;margin:8px 0 0;line-height:1.7}
    </style>
    <h1>v139　本文の図に枠をつける（見本）</h1>
    <p class="lead">コースのスイッチを入れると、本文の図の写真すべてに枠が付きます。学生は、図を選んで「枠を外す」で、その図だけ外せます。<br>
    枠は写真のふちの内側に引くので、図の大きさや紙面の組み方は変わりません（スイッチを入れても、ページがずれません）。</p>
    <h2>1. 枠の見た目（デザイン画のような白地の図だと、違いがよく分かります）</h2>
    <div class="row c4">
      <figure><figcaption>今（枠なし）</figcaption><img src="${img('look-none')}"></figure>
      <figure class="rec"><figcaption>${LOOKS.a.name}<small>おすすめ：Word の細い枠線に近い</small></figcaption><img src="${img('look-a')}"></figure>
      <figure><figcaption>${LOOKS.b.name}<small>控えめ。印刷すると薄く見えます</small></figcaption><img src="${img('look-b')}"></figure>
      <figure><figcaption>${LOOKS.c.name}<small>はっきり。写真の多い本文では重く見えます</small></figcaption><img src="${img('look-c')}"></figure>
    </div>
    <h2>2. 学生の道具（パソコン）：図を選ぶと、左の道具に「枠を外す」</h2>
    <div class="row c3">
      <figure><figcaption>図を選んだところ<small>コースの決まりで、枠が付いている（外側の青い線は、選んでいる印）</small></figcaption><img src="${img('pc-on')}"></figure>
      <figure><figcaption>「枠を外す」を押したあと<small>この図だけ枠が外れ、道具は「枠をつける」に変わる</small></figcaption><img src="${img('pc-off')}"></figure>
      <figure><figcaption>スマホ<small>図の道具の「写真」の中に「枠を外す」</small></figcaption><img src="${img('phone')}"></figure>
    </div>
    <h2>3. 管理ページ：コースの「コースで選べること」に「図の枠」</h2>
    <div class="row c2">
      <figure><figcaption>管理者の画面</figcaption><img src="${img('admin')}"></figure>
      <figure><figcaption>コースの先生の画面<small>先生も切り替えられる（サブタイトル・先生の許可と同じ）</small></figcaption><img src="${img('teacher')}"></figure>
    </div>
    <h2>参考：紙1枚の全体（案A）</h2>
    <div class="row c4"><figure><img src="${img('page-a')}"></figure></div>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v139-figure-frame.png`, fullPage: true })
})
console.log(`${OUT}/v139-figure-frame.png`)
