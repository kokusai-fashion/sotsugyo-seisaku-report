// デザイン案 v144：前に作った PDF から直したところに、確かめ用の PDF だけ色を付ける（プロデューサー・ジャーナリストコースの先生の依頼
// 2026-12-15：印刷した紙で、直した所が分かるように。依頼者：②〔ツールが自動で〕の見本を見たい）。
// 紙面は本物（見本の原稿）。直したところの色・印・余白の線、PDF の窓の選ぶ所は、画面に仮に入れて撮る。
//   node scripts/mockup-v144-change-marks.mjs → mockups/v144/screens/*.png と mockups/v144/v144-change-marks.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9386'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v144'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })
const server = await serveBuilt(resolve('dist-e2e'), 4180)
const APP = 'http://localhost:4180'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const crop = (name, box, gray = false) => {
  execFileSync('magick', [`${S}/${name}-full.png`, '-crop', `${Math.round(box.width)}x${Math.round(box.height)}+${Math.round(box.x)}+${Math.round(box.y)}`, '+repage', `${S}/${name}.png`])
  if (gray) execFileSync('magick', [`${S}/${name}.png`, '-colorspace', 'Gray', `${S}/${name}-gray.png`])
  rmSync(`${S}/${name}-full.png`)
}

const RED = '#d0021b'
const BASE_CSS = `
  :focus, :focus-visible { outline: none !important; }
  .v143-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 10px; }
  .v143-pick { border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px 10px; margin: 4px 0 12px; background: #fff; }
  .v143-pick > .h { display: block; font-size: 12px; font-weight: 700; color: var(--muted); letter-spacing: 0.06em; margin: 2px 0 4px; }
  .v143-opt { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; align-items: start; padding: 6px 4px; border-radius: 8px; }
  .v143-opt + .v143-opt { border-top: 1px dashed var(--line); }
  .v143-opt i { width: 16px; height: 16px; margin-top: 2px; border-radius: 50%; border: 1.5px solid #9a958c; background: #fff; display: block; }
  .v143-opt.on i { border: 5px solid var(--accent); }
  .v143-opt b { display: block; font-size: 13.5px; font-weight: 500; }
  .v143-opt.on b { font-weight: 700; }
  .v143-opt small { display: block; font-size: 12px; color: var(--muted); line-height: 1.6; margin-top: 1px; }
  .v143-opt small .nw, .v144-color small .nw { display: inline-block; }
  .v143-got .nw { display: inline-block; }
  .v143-got { margin-top: 4px; font-size: 13px; font-weight: 700; color: var(--accent); }
  .v144-color { border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin: 0 0 12px; background: #fff; }
  .v144-check { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; align-items: center; }
  .v144-check i { width: 16px; height: 16px; border-radius: 4px; background: var(--accent); color: #fff; font-style: normal; font-size: 12px; line-height: 16px; text-align: center; font-weight: 700; }
  .v144-check b { font-size: 13.5px; }
  .v144-check b .red { color: ${RED}; }
  .v144-color .in { margin-left: 28px; }
  .v144-color small { display: block; font-size: 12px; color: var(--muted); line-height: 1.6; margin-top: 2px; }
  .v144-from { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: 13px; }
  .v144-box { display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--line); border-radius: 8px; padding: 5px 10px; background: #fff; font-size: 13px; }
  .v144-box::after { content: '▾'; font-size: 10px; color: var(--muted); }
  .v144-list { margin: 6px 0 0; border: 1px solid var(--line); border-radius: 10px; background: #fff; box-shadow: 0 8px 24px rgba(20,20,30,.18); padding: 4px; max-width: 330px; }
  .v144-list div { display: flex; justify-content: space-between; gap: 16px; padding: 7px 10px; border-radius: 7px; font-size: 13px; }
  .v144-list div small { color: var(--muted); font-size: 12px; margin: 0; display: inline; }
  .v144-list div.on { background: var(--accent-soft); font-weight: 700; }
  .v144-list .h { display: block; font-size: 11.5px; color: var(--muted); padding: 4px 10px 2px; }
`
// 紙面の直したところ（3通り）：ア 赤い字、イ 赤い字＋下線、ウ 黄色の蛍光ペン。どれも余白に赤い線、消した所に赤い印
const MARK_CSS = {
  a: `.v144-mk { color: ${RED} !important; }`,
  b: `.v144-mk { color: ${RED} !important; text-decoration: underline; text-decoration-color: ${RED}; text-decoration-thickness: 1.5px; text-underline-offset: 3px; }`,
  c: `.v144-mk { background: #fff07a; }`,
}
const PAPER_CSS = `
  .v144-del { position: relative; }
  .v144-del::before { content: ''; position: absolute; left: -0.75px; top: -0.15em; height: 1.25em; border-left: 2px solid ${RED}; }
  .v144-del::after { content: ''; position: absolute; left: -4.5px; top: -0.45em; border: 4.5px solid transparent; border-top: 6px solid ${RED}; }
  .v144-bar { position: absolute; width: 2.5px; background: ${RED}; pointer-events: none; z-index: 5; }
`

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  page.on('console', (m) => m.text().startsWith('texts') && console.log(m.text()))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 2 })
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
  await page.addStyleTag({ content: BASE_CSS + PAPER_CSS })
  // 長い段落が3つ以上ある本文のページを開く（直したところを入れる）
  const body = await page.evaluate(() => window.__editor.getSnapshot().layout.kinds.map((k, i) => (k === 'body' ? i : -1)).filter((i) => i >= 0))
  let at = null
  for (const [k, index] of body.entries()) {
    await page.evaluate((i) => window.__editor.goToPage(i, 'none'), index)
    await ready()
    await sleep(400)
    const long = await page.evaluate((src) => [...new Function(`return (${src})`)()().querySelectorAll('p')].filter((p) => (p.textContent ?? '').length > 40).length, sheetRect.toString())
    if (long >= 3) {
      at = { index, n: k + 1 }
      break
    }
  }
  if (!at) throw new Error('長い段落のある本文のページがありません')
  await sleep(300)
  return { context, page, ready, at }
}

