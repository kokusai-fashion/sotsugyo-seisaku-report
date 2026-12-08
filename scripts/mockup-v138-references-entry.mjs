// デザイン案 v138：引用・参考文献の入り口を見つけやすくする（依頼者 2026-12-08。届いた声 1208-003 で、本文に自分で「参考文献」の見出しを立てて
// 書いた学生がいた。いまの入り口は、使い方の「引用・参考文献」のボタンだけ。コースによっては文献を入れる学生がいる）。
// 学生用ツール（dist-e2e）の画面に、案ごとの入り口を仮に入れて撮る（ツール本体は変えない）。
//   node scripts/mockup-v138-references-entry.mjs → mockups/v138/screens/*.png と mockups/v138/v138-references-entry.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9382'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v138'
mkdirSync(`${OUT}/screens`, { recursive: true })
const server = await serveBuilt(resolve('dist-e2e'), 4175)
const APP = 'http://localhost:4175'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TIPS_DONE = () => { try { for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done'); localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0') } catch {} }
const LAST_BODY = 8
/** パソコンの画面全体（1440×900、1.5倍）から、左の部分（ページの並び・道具・紙面の左）を切り取る */
const cropLeft = (name) => {
  execFileSync('magick', [`${OUT}/screens/${name}-full.png`, '-crop', '960x1350+0+0', '+repage', `${OUT}/screens/${name}.png`])
  rmSync(`${OUT}/screens/${name}-full.png`)
}

// 案の入り口の見た目（ツールの色・線に合わせる）
const CSS = `
  .v138-slot { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; padding: 0; border: 0; background: none; color: var(--accent); font: inherit; }
  .v138-slot .box { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border: 1.5px dashed #9aa6b8; border-radius: 3px; background: rgba(255,255,255,.55); color: var(--accent); }
  .v138-slot .box b { font-size: 20px; line-height: 1; font-weight: 400; }
  .v138-slot .box small { font-size: 9.5px; line-height: 1.35; color: var(--muted, #6b6f76); text-align: center; }
  .v138-slot .name { color: var(--accent); }
  .v138-new { outline: 3px solid #d2407a !important; outline-offset: 2px; border-radius: 10px; }
  :focus, :focus-visible { outline: none !important; box-shadow: none !important; }
`

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 })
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
  await page.evaluate((i) => window.__editor.goToPage(i, 'none'), LAST_BODY)
  await ready()
  await page.addStyleTag({ content: CSS })
  await sleep(600)
  return { context, page, ready }
}

/** 道具のボタン（参考文献）を作る。見た目は、となりの道具のボタンを写して、絵だけ本の形にする */
const toolButton = () => {
  const like = document.querySelector('.palette .tb, .add-grid .tb')
  const b = like.cloneNode(true)
  b.removeAttribute('disabled')
  b.removeAttribute('aria-disabled')
  b.classList.remove('why-off')
  b.title = '引用・参考文献を入れる'
  b.querySelector('svg').innerHTML = '<path d="M6 4.5h12v15H6zM9 8.5h6M9 12h6M9 15.5h4" />'
  b.querySelector('span').textContent = '参考文献'
  return b
}

/** ページの並びの、点線の枠（本文の最後のページの後ろ） */
const slot = (phone) => {
  const t = [...document.querySelectorAll('.thumb-list .t')][8]
  const mini = t.querySelector('.mini').getBoundingClientRect()
  const s = document.createElement('button')
  s.className = 't v138-slot'
  s.innerHTML = `<span class="box" style="width:${mini.width}px;height:${mini.height}px"><b>＋</b><small>使うときだけ</small></span><span class="name">参考文献</span>`
  t.after(s)
  return s
}

