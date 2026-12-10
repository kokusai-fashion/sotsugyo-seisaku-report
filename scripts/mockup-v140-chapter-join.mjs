// デザイン案 v140：大見出しの改ページを、学生が外して前のページに詰める（届いた声 1210-001。依頼者 2026-12-10：
// 「自分で改ページを消して詰めることが出来るようにする」。依頼者の選択：許可したコースだけ）。
// 紙面は、作りかけの仕組み（Chapter.joined・Course.joinChapters）で本当に組んだもの。道具のボタンと管理ページの行は、画面に仮に入れて撮る。
// 上の空きの案 B（2行）は、CHAPTER_JOIN_GAP_LINES を 2 にして別にまとめた版（dist-mock-v140b）で撮る。
//   node scripts/mockup-v140-chapter-join.mjs → mockups/v140/screens/*.png と mockups/v140/v140-chapter-join.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9384'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v140'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })

// もう一方の案（いまの版は dist-e2e。いまは案B〔2行〕：先生の選択 2026-12-10）の版をまとめる。CSS の行の数だけ変えて、終わったら戻す
const CSS_FILE = 'src/layout/reportCss.ts'
const css = readFileSync(CSS_FILE, 'utf8')
const now = /const CHAPTER_JOIN_GAP_LINES = (\d)/.exec(css)?.[1]
if (now !== '1' && now !== '2') throw new Error('CHAPTER_JOIN_GAP_LINES（1 か 2）が見つかりません')
const other = now === '1' ? '2' : '1'
try {
  writeFileSync(CSS_FILE, css.replace(`const CHAPTER_JOIN_GAP_LINES = ${now}`, `const CHAPTER_JOIN_GAP_LINES = ${other}`))
  execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build', '--mode', 'e2e', '--outDir', 'dist-mock-v140b', '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' })
} finally {
  writeFileSync(CSS_FILE, css)
}

const servers = [await serveBuilt(resolve('dist-e2e'), 4177), await serveBuilt(resolve('dist-mock-v140b'), 4178)]
// a：案A（1行）、b：案B（2行）
const APP = now === '1' ? { a: 'http://localhost:4177', b: 'http://localhost:4178' } : { a: 'http://localhost:4178', b: 'http://localhost:4177' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fixture = JSON.parse(readFileSync(new URL('./e2e/config-fixture.json', import.meta.url), 'utf8'))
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
const BASE_CSS = `
  .v140-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 8px; }
  :focus, :focus-visible { outline: none !important; }
`
const UP_ICON = '<path d="M12 20V9M8 13l4-4 4 4M6 4.5h12" />'
const BREAK_ICON = '<path d="M6 3.5h12v6H6zM6 14.5h12v6H6zM3 12h2M7.5 12h2M12 12h2M16.5 12h2" />'

async function open(browser, app, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  await stubConfig(page, { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, joinChapters: true } : c)) })
  await answerConfirms(page, () => true)
  await page.goto(`${app}/?nodrive`, { waitUntil: 'networkidle0', timeout: 120000 })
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
  await page.addStyleTag({ content: BASE_CSS })
  return { context, page, ready }
}
const goTo = async (page, ready, index) => {
  await page.evaluate((i) => window.__editor.goToPage(i, 'none'), index)
  await ready()
  await sleep(500)
}
/** 表に出ている紙1枚（画面の画素。2倍） */
const paperBox = (page) =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll('.page-viewport.front [data-vivliostyle-page-container]')].find((p) => p.offsetParent !== null && p.getBoundingClientRect().width > 100).getBoundingClientRect()
    return { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 2 }
  })
/** 大見出し（Ⅲ）のまわり（上の章の終わりの数行と、大見出しの下の数行） */
const headingBox = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('.page-viewport.front h1.chapter [data-block-id="c3"]').closest('h1').getBoundingClientRect()
    const sheet = document.querySelector('.page-viewport.front h1.chapter [data-block-id="c3"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    return { x: (sheet.left + sheet.width * 0.1) * 2, y: (h.top - 70) * 2, width: sheet.width * 0.8 * 2, height: 160 * 2 }
  })
/** 道具のボタン（となりの道具のボタンを写して、絵と字だけ変える） */
const toolButton = (label, icon, title) => {
  const like = [...document.querySelectorAll('.palette .tb')].find((b) => b.textContent.includes('削除'))
  const b = like.cloneNode(true)
  b.classList.remove('danger', 'on')
  b.title = title
  b.querySelector('svg').innerHTML = icon
  b.querySelector('span').textContent = label
  return b
}