/** 表に出ている紙1枚 */
const sheetRect = () => {
  const s = [...document.querySelectorAll('.page-viewport.front [data-vivliostyle-page-container]')].find((p) => p.offsetParent !== null && p.getBoundingClientRect().width > 100)
  return s
}

/** 紙面に「直したところ」を入れる（書き換え・書き足し・消した所）。余白の線も引く */
async function markPaper(page) {
  return page.evaluate((sheetRectSrc) => {
    const sheet = new Function(`return (${sheetRectSrc})`)()()
    const paras = [...sheet.querySelectorAll('p')].filter((p) => (p.textContent ?? '').length > 40)
    if (paras.length === 0) throw new Error(`段落が見つかりません：${[...sheet.querySelectorAll('p')].map((p) => (p.textContent ?? '').length).join(',')}／${sheet.textContent.slice(0, 80)}`)
    // 段落の中でいちばん長い字のかたまり（字は細かく分かれていることがある）
    const textNode = (el, min) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let n
      let best = null
      while ((n = w.nextNode())) if (!best || n.data.length > best.data.length) best = n
      return best && best.data.length >= Math.min(min, 12) ? best : null
    }
    const wrap = (node, from, to) => {
      const r = document.createRange()
      r.setStart(node, from)
      r.setEnd(node, to)
      const span = document.createElement('span')
      span.className = 'v144-mk'
      r.surroundContents(span)
      return span
    }
    const marks = []
    console.log('texts', paras.slice(0, 3).map((p) => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); const a = []; let n; while ((n = w.nextNode())) a.push(n.data.length); return a.join('/') }).join(' | '))
    // 1つめの段落：文の途中を書き換えた
    const n1 = textNode(paras[0], 40)
    if (n1) marks.push(wrap(n1, Math.floor(n1.data.length * 0.3), Math.min(n1.data.length, Math.floor(n1.data.length * 0.3) + 16)))
    // 2つめの段落：最後に一文を書き足した（句読点は別の字のかたまりなので、最後の一文の字のかたまりを1つずつ包む）
    {
      const w = document.createTreeWalker(paras[1] ?? paras[0], NodeFilter.SHOW_TEXT)
      const nodes = []
      let n
      while ((n = w.nextNode())) nodes.push(n)
      const stops = nodes.map((t, i) => (t.data.includes('。') ? i : -1)).filter((i) => i >= 0)
      const last = stops.at(-1) ?? nodes.length - 1
      const from = (stops.at(-2) ?? -1) + 1
      for (const t of nodes.slice(from, last + 1)) if (t.data.trim()) marks.push(wrap(t, 0, t.data.length))
    }
    // 3つめの段落：言葉を消した（消した所に印）
    const n3 = textNode(paras[2] ?? paras[0], 30)
    if (n3) {
      const r = document.createRange()
      const at = Math.floor(n3.data.length * 0.5)
      r.setStart(n3, at)
      r.setEnd(n3, at)
      const del = document.createElement('span')
      del.className = 'v144-del'
      r.insertNode(del)
      marks.push(del)
    }
    // 余白の線（直したところのある行の左の余白）
    const box = sheet.getBoundingClientRect()
    const lines = new Map()
    const rectsOf = (m) => {
      if (!m.classList.contains('v144-del')) return [...m.getClientRects()]
      // 消した所：すぐあとの1字の高さ
      const next = m.nextSibling
      const r = document.createRange()
      r.setStart(next, 0)
      r.setEnd(next, 1)
      return [r.getBoundingClientRect()]
    }
    for (const m of marks) for (const r of rectsOf(m)) lines.set(Math.round(r.top), { top: r.top, h: r.height })
    for (const { top, h } of lines.values()) {
      const bar = document.createElement('div')
      bar.className = 'v144-bar'
      bar.style.left = `${box.left + window.scrollX + box.width * 0.07}px`
      bar.style.top = `${top + window.scrollY}px`
      bar.style.height = `${h}px`
      document.body.append(bar)
    }
    const all = marks.flatMap((m) => rectsOf(m))
    const top = Math.min(...all.map((r) => r.top))
    const bottom = Math.max(...all.map((r) => r.bottom))
    return {
      count: marks.length,
      sheet: { x: box.left * 2, y: box.top * 2, width: box.width * 2, height: box.height * 2 },
      zoom: { x: (box.left + box.width * 0.05) * 2, y: (top - 24) * 2, width: box.width * 0.88 * 2, height: (bottom - top + 48) * 2 },
    }
  }, sheetRect.toString())
}

