// デザイン案 v145：見出しの段（中見出し ⇄ 小見出し）を、見出しを書いているときに切り替える。
// 開き直すと小見出しが中見出しに戻っていた不具合（届いた声 1217-001。2026-12-17 に直した）で、中見出しになった見出しを
// 消して入れ直さずに直せるように（依頼者の選択 2026-12-17：自動で戻す＋切り替えボタンの両方）。
// 紙面は本当に組んだもの。道具のボタンと知らせは、画面に仮に入れて撮る。
//   node scripts/mockup-v145-heading-level.mjs → mockups/v145/screens/*.png と mockups/v145/v145-heading-level.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9385'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v145'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })
const server = await serveBuilt(resolve('dist-e2e'), 4179)
const APP = 'http://localhost:4179'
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
const BASE_CSS = `
  .v145-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 8px; }
  :focus, :focus-visible { outline: none !important; }
`
const NOTICE = '小見出しを元に戻しました（3か所）'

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
  await page.addStyleTag({ content: BASE_CSS })
  return { context, page, ready }
}
/** 見出し s2（デザイン説明）の段を変える（本当に組み直す） */
const setLevel = async (page, ready, minor) => {
  await page.evaluate((minor) => {
    const r = window.__editor.getSnapshot().report
    const body = r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === 's2' ? { type: 'subheading', id: b.id, title: b.title, ...(minor ? { level: 3 } : {}) } : b)) }))
    window.__editor.replace({ ...r, body })
  }, minor)
  await sleep(400)
  await ready()
}
const editS2 = async (page, ready) => {
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('s2'), 'none'))
  await ready()
  await sleep(400)
  await page.evaluate(() => window.__editor.openWhenReady('s2', 2))
  await sleep(1000)
}
/** 左の道具の「この見出し」に、ボタンを足す（となりの「削除」を写して、絵と字だけ変える。絵は「見出しを足す」の中見出し・小見出しのもの） */
const addTools = (page, tools) =>
  page.evaluate((tools) => {
    const del = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('削除'))
    // 絵は、左の道具の「大見出し・中見出し・小見出し」（見出しを足す）のもの。字で探す（絵の中の ⅰ（1）を除いて比べる）
    const iconOf = (word) => [...document.querySelectorAll('.palette .tb')].find((b) => !b.closest('.group.ctx') && b.querySelector(':scope > span')?.textContent.replace(/\s/g, '') === word)?.querySelector('svg')?.innerHTML ?? ''
    for (const t of tools) {
      const b = del.cloneNode(true)
      b.classList.remove('danger', 'on')
      if (t.on) b.classList.add('on')
      b.classList.add('v145-new')
      b.title = t.title
      b.querySelector('svg').innerHTML = iconOf(t.icon)
      // 2行の名前は、本物の道具と同じ形（span.tb-line を行ごとに）
      const span = b.querySelector(':scope > span')
      span.removeAttribute('data-short')
      span.innerHTML = t.label.split('\n').map((line) => `<span class="tb-line">${line}</span>`).join('')
      del.before(b)
    }
  }, tools)