try {
  await withEdge(async (browser) => {
    // ---- 紙面：今（Ⅲは次のページから）・案A（上を1行）・案B（上を2行） ----
    {
      const { page, context, ready } = await open(browser, APP.a, false)
      const c3 = await page.evaluate(() => window.__editor.pageOfBlock('c3'))
      await goTo(page, ready, c3 - 1)
      await page.screenshot({ path: `${S}/now-1-full.png` })
      crop('now-1', await paperBox(page))
      await goTo(page, ready, c3)
      await page.screenshot({ path: `${S}/now-2-full.png` })
      crop('now-2', await paperBox(page))
      await page.evaluate(() => window.__editor.setChapterJoined('c3', true))
      await sleep(300)
      await ready()
      await goTo(page, ready, await page.evaluate(() => window.__editor.pageOfBlock('c3')))
      await page.screenshot({ path: `${S}/a-page-full.png` })
      crop('a-page', await paperBox(page))
      await page.screenshot({ path: `${S}/a-zoom-full.png` })
      crop('a-zoom', await headingBox(page))

      // ---- 学生の道具（パソコン）：大見出しを書いているとき、左の道具に「前に詰める」 ----
      await page.evaluate(() => window.__editor.setChapterJoined('c3', false))
      await sleep(300)
      await ready()
      await goTo(page, ready, await page.evaluate(() => window.__editor.pageOfBlock('c3')))
      await page.evaluate(() => window.__editor.openWhenReady('c3', 3))
      await sleep(900)
      console.log('palette:', await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .ctx-label, .palette .group.ctx .tb')].map((b) => b.textContent.trim()).join('|')))
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const del = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('削除'))
          const b = toolButton('前に詰める', icon, 'この大見出しを、前のページに続けて書く（改ページしない）')
          b.classList.add('v140-tool', 'v140-new')
          del.before(b)
        },
        toolButton.toString(),
        UP_ICON,
      )
      await sleep(500)
      const leftBox = () =>
        page.evaluate(() => {
          const pal = document.querySelector('.palette').getBoundingClientRect()
          const paper = document.querySelector('.page-viewport.front h1.chapter [data-block-id="c3"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
          const top = Math.max(0, pal.top - 12)
          const bottom = Math.min(window.innerHeight, Math.max(pal.bottom + 12, paper.top + paper.height * 0.45))
          return { x: Math.max(0, pal.left - 12) * 2, y: top * 2, width: (paper.right + 12 - Math.max(0, pal.left - 12)) * 2, height: (bottom - top) * 2 }
        })
      await page.screenshot({ path: `${S}/pc-before-full.png` })
      crop('pc-before', await leftBox())
      // 押したあと（本当に詰めて組んだ紙面に、道具は「次のページへ」）
      await page.evaluate(() => window.__editor.setChapterJoined('c3', true))
      await sleep(300)
      await ready()
      await goTo(page, ready, await page.evaluate(() => window.__editor.pageOfBlock('c3')))
      await page.evaluate(() => window.__editor.openWhenReady('c3', 3))
      await sleep(900)
      console.log('palette:', await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .ctx-label, .palette .group.ctx .tb')].map((b) => b.textContent.trim()).join('|')))
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const del = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('削除'))
          const b = toolButton('次のページへ', icon, 'この大見出しを、次のページから始める（前に詰めたのを戻す）')
          b.classList.add('v140-tool', 'v140-new')
          del.before(b)
        },
        toolButton.toString(),
        BREAK_ICON,
      )
      await sleep(500)
      await page.screenshot({ path: `${S}/pc-after-full.png` })
      crop('pc-after', await leftBox())
      await context.close()
    }
    {
      const { page, context, ready } = await open(browser, APP.b, false)
      await page.evaluate(() => window.__editor.setChapterJoined('c3', true))
      await sleep(300)
      await ready()
      await goTo(page, ready, await page.evaluate(() => window.__editor.pageOfBlock('c3')))
      await page.screenshot({ path: `${S}/b-page-full.png` })
      crop('b-page', await paperBox(page))
      await page.screenshot({ path: `${S}/b-zoom-full.png` })
      crop('b-zoom', await headingBox(page))
      await context.close()
    }
    // ---- 学生の道具（スマホ）：大見出しを書いているときの下の道具に「前に詰める」 ----
    {
      const { page, context, ready } = await open(browser, APP.a, true)
      await goTo(page, ready, await page.evaluate(() => window.__editor.pageOfBlock('c3')))
      await page.evaluate(() => window.__editor.openWhenReady('c3', 3))
      await sleep(1200)
      await page.evaluate(
        (up) => {
          const del = [...document.querySelectorAll('.direct-bar .db-row button')].find((b) => b.textContent.includes('削除'))
          const b = del.cloneNode(true)
          b.classList.remove('danger')
          b.classList.add('v140-new')
          b.querySelector('svg').innerHTML = up
          b.querySelector('span').textContent = '前に詰める'
          del.before(b)
        },
        UP_ICON,
      )
      await sleep(400)
      await page.screenshot({ path: `${S}/phone.png` })
      await context.close()
    }
    // ---- 管理ページ：コースの「コースで選べること」に「大見出しを詰める」 ----
    let rowHtml = null
    for (const teacher of [false, true]) {
      const context = await browser.createBrowserContext()
      const page = await context.newPage()
      page.on('dialog', (d) => void d.accept())
      await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 })
      await page.goto(`${APP.a}/admin.html${teacher ? '?as=teacher' : ''}`, { waitUntil: 'networkidle0' })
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
      await page.waitForSelector('#c-film-stage-costume-frame')
      await sleep(400)
      // 「図の枠」の行を写して「大見出しを詰める」の行を作る（先生の画面にも同じ行を入れる：先生も切り替えられる）
      rowHtml ??= await page.evaluate((icon) => {
        const row = document.querySelector('#c-film-stage-costume-frame').closest('.set-row').cloneNode(true)
        row.querySelector('.set-ic svg').innerHTML = icon
        const lb = row.querySelector('.lb')
        lb.textContent = '大見出しを詰める'
        lb.removeAttribute('for')
        const input = row.querySelector('input')
        input.id = 'v140-join'
        const label = row.querySelector('.toggle-label')
        label.lastChild.textContent = '学生が前のページに詰めてよい'
        row.querySelector('.hint').textContent = '大見出しは新しいページから始まります。入れると、学生が大見出しごとに、前のページに続けて書けます（空いたところを詰めて、ページを減らせます）'
        return row.outerHTML
      }, UP_ICON)
      const box = await page.evaluate((html) => {
        const frame = document.querySelector('#c-film-stage-costume-frame').closest('.set-row')
        const t = document.createElement('template')
        t.innerHTML = html
        const row = t.content.firstElementChild
        frame.after(row)
        row.querySelector('input').checked = true
        row.classList.add('v140-new')
        const groups = [...document.querySelectorAll('.course[data-course-id="film-stage-costume"] .set-group')]
        const pick = groups.find((g) => g.textContent.includes('コースで選べること'))
        pick.scrollIntoView({ block: 'start' })
        window.scrollBy(0, -20)
        const r2 = pick.getBoundingClientRect()
        const e2 = pick.nextElementSibling.getBoundingClientRect()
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
  for (const s of servers) s.close()
  rmSync('dist-mock-v140b', { recursive: true, force: true })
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
    .pair{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    </style>
    <h1>v140　大見出しを前のページに詰める（見本）</h1>
    <p class="lead">コースのスイッチを入れると、学生は大見出しを書いているときに「前に詰める」を押して、その大見出しを前のページに続けて書けます。<br>
    押さなければ、今までどおり新しいページから始まります（ほかの学生の原稿は変わりません）。本文の「5ページ以上」のチェックは、今までどおりです。</p>
    <h2>1. 紙面（見本の原稿の「Ⅲ．まとめ」を詰めたところ。紙面は本当に組んだもの）</h2>
    <div class="row c4">
      <figure style="grid-column:span 2"><figcaption>今：Ⅲは次のページから<small>前のページの下が大きく空く</small></figcaption><div class="pair"><img src="${img('now-1')}"><img src="${img('now-2')}"></div></figure>
      <figure class="rec"><figcaption>案A　上を1行あける<small>おすすめ：中見出しの上の空きと同じ</small></figcaption><img src="${img('a-page')}"></figure>
      <figure><figcaption>案B　上を2行あける<small>大見出しの切れ目がはっきりする</small></figcaption><img src="${img('b-page')}"></figure>
    </div>
    <div class="row c2" style="margin-top:14px">
      <figure class="rec"><figcaption>案A（大きくしたところ）</figcaption><img src="${img('a-zoom')}"></figure>
      <figure><figcaption>案B（大きくしたところ）</figcaption><img src="${img('b-zoom')}"></figure>
    </div>
    <h2>2. 学生の道具：大見出しを書いているとき、「前に詰める」（2番目からの大見出しだけ）</h2>
    <div class="row c3">
      <figure><figcaption>パソコン：Ⅲを書いているところ<small>左の道具の「この見出し」に「前に詰める」</small></figcaption><img src="${img('pc-before')}"></figure>
      <figure><figcaption>押したあと<small>Ⅲが前のページに続く。道具は「次のページへ」（押すと戻る）</small></figcaption><img src="${img('pc-after')}"></figure>
      <figure><figcaption>スマホ<small>大見出しを書いているときの下の道具に「前に詰める」</small></figcaption><img src="${img('phone')}"></figure>
    </div>
    <h2>3. 管理ページ：コースの「コースで選べること」に「大見出しを詰める」（はじめは切）</h2>
    <div class="row c2">
      <figure><figcaption>管理者の画面</figcaption><img src="${img('admin')}"></figure>
      <figure><figcaption>コースの先生の画面<small>先生も切り替えられる（図の枠と同じ）</small></figcaption><img src="${img('teacher')}"></figure>
    </div>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v140-chapter-join.png`, fullPage: true })
})
console.log(`${OUT}/v140-chapter-join.png`)