const pickHtml = (here) => `
  <span class="h">PDF にするページ</span>
  <div class="v143-opt"><i></i><div><b>すべてのページ</b><small>提出するとき・先生に見せるとき</small></div></div>
  <div class="v143-opt"><i></i><div><b>いま開いているページだけ（${here}）</b></div></div>
  <div class="v143-opt"><i></i><div><b>ページを指定</b></div></div>
  <div class="v143-opt on"><i></i><div><b>直したページだけ（${here.replace('ページ', '')}・5ページ）</b><small><span class="nw">色の付くページだけ。</span><span class="nw">印刷する紙が少なくて済みます</span></small></div></div>`
const colorHtml = (list, here) => `
  <div class="v144-check"><i>✓</i><b>直したところに<span class="red">色</span>を付ける</b></div>
  <div class="in">
    <small><span class="nw">先生に見せるときに。</span><span class="nw">色が付くのはこの PDF だけで、</span><span class="nw">原稿には付きません</span></small>
    <div class="v144-from">比べる元：<span class="v144-box">12月10日 14:20 に作った PDF</span></div>
    ${list
      ? `<div class="v144-list"><span class="h">前に作った PDF（すべてのページ）</span>
          <div><span>12月14日 21:05</span><small>28ページ</small></div>
          <div class="on"><span>12月10日 14:20</span><small>27ページ</small></div>
          <div><span>12月3日 10:02</span><small>25ページ</small></div>
          <div><span>11月26日 16:40</span><small>22ページ</small></div></div>`
      : ''}
    <div class="v143-got"><span class="nw">→ ${here}・本文 5ページに、</span><span class="nw">直したところが 12か所</span></div>
  </div>`

async function putDialog(page, here, list) {
  await page.evaluate(
    (pick, color) => {
      const file = document.querySelector('.modal .pdf-file')
      const a = document.createElement('div')
      a.className = 'v143-pick v143-new'
      a.innerHTML = pick
      const b = document.createElement('div')
      b.className = 'v144-color v143-new'
      b.innerHTML = color
      file.before(a, b)
      const fn = file.querySelector('.fn')
      fn.textContent = fn.textContent.replace(/\.pdf$/, '_直したところ_12月10日から.pdf')
      file.querySelector('small').textContent = '確かめ用です（先生のフォルダ・自分のドライブには置きません）'
      document.activeElement?.blur?.()
    },
    pickHtml(here),
    colorHtml(list, here),
  )
  await sleep(300)
}
const modalBox = (page) =>
  page.evaluate(() => {
    const b = document.querySelector('.modal').getBoundingClientRect()
    return { x: (b.left - 6) * 2, y: (b.top - 6) * 2, width: (b.width + 12) * 2, height: (b.height + 12) * 2 }
  })

