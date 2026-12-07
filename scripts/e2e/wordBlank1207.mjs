// 本文に、まだ書いていないひな形のままの Word を選んだとき：確かめる窓で、そうと分かる言葉で知らせる（届いた声 1207-001 2026-12-07）。
// これだけを流すときは node scripts/e2e/run.mjs wordBlank1207
// - 学生は OneDrive のファイルに書いていて、ダウンロードのフォルダにあった空のひな形を選んでいた。前は「見出しや段落が読み取れませんでした」としか出ず、何が悪いのか分からなかった
// - ひな形の行（「〇〇〇〇」）もない Word（参考文献だけなど）は、今までの知らせのまま（表紙・目次・空の Word は、選んだときに別の知らせ）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { withEdge } from '../poc/edge.mjs'
import { makeDocx, p as wp } from './fixtures/docx.mjs'
import { stubConfig } from './configStub.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordblank-'))
// 学科のひな形のまま（大見出しと「〇〇〇〇」の行だけ）
const blank = path.join(dir, 'ひな形のまま', '04_本文.docx')
fs.mkdirSync(path.dirname(blank))
fs.writeFileSync(blank, makeDocx({ body: [wp('Ⅰ．企画・立案'), wp('ⅰ．〇〇〇〇'), wp('〇〇〇〇〇〇〇〇〇〇'), wp('Ⅱ．制作過程'), wp('〇〇〇〇〇〇〇〇〇〇'), wp('Ⅲ．まとめ'), wp('〇〇〇〇〇〇〇〇〇〇')].join('') }))
// 参考文献だけの Word（見出しも段落もなく、ひな形の行もない）
const empty = path.join(dir, '参考文献だけ', '04_本文.docx')
fs.mkdirSync(path.dirname(empty))
fs.writeFileSync(empty, makeDocx({ body: [wp('参考文献'), wp('『服飾史』文化出版局、2020年')].join('') }))

/** はじめての案内から Word を選び、「中身を確かめる」まで進めて、知らせの文と「読み込む」が押せるかを返す */
async function confirmOf(browser, file) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('sotsugyo-seisaku-report-tour', 'done'); localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done') } catch {} })
  await page.setViewport({ width: 1366, height: 768 })
  await stubConfig(page)
  await answerConfirms(page, () => true)
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 90000 })
  await page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !document.querySelector('.loading') }, { timeout: 120000 })
  await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt')
  await page.evaluate(() => document.querySelector('.g-word-opt:not(.no)').click())
  await page.waitForSelector('.word-file .acts button:not(.link)', { timeout: 20000 })
  const hint = await page.evaluate(() => document.querySelector('.modal')?.textContent ?? '')
  if (process.env.SHOT_DIR) await (await page.$('.modal'))?.screenshot({ path: `${process.env.SHOT_DIR}/wordPick.png` }).catch(() => {})
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.evaluate(() => document.querySelectorAll('.word-file .acts button:not(.link)')[0].click())])
  await chooser.accept([file])
  await page.waitForFunction(() => document.querySelector('.word-file.picked'), { timeout: 20000 })
  await wait(500)
  await page.evaluate(() => [...document.querySelectorAll('.modal .row-buttons button')].find((b) => b.textContent.includes('中身を確かめる'))?.click())
  await page.waitForSelector('.modal .word-warn', { timeout: 60000 })
  const out = await page.evaluate(() => ({
    warn: document.querySelector('.modal .word-warn')?.textContent ?? '',
    canImport: [...document.querySelectorAll('.modal .row-buttons button')].some((b) => b.textContent.includes('読み込む') && !b.disabled),
  }))
  out.hint = hint
  if (process.env.SHOT_DIR) await (await page.$('.modal'))?.screenshot({ path: `${process.env.SHOT_DIR}/wordBlank-${path.basename(path.dirname(file))}.png` }).catch(() => {})
  await context.close()
  return out
}

await withEdge(async (browser) => {
  const a = await confirmOf(browser, blank)
  check(
    'ひな形のままの Word：まだ書いていないひな形だと知らせ、OneDrive など別の場所を確かめてもらう（読み込むは押せない）',
    a.warn.includes('選んだ Word は、まだ書いていないひな形のままです（「〇〇〇〇」の行だけでした）。書いた Word が OneDrive など別の場所にないか確かめて、「選び直す」から選んでください。') && !a.warn.includes('見出し（「Ⅰ．」') && !a.canImport,
    a.warn.slice(0, 80),
  )
  check('ファイルを選ぶ窓：OneDrive をブラウザで開いて書いたときの落とし方を書く', a.hint.includes('OneDrive をブラウザで開いて書いたときは、Word の「ファイル」→「コピーの作成」→「コピーのダウンロード」で落とせます。'))
  const b = await confirmOf(browser, empty)
  check('参考文献だけの Word：今までどおり「見出しや段落が読み取れませんでした」（読み込むは押せない）', b.warn.includes('見出し（「Ⅰ．」「ⅰ．」）や段落が読み取れませんでした') && !b.warn.includes('ひな形のままです') && !b.canImport, b.warn.slice(0, 80))
})
fs.rmSync(dir, { recursive: true, force: true })

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