try {
  await withEdge(async (browser) => {
    // ---- パソコン ----
    {
      const { page } = await open(browser, false)
      await page.evaluate(() => document.activeElement?.blur?.())
      await page.waitForFunction(() => [...document.querySelectorAll('.thumb-list .t .mini')].every((m) => m.childElementCount > 0), { timeout: 30000 }).catch(() => console.log('thumbs not ready'))
      await sleep(2500)
      // 案A：左の道具に「参考文献」（図・表の下に、ひとまとまりで）
      await page.evaluate((fn) => {
        const toolButton = new Function(`return (${fn})`)()
        const group = document.createElement('div')
        group.className = 'group'
        const b = toolButton()
        group.append(b)
        const note = document.createElement('div')
        note.className = 'ctx-note'
        note.innerHTML = '使うときだけ'
        group.append(note)
        const palette = [...document.querySelectorAll('.palette')].find((p) => p.offsetParent !== null)
        palette.querySelector('.group.undo-redo').before(group)
        group.classList.add('v138-new')
        document.activeElement?.blur?.()
        window.__v138 = document.querySelectorAll('.palette').length
      }, toolButton.toString())
      await sleep(800)
      console.log('palette group still there', await page.evaluate(() => !!document.querySelector('.palette .v138-new')))
      await page.screenshot({ path: `${OUT}/screens/pc-a-full.png` })
      cropLeft('pc-a')
      await page.evaluate(() => document.querySelector('.v138-new')?.remove())
      // 案B：左のページの並びに、本文の最後の後ろに点線の枠
      await page.evaluate((fn) => {
        const slot = new Function(`return (${fn})`)()
        const s = slot(false)
        s.classList.add('v138-new')
        const list = s.closest('.thumb-list')
        list.scrollTop = list.scrollHeight
      }, slot.toString())
      await sleep(1500)
      await page.screenshot({ path: `${OUT}/screens/pc-b-full.png` })
      cropLeft('pc-b')
    }
    // ---- スマホ ----
    {
      const { page } = await open(browser, true)
      const tab = (name) => page.evaluate((n) => [...document.querySelectorAll('.p-nav button')].find((b) => b.textContent.includes(n))?.click(), name)
      // 案A：「追加」の欄に「参考文献」（改ページのとなり）
      await tab('追加')
      await sleep(1000)
      await page.evaluate((fn) => {
        const toolButton = new Function(`return (${fn})`)()
        const b = toolButton()
        const grid = document.querySelector('.add-grid')
        ;[...grid.children].find((c) => c.textContent.includes('改ページ')).after(b)
        b.classList.add('v138-new')
        const hint = [...document.querySelectorAll('.sheet-hint')].pop()
        const p = document.createElement('p')
        p.className = 'sheet-hint'
        p.textContent = '引用・参考文献は、使うときだけ「参考文献」から入れます（本文の後ろにページができます）。'
        hint.after(p)
        document.activeElement?.blur?.()
      }, toolButton.toString())
      await sleep(400)
      await page.screenshot({ path: `${OUT}/screens/phone-a.png` })
      await tab('追加')
      await sleep(800)
      // 案B：「ページ一覧」に点線の枠
      await tab('ページ一覧')
      await sleep(1000)
      await page.evaluate((fn) => {
        const slot = new Function(`return (${fn})`)()
        slot(true).classList.add('v138-new')
        document.activeElement?.blur?.()
      }, slot.toString())
      await sleep(400)
      await page.screenshot({ path: `${OUT}/screens/phone-b.png` })
    }
  })
} finally {
  server.close()
}

// 一覧のページを撮る
await withEdge(async (browser) => {
  const p = await browser.newPage()
  await p.setViewport({ width: 1500, height: 900, deviceScaleFactor: 1.5 })
  await p.goto(pathToFileURL(resolve(`${OUT}/index.html`)).href, { waitUntil: 'load' })
  await p.evaluate(() => document.fonts.ready)
  await sleep(500)
  await p.screenshot({ path: `${OUT}/v138-references-entry.png`, fullPage: true })
})
console.log(`${OUT}/v138-references-entry.png`)
