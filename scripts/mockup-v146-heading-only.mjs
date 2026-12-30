// デザイン案 v146：大見出しの「削除」の確かめの窓に、「見出しだけ消す」（中身は前の章の続きにする）を足す（届いた声 1230-001）。
// 今は、大見出しを消すと中身もすべて消え、大見出しだけを消すことができない（スマホでは代わりの方法もない）。
// 紙面は本当に組んだもの。窓の中のボタンと言葉、知らせの言葉は、画面に仮に入れて撮る。
//   node scripts/mockup-v146-heading-only.mjs → mockups/v146/screens/*.png と mockups/v146/v146-heading-only.png
// （先に dist-e2e を作っておく：node scripts/e2e/run.mjs <名前>）
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9333'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v146'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })
const server = await serveBuilt(resolve('dist-e2e'), 4179)
const APP = 'http://localhost:4179'
const fixture = JSON.parse(readFileSync('scripts/e2e/config-fixture.json', 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const CSS = `
  :focus, :focus-visible { outline: none !important; }
  .v146-lead { margin: 0 0 12px; line-height: 1.8; }
  .v146-note { margin: 12px 0 0 !important; font-size: 12.5px; color: var(--muted); }
  /* 案A：3つのボタン */
  .v146-a.confirm-buttons { flex-wrap: nowrap; }
  .v146-a.confirm-buttons button { white-space: nowrap; }
  .app.phone .v146-a.confirm-buttons, .phone-v146 .v146-a.confirm-buttons { gap: 6px; }
  .phone-v146 .v146-a.confirm-buttons button { padding: 0 11px; }
  /* 案B：説明つきで選ぶ */
  .v146-choices { display: grid; gap: 10px; }
  .modal .v146-choices button { display: block; width: 100%; box-sizing: border-box; text-align: left; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: #fff; color: var(--ink); min-height: 44px; }
  .modal .v146-choices button b { display: block; font-size: 15.5px; color: var(--accent); }
  .modal .v146-choices button small { display: block; margin-top: 3px; font-size: 13px; line-height: 1.65; color: #4a4d54; word-break: auto-phrase; }
  .modal .v146-choices button.del b { color: var(--error); }
`

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1')
    await page.setViewport({ width: 402, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1.5 })
  await stubConfig(page, { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, joinChapters: true } : c)) })
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 60000 })
  const ready = () => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 60000 })
  await ready()
  await page.waitForSelector('.guide.step-course .g-opts button')
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt.no')
  await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
  await closeGuide(page)
  await ready()
  await page.evaluate(setupWriting)
  await sleep(600)
  await ready()
  await page.addStyleTag({ content: CSS })
  if (phone) await page.evaluate(() => document.body.classList.add('phone-v146'))
  return { page, ready }
}

/** 大見出し「Ⅱ．制作過程」を開いて「削除」を押し、本物の確かめの窓を出す */
async function openConfirm(page, ready) {
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('c2'), 'none'))
  await ready()
  await page.evaluate(() => window.__editor.openWhenReady('c2', 2))
  await page.waitForFunction(() => window.__editor.getSnapshot().editingId === 'c2')
  await sleep(400)
  await page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row button.danger, .palette .group.ctx .tb')].find((b) => b.textContent.includes('削除')).click())
  await page.waitForSelector('.confirm-modal')
  await sleep(350)
}
/** 窓の中を案の形に入れ替える */
const fill = (page, kind) =>
  page.evaluate((kind) => {
    const m = document.querySelector('.confirm-modal')
    const body = m.querySelector('.confirm-body')
    const buttons = m.querySelector('.confirm-buttons')
    const undo = document.body.classList.contains('phone-v146') ? '画面の上の「戻す」' : '「元に戻す」'
    m.querySelector('h2').textContent = '大見出しを消しますか？'
    if (kind === 'a') {
      body.innerHTML = `<p>「見出しだけ消す」を選ぶと、文章や図は残り、前の章の続きになります。</p><p>「中身も消す」を選ぶと、この章の中見出し・段落・図表もすべて消えます。</p><p>（${undo}で戻せます）</p>`
      buttons.classList.add('v146-a')
      buttons.innerHTML = '<button>やめる</button><button class="primary">見出しだけ消す</button><button class="danger-fill">中身も消す</button>'
    } else {
      body.innerHTML = `<div class="v146-choices"><button><b>見出しだけ消す</b><small>文章や図は残り、前の章の続きになります。</small></button><button class="del"><b>中身もすべて消す</b><small>この章の中見出し・段落・図・表も消えます。</small></button></div><p class="v146-note">どちらも、${undo}で戻せます。</p>`
      buttons.classList.remove('v146-a')
      buttons.innerHTML = '<button>やめる</button>'
    }
  }, kind)
const closeModal = (page) => page.evaluate(() => document.querySelector('.confirm-modal .close').click())