// 確かめ用の印（紙の右上。最終提出の許可の前の「点検用」の印と同じ形：pdf/checkMark.ts）
if (process.argv.includes('--mark')) {
  try {
    await withEdge(async (browser) => {
      const { page, context } = await open(browser, false)
      await page.addStyleTag({ content: MARK_CSS.b })
      await markPaper(page)
      const box = await page.evaluate((src, red) => {
        const sheet = new Function(`return (${src})`)()()
        const mark = document.createElement('div')
        mark.textContent = '確かめ用　12月10日からの直し'
        mark.style.cssText = ['position:absolute', 'top:22pt', 'right:28pt', 'z-index:10', 'padding:1.5pt 6pt 1.5pt calc(6pt + 0.15em)', `border:1.2pt solid ${red}`, 'background:#fff', `color:${red}`, "font-family:'BIZ UDPGothic',sans-serif", 'font-size:10pt', 'font-weight:700', 'line-height:1.4', 'letter-spacing:0.15em', 'white-space:nowrap'].join(';')
        const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth
        if (getComputedStyle(sheet).position === 'static') sheet.style.position = 'relative'
        sheet.append(mark)
        const b = sheet.getBoundingClientRect()
        return { sheet: { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 2 }, top: { x: (b.left + b.width * 0.35) * 2, y: b.top * 2, width: b.width * 0.65 * 2, height: b.height * 0.34 * 2 }, scale }
      }, sheetRect.toString(), RED)
      await sleep(300)
      await page.screenshot({ path: `${S}/mark-sheet-full.png` })
      crop('mark-sheet', box.sheet, true)
      await page.screenshot({ path: `${S}/mark-top-full.png` })
      crop('mark-top', box.top, true)
      await context.close()
    })
  } finally {
    server.close()
  }
  await withEdge(async (browser) => {
    const img = (name) => `data:image/png;base64,${readFileSync(`${S}/${name}.png`).toString('base64')}`
    const page = await browser.newPage()
    await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 })
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>
      body{font-family:"Yu Gothic UI","Meiryo",sans-serif;margin:0;padding:28px 32px;background:#f4f3ef;color:#2b2b2b;width:1336px}
      h1{font-size:24px;margin:0 0 6px} p.lead{margin:0 0 18px;font-size:15px;color:#444;line-height:1.7}
      .row{display:grid;gap:14px;align-items:start;grid-template-columns:1fr 1fr 1.3fr}
      figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
      figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
      figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px;line-height:1.6}
      figure img{width:100%;display:block;border:1px solid #eee}
      .tops{display:grid;gap:10px}
      </style>
      <h1>v144　確かめ用の印（紙の右上）</h1>
      <p class="lead">直したところに色を付けた PDF と、ページを選んで作った PDF は、どのページにも右上の余白に「確かめ用」の印が付きます（本文にはかかりません）。<br>
      最終提出の許可の前の「点検用」の印と同じ形です。白黒で印刷しても、灰色の枠で分かります。提出用（すべてのページ・色なし）には付きません。</p>
      <div class="row">
        <figure><figcaption>紙1枚（カラー）</figcaption><img src="${img('mark-sheet')}"></figure>
        <figure><figcaption>紙1枚（白黒）</figcaption><img src="${img('mark-sheet-gray')}"></figure>
        <div class="tops">
          <figure><figcaption>右上（カラー）</figcaption><img src="${img('mark-top')}"></figure>
          <figure><figcaption>右上（白黒）</figcaption><img src="${img('mark-top-gray')}"></figure>
        </div>
      </div>`,
      { waitUntil: 'load' },
    )
    await sleep(500)
    await page.screenshot({ path: `${OUT}/v144-check-mark.png`, fullPage: true })
  })
  console.log(`${OUT}/v144-check-mark.png`)
  process.exit(0)
}

try {
  await withEdge(async (browser) => {
    // ---- 紙面：ア・イ・ウ（色・白黒） ----
    for (const v of ['a', 'b', 'c']) {
      const { page, context } = await open(browser, false)
      await page.addStyleTag({ content: MARK_CSS[v] })
      const got = await markPaper(page)
      console.log(v, got.count)
      await sleep(300)
      await page.screenshot({ path: `${S}/paper-${v}-full.png` })
      crop(`paper-${v}`, got.zoom, true)
      if (v === 'b') {
        await page.screenshot({ path: `${S}/sheet-b-full.png` })
        crop('sheet-b', got.sheet)
      }
      await context.close()
    }
    // ---- PDF の窓（パソコン）：閉じた・比べる元を開いた ----
    for (const list of [false, true]) {
      const { page, context, at } = await open(browser, false)
      await page.click('.side .export')
      await page.waitForSelector('.modal .pdf-start', { timeout: 60000 })
      await sleep(400)
      await putDialog(page, `本文 ${at.n}ページ`, list)
      const name = list ? 'pc-list' : 'pc'
      await page.screenshot({ path: `${S}/${name}-full.png` })
      crop(name, await modalBox(page))
      await context.close()
    }
    // ---- スマホ ----
    {
      const { page, context, at } = await open(browser, true)
      await page.click('.nav-pdf')
      await page.waitForSelector('.modal .pdf-start', { timeout: 60000 })
      await sleep(400)
      await putDialog(page, `本文 ${at.n}ページ`, false)
      await page.evaluate(() => document.querySelector('.modal .v144-color').scrollIntoView({ block: 'center' }))
      await sleep(300)
      await page.screenshot({ path: `${S}/phone.png` })
      await context.close()
    }
  })
} finally {
  server.close()
}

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
    .c3{grid-template-columns:repeat(3,1fr)} .c2{grid-template-columns:1fr 1fr} .c21{grid-template-columns:1.15fr 1fr}
    figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
    figure.rec{border:2px solid #2f4a7a}
    figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
    figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px;line-height:1.6}
    figure img{width:100%;display:block;border-radius:3px;border:1px solid #eee}
    .lab{font-size:12.5px;color:#555;margin:2px 0 4px}
    .pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    </style>
    <h1>v144　直したところに、確かめ用の PDF だけ色を付ける（見本）</h1>
    <p class="lead">PDF の窓で「直したところに色を付ける」を選び、比べる元（前に作った PDF）を選ぶと、そのときから直した字に色が付きます。<br>
    色が付くのは、その確かめ用の PDF だけです。原稿には付かないので、戻す手間はなく、提出の PDF に色が入ることもありません。<br>
    消した所には小さな赤い印、直したところのある行には左の余白に赤い線を引きます。字の色だけなので、字の並びとページの組み方は変わりません。</p>
    <h2>1. 紙面の色の付け方（左：カラーで印刷、右：白黒で印刷したとき）</h2>
    <div class="row" style="grid-template-columns:1fr">
      <figure><figcaption>ア　赤い字<small>白黒で印刷すると、字の色の違いはほとんど分からない（余白の線と消した所の印は残る）</small></figcaption>
        <div class="pair"><div><div class="lab">カラー</div><img src="${img('paper-a')}"></div><div><div class="lab">白黒</div><img src="${img('paper-a-gray')}"></div></div></figure>
      <figure class="rec"><figcaption>イ　赤い字＋下線<small>おすすめ。白黒で印刷しても、下線で分かる</small></figcaption>
        <div class="pair"><div><div class="lab">カラー</div><img src="${img('paper-b')}"></div><div><div class="lab">白黒</div><img src="${img('paper-b-gray')}"></div></div></figure>
      <figure><figcaption>ウ　黄色の蛍光ペン<small>カラーでは目立つ。白黒では薄い灰色になる</small></figcaption>
        <div class="pair"><div><div class="lab">カラー</div><img src="${img('paper-c')}"></div><div><div class="lab">白黒</div><img src="${img('paper-c-gray')}"></div></div></figure>
    </div>
    <h2>2. PDF の窓（ピンクの枠が足す所）</h2>
    <div class="row c2">
      <figure><figcaption>「直したところに色を付ける」と、比べる元<small>「直したページだけ」を選ぶと、色の付くページだけの PDF になる（印刷する紙が少なくて済む）</small></figcaption><img src="${img('pc')}"></figure>
      <figure><figcaption>比べる元を選ぶところ<small>前に作った（すべてのページの）PDF の日時から選ぶ。先生に印刷して見せた日を選ぶ</small></figcaption><img src="${img('pc-list')}"></figure>
    </div>
    <h2>3. 紙1枚（イ）とスマホ</h2>
    <div class="row c21">
      <figure><figcaption>紙1枚（イ）<small>書き換えた所・書き足した一文・消した所</small></figcaption><img src="${img('sheet-b')}"></figure>
      <figure><figcaption>スマホの PDF の窓</figcaption><img src="${img('phone')}"></figure>
    </div>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v144-change-marks.png`, fullPage: true })
})
console.log(`${OUT}/v144-change-marks.png`)