const leftBox = (page) =>
  page.evaluate(() => {
    const pal = document.querySelector('.palette').getBoundingClientRect()
    const paper = document.querySelector('.page-viewport.front [data-block-id="s2"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    const top = Math.max(0, pal.top - 12)
    const bottom = Math.min(window.innerHeight, Math.max(pal.bottom + 12, paper.top + paper.height * 0.55))
    return { x: Math.max(0, pal.left - 12) * 2, y: top * 2, width: (paper.right + 12 - Math.max(0, pal.left - 12)) * 2, height: (bottom - top) * 2 }
  })
const paperBox = (page) =>
  page.evaluate(() => {
    const b = document.querySelector('.page-viewport.front [data-block-id="s2"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    return { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 0.62 * 2 }
  })

try {
  await withEdge(async (browser) => {
    // ---- パソコン ----
    {
      const { page, context, ready } = await open(browser, false)
      console.log('add tools:', await page.evaluate(() => [...document.querySelectorAll('.palette .tb')].map((b) => b.textContent.replace(/\s/g, '')).join('|')))
      // 今の紙面（中見出しの「ⅱ．デザイン説明」）と、小見出しにしたあとの紙面（「（1）デザイン説明」）
      await editS2(page, ready)
      await page.evaluate(() => window.__editor.finishEditing())
      await sleep(500)
      await page.screenshot({ path: `${S}/paper-now-full.png` })
      crop('paper-now', await paperBox(page))
      // 案A：1つのボタン（中見出しのとき「小見出しにする」、小見出しのとき「中見出しにする」）
      await editS2(page, ready)
      await addTools(page, [{ label: '小見出し\nにする', icon: '小見出し', title: 'この中見出しを、小見出しにする（（1）の番号が付きます）' }])
      await sleep(400)
      await page.screenshot({ path: `${S}/pc-a-full.png` })
      crop('pc-a', await leftBox(page))
      // 案B：2つ並べて、今の段に色（押すと、その段になる）
      await page.evaluate(() => document.querySelectorAll('.v145-new').forEach((e) => e.remove()))
      await addTools(page, [
        { label: '中見出し', icon: '中見出し', title: 'いまは中見出し', on: true },
        { label: '小見出し', icon: '小見出し', title: '小見出しにする（（1）の番号が付きます）' },
      ])
      await sleep(400)
      await page.screenshot({ path: `${S}/pc-b-full.png` })
      crop('pc-b', await leftBox(page))
      // 押したあと（本当に小見出しにして組んだ紙面）
      await page.evaluate(() => window.__editor.finishEditing())
      await setLevel(page, ready, true)
      await editS2(page, ready)
      await addTools(page, [{ label: '中見出し\nにする', icon: '中見出し', title: 'この小見出しを、中見出しにする' }])
      await sleep(400)
      await page.screenshot({ path: `${S}/pc-a-after-full.png` })
      crop('pc-a-after', await leftBox(page))
      await page.evaluate(() => document.querySelectorAll('.v145-new').forEach((e) => e.remove()))
      await addTools(page, [
        { label: '中見出し', icon: '中見出し', title: '中見出しにする' },
        { label: '小見出し', icon: '小見出し', title: 'いまは小見出し', on: true },
      ])
      await sleep(400)
      await page.screenshot({ path: `${S}/pc-b-after-full.png` })
      crop('pc-b-after', await leftBox(page))
      await page.evaluate(() => window.__editor.finishEditing())
      await sleep(400)
      await page.screenshot({ path: `${S}/paper-after-full.png` })
      crop('paper-after', await paperBox(page))
      // 自動で戻したときの知らせ（開いたとき。画面の下）
      await page.evaluate((text) => window.__editor.showNotice(text), NOTICE)
      await sleep(700)
      const nb = await page.evaluate(() => {
        const t = document.querySelector('.undo-toast').getBoundingClientRect()
        return { x: (t.left - 200) * 2, y: (t.top - 300) * 2, width: (t.width + 400) * 2, height: (t.height + 330) * 2 }
      })
      await page.screenshot({ path: `${S}/pc-notice-full.png` })
      crop('pc-notice', nb)
      await context.close()
    }
    // ---- スマホ：見出しを書いているときの下の道具 ----
    {
      const { page, context, ready } = await open(browser, true)
      await editS2(page, ready)
      await page.evaluate(() => {
        const del = [...document.querySelectorAll('.direct-bar .db-row button')].find((b) => b.textContent.includes('削除'))
        const b = del.cloneNode(true)
        b.classList.remove('danger')
        b.classList.add('v145-new')
        b.querySelector('svg').outerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><text x="12" y="17.6" text-anchor="middle" font-size="13" font-weight="700" font-family="\'BIZ UDMincho\', serif" fill="currentColor" stroke="none">(1)</text></svg>'
        b.querySelector('span').textContent = '小見出しに'
        del.before(b)
      })
      await sleep(400)
      console.log('phone bar:', await page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row button')].map((b) => `${b.textContent.trim()}:${Math.round(b.getBoundingClientRect().width)}`).join('|'), ''))
      console.log('bar overflow:', await page.evaluate(() => { const r = document.querySelector('.direct-bar .db-row'); return `${r.scrollWidth}/${r.clientWidth}` }))
      await page.screenshot({ path: `${S}/phone-full.png` })
      crop('phone', await page.evaluate(() => { const r = document.querySelector('.direct-bar').getBoundingClientRect(); return { x: 0, y: (r.top - 230) * 2, width: 390 * 2, height: (r.height + 230) * 2 } }))
      await page.evaluate(() => window.__editor.finishEditing())
      await sleep(500)
      await page.evaluate((text) => window.__editor.showNotice(text), NOTICE)
      await sleep(700)
      await page.screenshot({ path: `${S}/phone-notice-full.png` })
      crop('phone-notice', await page.evaluate(() => { const t = document.querySelector('.undo-toast').getBoundingClientRect(); return { x: 0, y: (t.top - 200) * 2, width: 390 * 2, height: Math.min(844 - t.top + 200, 844) * 2 } }))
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
    .c2{grid-template-columns:1fr 1fr} .c3{grid-template-columns:1fr 1fr .62fr} .c4{grid-template-columns:1.3fr .85fr .85fr}
    figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
    figure.rec{border:2px solid #2f4a7a}
    figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
    figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px}
    figure img{width:100%;display:block;border-radius:3px}
    </style>
    <h1>v145　見出しの段を切り替える・自動で戻した知らせ（見本）</h1>
    <p class="lead">中見出しを書いているときに押すと小見出しになり、小見出しを書いているときに押すと中見出しになります（番号は自動で付け直します）。<br>
    消して入れ直さなくても、中見出しに変わってしまった見出しを1回で直せます。大見出しは、今までどおりです。</p>
    <h2>1. 紙面（見本の原稿の「ⅱ．デザイン説明」を小見出しにしたところ。紙面は本当に組んだもの）</h2>
    <div class="row c2">
      <figure><figcaption>今：中見出し<small>ⅰ．ⅱ．ⅲ．と並ぶ</small></figcaption><img src="${img('paper-now')}"></figure>
      <figure><figcaption>小見出しにしたあと<small>ⅰ．の下の（1）になり、あとの中見出しの番号が詰まる</small></figcaption><img src="${img('paper-after')}"></figure>
    </div>
    <h2>2. パソコン：見出しを書いているとき、左の道具の「この見出し」</h2>
    <div class="row c2">
      <figure class="rec"><figcaption>案A　ボタン1つ（おすすめ）<small>中見出しのとき「小見出しにする」。大見出しの「前に詰める」と同じ形</small></figcaption><img src="${img('pc-a')}"></figure>
      <figure><figcaption>案B　2つ並べる<small>いまの段に色。押した方の段になる。上の「見出しを足す」の中見出し・小見出しと名前が同じで、まぎらわしい</small></figcaption><img src="${img('pc-b')}"></figure>
      <figure class="rec"><figcaption>案A　押したあと<small>ボタンは「中見出しにする」（押すと戻る）</small></figcaption><img src="${img('pc-a-after')}"></figure>
      <figure><figcaption>案B　押したあと<small>「小見出し」に色が移る</small></figcaption><img src="${img('pc-b-after')}"></figure>
    </div>
    <h2>3. スマホ・自動で戻したときの知らせ</h2>
    <div class="row c4">
      <figure><figcaption>開いたときの知らせ（パソコン）<small>先生のフォルダの原稿の写しを手がかりに、中見出しになっていた小見出しを戻したとき。1回だけ出る</small></figcaption><img src="${img('pc-notice')}"></figure>
      <figure><figcaption>スマホ<small>見出しを書いているときの下の道具に「小見出しに」（案A）</small></figcaption><img src="${img('phone')}"></figure>
      <figure><figcaption>スマホの知らせ</figcaption><img src="${img('phone-notice')}"></figure>
    </div>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v145-heading-level.png`, fullPage: true })
})
console.log(`${OUT}/v145-heading-level.png`)