/** 4枚を撮る：今の窓・案A・案B・「見出しだけ消す」のあと（本当に組み直した紙面と、知らせ） */
async function shoot(browser, phone) {
  const { page, ready } = await open(browser, phone)
  const name = phone ? 'phone' : 'pc'
  const shot = (n) => page.screenshot({ path: `${S}/${name}-${n}.png` })
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('c2'), 'none'))
  await ready()
  await sleep(300)
  await shot('before')
  await openConfirm(page, ready)
  await shot('now')
  await fill(page, 'a')
  await sleep(150)
  const wide = await page.evaluate(() => { const b = document.querySelector('.confirm-buttons'); return `${b.scrollWidth}/${b.clientWidth}` })
  console.log(`${name} 案A のボタンの幅：${wide}`)
  await shot('a')
  await fill(page, 'b')
  await sleep(150)
  await shot('b')
  // 本物の「削除」の知らせ（［戻す］付き）を写しておき、言葉だけ変えて、見出しだけ消した紙面に重ねる
  await closeModal(page)
  await sleep(300)
  await page.evaluate(() => { window.__editor.finishEditing(); window.__editor.removeBlock('c2') })
  await page.waitForSelector('.undo-toast')
  await ready()
  await sleep(400)
  const toast = await page.evaluate(() => { const t = document.querySelector('.undo-toast'); const b = t.getBoundingClientRect(); return { html: t.outerHTML, box: { left: b.left, top: b.top, width: b.width, height: b.height } } })
  await page.evaluate(() => window.__editor.undo())
  await sleep(500)
  await ready()
  await page.evaluate(() => window.__editor.update((r) => ({ ...r, body: r.body.flatMap((c, i, all) => (c.id === 'c2' ? [] : [all[i + 1]?.id === 'c2' ? { ...c, blocks: [...c.blocks, ...all[i + 1].blocks] } : c])) })))
  await sleep(500)
  await ready()
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('s4'), 'none'))
  await ready()
  await sleep(400)
  await page.evaluate(({ html, box }) => {
    document.querySelectorAll('.undo-toast').forEach((e) => e.remove())
    const holder = document.createElement('div')
    holder.innerHTML = html
    const t = holder.firstElementChild
    // 本物の知らせと同じ場所に置く（言葉は、ボタンの外の字だけを入れ替える）
    Object.assign(t.style, { position: 'fixed', zIndex: '50', left: `${box.left}px`, top: `${box.top}px`, right: 'auto', bottom: 'auto', width: `${box.width}px`, height: `${box.height}px`, boxSizing: 'border-box', transform: 'none', animation: 'none', margin: '0' })
    const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT)
    const texts = []
    while (w.nextNode()) if (!w.currentNode.parentElement.closest('button')) texts.push(w.currentNode)
    texts.forEach((n, i) => (n.textContent = i === 0 ? '大見出しだけを消しました' : ''))
    ;(document.querySelector('.app') ?? document.body).append(t)
  }, toast)
  await sleep(500)
  await shot('after')
}

try {
  await withEdge(async (browser) => {
    await Promise.all([shoot(browser, true), shoot(browser, false)])
    // 一覧の1枚にまとめる
    const img = (name) => `data:image/png;base64,${readFileSync(`${S}/${name}.png`).toString('base64')}`
    const page = await browser.newPage()
    await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 })
    const fig = (n, title, note, rec) => `<figure${rec ? ' class="rec"' : ''}><figcaption>${title}<small>${note}</small></figcaption><img src="${img(n)}"></figure>`
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>
      body{font-family:"Yu Gothic UI","Meiryo",sans-serif;margin:0;padding:28px 32px;background:#f4f3ef;color:#2b2b2b;width:1336px}
      h1{font-size:24px;margin:0 0 6px} p.lead{margin:0 0 18px;font-size:15px;color:#444;line-height:1.7}
      h2{font-size:18px;margin:26px 0 10px;border-left:5px solid #2f4a7a;padding-left:10px}
      .row{display:grid;gap:14px;align-items:start} .c3{grid-template-columns:1fr 1fr 1fr} .c2{grid-template-columns:1fr 1fr}
      figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px} figure.rec{border:2px solid #2f4a7a}
      figcaption{font-size:16px;font-weight:bold;margin-bottom:8px} figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px}
      figure img{width:100%;display:block;border-radius:3px;border:1px solid #eee;box-sizing:border-box}
      </style>
      <h1>v146　大見出しの「削除」に「見出しだけ消す」を足す（見本）</h1>
      <p class="lead">大見出しを押して「削除」を押したときに出る窓です。「見出しだけ消す」を選ぶと、中の文章や図は残り、前の章の続きになります。<br>いちばん前の大見出しには前の章がないので、今までどおりの窓です。</p>
      <h2>1. スマホ：「削除」を押したときの窓</h2>
      <div class="row c3">
        ${fig('phone-now', '今', '中身もすべて消える。見出しだけは消せない')}
        ${fig('phone-a', '案A　ボタンを1つ足す', '今の窓に近い形。説明を読んでから、下のボタンを選ぶ')}
        ${fig('phone-b', '案B　説明つきで選ぶ（おすすめ）', 'どうなるかが、押すボタンの中に書いてある', true)}
      </div>
      <h2>2. 「見出しだけ消す」を押す前と、押したあと（紙面は本当に組んだもの。案A・案Bとも同じ）</h2>
      <div class="row c2" style="width:900px">
        ${fig('phone-before', '押す前', '「Ⅱ．制作過程」の下に、ⅰ．ⅱ．…と続いている')}
        ${fig('phone-after', '押したあと', '見出しの行だけが消え、中見出しの番号は前の章から続く。「戻す」で戻せる')}
      </div>
      <h2>3. パソコン</h2>
      <div class="row c2">
        ${fig('pc-a', '案A　ボタンを1つ足す', '後ろに見える紙面と道具は、今のまま')}
        ${fig('pc-b', '案B　説明つきで選ぶ（おすすめ）', '後ろに見える紙面と道具は、今のまま', true)}
      </div>`,
      { waitUntil: 'load' },
    )
    await sleep(300)
    await page.screenshot({ path: `${OUT}/v146-heading-only.png`, fullPage: true })
  })
} finally {
  server.close()
}
console.log(`${OUT}/v146-heading-only.png`)
