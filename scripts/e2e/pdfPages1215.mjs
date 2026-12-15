// PDF の窓の「PDF にするページ」（依頼者 2026-12-15：指定ページのみの PDF。選択 mockups/v143 案D：印刷の画面と同じ選び方、番号は紙面の番号）。
// これだけを流すときは node scripts/e2e/run.mjs pdfPages1215
// - はじめは「すべてのページ」で、今までと同じ（ファイルの名前・印なし）
// - 「ページを指定」：紙面の番号（本文の1ページめが 1）と言葉で選び、すぐ下に入るページが出る。ない番号では作れない
// - 選んだページだけの PDF：そのページだけを撮り（番号は画面と同じ）、どのページにも右上に「確かめ用」の印。名前に「_本文1・3ページ」。
//   できた窓は「確かめ用の PDF です」で、「残ったまま保存しました」は出さない
// - 「いま開いているページだけ」、スマホの窓（欄の字は 16px、横にはみ出さない）
// 番号の読み方そのものは、単体テスト src/pdf/pageChoice.test.ts で確かめる
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const DOWNLOADS = resolve(`../e2e-downloads-pdfPages1215-${process.env.EDGE_PORT ?? '9333'}`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// SHOTS=フォルダ で、窓の写真も撮る（見た目の確かめ用）
const SHOTS = process.env.SHOTS ? resolve(process.env.SHOTS) : ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const shot = async (page, name) => {
  if (!SHOTS) return
  const box = await page.evaluate(() => { const b = document.querySelector('.modal').getBoundingClientRect(); return { x: Math.max(0, b.left - 4), y: Math.max(0, b.top - 4), width: b.width + 8, height: Math.min(b.height + 8, window.innerHeight) } })
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip: box })
}
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}

/** 学生のツールを開き、見本の原稿にして、本文の2ページめを開く。phone：スマホ（Android） */
async function openStudent(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  rmSync(DOWNLOADS, { recursive: true, force: true })
  mkdirSync(DOWNLOADS, { recursive: true })
  await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS, browserContextId: context.id })
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1366, height: 900 })
  await stubConfig(page)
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
  const kinds = await page.evaluate(() => window.__editor.getSnapshot().layout.kinds)
  const body = kinds.flatMap((k, i) => (k === 'body' ? [i] : []))
  await page.evaluate((i) => window.__editor.goToPage(i, 'none'), body[1])
  await ready()
  await wait(400)
  return { context, page, ready, kinds, body }
}

/** PDF の窓を開く */
async function openExport(page, phone) {
  await page.click(phone ? '.nav-pdf' : '.side .export')
  await page.waitForSelector('.modal .pdf-pages', { timeout: 60000 })
  await wait(300)
}

/** 書き出す前の窓のようす */
const startState = (page) =>
  page.evaluate(() => {
    const m = document.querySelector('.modal')
    return {
      legend: m.querySelector('.pdf-pages legend')?.textContent ?? '',
      options: [...m.querySelectorAll('.pdf-page-opt')].map((o) => o.querySelector('b')?.textContent ?? ''),
      checked: m.querySelector('.pdf-pages input[type=radio]:checked')?.value ?? '',
      input: !!m.querySelector('.pdf-pages-input'),
      focused: document.activeElement?.classList.contains('pdf-pages-input') ?? false,
      got: m.querySelector('.pdf-pages-got')?.textContent ?? '',
      ng: m.querySelector('.pdf-pages-got')?.classList.contains('ng') ?? false,
      file: m.querySelector('.pdf-file .fn')?.textContent ?? '',
      note: m.querySelector('.pdf-file small')?.textContent ?? '',
      startDisabled: m.querySelector('.pdf-start')?.disabled ?? null,
    }
  })

/** 「ページを指定」の欄に打つ（前の字は消す） */
async function typePages(page, text) {
  await page.focus('.modal .pdf-pages-input')
  await page.keyboard.down('Control')
  await page.keyboard.press('a')
  await page.keyboard.up('Control')
  await page.keyboard.press('Backspace')
  if (text) await page.type('.modal .pdf-pages-input', text)
  await wait(150)
}

/** PDF を作る（「保存する」を押してから、できた窓まで）。撮ったページ（印を置いたページの位置）と印の字、できた窓のようす、保存したファイル */
async function buildAndRead(page) {
  await page.evaluate(() => {
    window.__marked = []
    const pages = window.__editor.pageElements()
    window.__markObserver = new MutationObserver((list) => {
      for (const r of list) for (const n of r.addedNodes) if (n.classList?.contains('check-mark')) window.__marked.push({ at: pages.indexOf(n.parentElement), text: n.textContent })
    })
    window.__markObserver.observe(document.body, { childList: true, subtree: true })
  })
  await page.evaluate(() => document.querySelector('.modal .pdf-start').click())
  await page.waitForSelector('.modal .pdf-open, .modal .pdf-save', { timeout: 180000 })
  await page.waitForFunction(() => !document.querySelector('.modal h2')?.textContent.includes('開いています'), { timeout: 30000 }).catch(() => {})
  await wait(800)
  const done = await page.evaluate(() => {
    window.__markObserver.disconnect()
    const m = document.querySelector('.modal')
    return {
      marked: window.__marked,
      leftover: document.querySelectorAll('.check-mark').length,
      title: m.querySelector('h2')?.textContent ?? '',
      file: m.querySelector('.pdf-file .fn')?.textContent ?? '',
      size: m.querySelector('.pdf-file small')?.textContent ?? '',
      thumbs: [...m.querySelectorAll('.pdf-thumbs figure')].map((f) => f.textContent.trim()),
      note: m.querySelector('.pdf-partial-note')?.textContent ?? '',
      leftWarn: !!m.querySelector('.pdf-left-warn'),
    }
  })
  const files = readdirSync(DOWNLOADS).filter((f) => f.endsWith('.pdf'))
  return { ...done, files }
}

await withEdge(async (browser) => {
  // ---- パソコン ----
  const { context, page, kinds, body } = await openStudent(browser, false)
  await openExport(page, false)
  const first = await startState(page)
  await shot(page, 'pc-first')
  check(
    '書き出す前の窓に「PDF にするページ」：すべてのページ・いま開いているページだけ（本文 2ページ）・ページを指定。はじめは「すべてのページ」で、今までと同じファイルの名前',
    first.legend === 'PDF にするページ' && first.options.join('|') === 'すべてのページ|いま開いているページだけ（本文 2ページ）|ページを指定' && first.checked === 'all' && !first.input && !/_本文|_確かめ/.test(first.file) && first.startDisabled === false,
    JSON.stringify(first),
  )

  // ページを指定：番号を入れる欄へ移る。入れるまでは作れない
  await page.evaluate(() => document.querySelector('.modal .pdf-pages input[value=some]').click())
  await wait(200)
  const some = await startState(page)
  check('「ページを指定」を選ぶと、番号を入れる欄が出て、そこへ移る。入れるまでは作るボタンを押せない', some.checked === 'some' && some.input && some.focused && some.startDisabled === true && some.got === '', JSON.stringify(some))

  await typePages(page, '1, 3')
  const t13 = await startState(page)
  await shot(page, 'pc-1-3')
  check(
    '「1, 3」と入れると、すぐ下に「→ 本文 1ページ・本文 3ページ（2ページ）」、ファイルの名前に「_本文1・3ページ」、「確かめ用です」',
    t13.got === '→ 本文 1ページ・本文 3ページ（2ページ）' && !t13.ng && t13.file.endsWith('_本文1・3ページ.pdf') && t13.note.startsWith('確かめ用です') && t13.startDisabled === false,
    JSON.stringify(t13),
  )
  await typePages(page, '目次、１〜２')
  const words = await startState(page)
  check('言葉と全角もまぜられる（「目次、１〜２」→ 目次・本文 1〜2ページ（3ページ））', words.got === '→ 目次・本文 1〜2ページ（3ページ）' && words.file.endsWith('_目次・本文1-2ページ.pdf'), JSON.stringify(words))
  const last = kinds.filter((k) => k === 'body' || k === 'references').length
  await typePages(page, `1, ${last + 5}`)
  const over = await startState(page)
  await shot(page, 'pc-over')
  check('ない番号を入れると、赤い字で「ページの番号は N までです」と出て、作れない（ファイルの名前は元のまま）', over.ng && over.got === `ページの番号は ${last} までです（「${last + 5}」）` && over.startDisabled === true && !over.file.includes('_本文'), JSON.stringify(over))
  await typePages(page, 'あとがき')
  const unknown = await startState(page)
  check('分からない言葉は「「あとがき」は分かりません」', unknown.ng && unknown.got.startsWith('「あとがき」は分かりません') && unknown.startDisabled === true, JSON.stringify(unknown))

  // 作る：本文の1ページと3ページだけ（画面の紙面のそのページ）。どちらにも「確かめ用」の印。撮り終えたら印は外す
  await typePages(page, '1, 3')
  const made = await buildAndRead(page)
  await shot(page, 'pc-done')
  check(
    '「1, 3」で作ると、本文の1ページと3ページだけを撮り、どちらにも右上に「確かめ用」の印（撮り終えたら外す）',
    JSON.stringify(made.marked) === JSON.stringify([{ at: body[0], text: '確かめ用' }, { at: body[2], text: '確かめ用' }]) && made.leftover === 0,
    JSON.stringify(made.marked),
  )
  check(
    'できた窓：2ページの PDF（名前に「_本文1・3ページ」）、絵の下は「本文 1」「本文 3」、「本文 1ページ・本文 3ページだけの、確かめ用の PDF です」。「残ったまま保存しました」は出さない',
    made.file.endsWith('_本文1・3ページ.pdf') && made.size.startsWith('2ページ') && made.thumbs.join('|') === '本文 1|本文 3' && made.note.startsWith('本文 1ページ・本文 3ページだけの、確かめ用の PDF です。') && made.note.includes('「すべてのページ」で作ります') && !made.leftWarn,
    JSON.stringify(made),
  )
  check('「ダウンロード」には、その名前で保存する', made.files.length === 1 && made.files[0].endsWith('_本文1・3ページ.pdf'), JSON.stringify(made.files))
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '閉じる').click())
  await wait(400)

  // 窓を開き直すと、また「すべてのページ」から
  await openExport(page, false)
  const again = await startState(page)
  check('窓を開き直すと、また「すべてのページ」が選ばれている', again.checked === 'all' && !again.input, JSON.stringify(again))

  // いま開いているページだけ
  await page.evaluate(() => document.querySelector('.modal .pdf-pages input[value=here]').click())
  await wait(150)
  const hereState = await startState(page)
  rmSync(DOWNLOADS, { recursive: true, force: true })
  mkdirSync(DOWNLOADS, { recursive: true })
  const hereMade = await buildAndRead(page)
  check(
    '「いま開いているページだけ」：本文の2ページだけ（名前に「_本文2ページ」、印は「確かめ用」）',
    hereState.file.endsWith('_本文2ページ.pdf') && JSON.stringify(hereMade.marked) === JSON.stringify([{ at: body[1], text: '確かめ用' }]) && hereMade.size.startsWith('1ページ') && hereMade.thumbs.join('|') === '本文 2' && hereMade.note.startsWith('本文 2ページだけの'),
    JSON.stringify({ hereState, hereMade }),
  )
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '閉じる').click())
  await wait(400)

  // すべてのページ：今までどおり（印なし・全ページ・「確かめ用」の言葉なし）
  await openExport(page, false)
  rmSync(DOWNLOADS, { recursive: true, force: true })
  mkdirSync(DOWNLOADS, { recursive: true })
  const all = await buildAndRead(page)
  const pdfPages = kinds.length - (await page.evaluate(() => document.querySelectorAll('.print-skip').length))
  check('「すべてのページ」は今までどおり（印なし・絵の下は 1, 2, 3…・「確かめ用」の言葉なし）', all.marked.length === 0 && !all.note && all.thumbs[0] === '1' && all.thumbs.length >= pdfPages - 1 && !/_本文/.test(all.file), JSON.stringify({ all, pdfPages }))
  await context.close()

  // ---- スマホ ----
  const phone = await openStudent(browser, true)
  await openExport(phone.page, true)
  await phone.page.evaluate(() => document.querySelector('.modal .pdf-pages input[value=some]').click())
  await wait(300)
  await typePages(phone.page, '2')
  const ph = await phone.page.evaluate(() => {
    const m = document.querySelector('.modal')
    const input = m.querySelector('.pdf-pages-input')
    const box = m.querySelector('.pdf-pages').getBoundingClientRect()
    return { font: getComputedStyle(input).fontSize, inside: box.right <= m.getBoundingClientRect().right + 0.5 && box.left >= 0, scroll: document.documentElement.scrollWidth <= window.innerWidth, got: m.querySelector('.pdf-pages-got')?.textContent ?? '' }
  })
  check('スマホ：番号の欄の字は 16px（iPhone で画面が拡大されない）、選ぶ所は窓からはみ出さない', ph.font === '16px' && ph.inside && ph.scroll && ph.got === '→ 本文 2ページ（1ページ）', JSON.stringify(ph))
  if (SHOTS) await phone.page.screenshot({ path: `${SHOTS}/phone.png` })
  const phMade = await buildAndRead(phone.page)
  check('スマホでも、選んだページだけの確かめ用の PDF ができる', phMade.size.startsWith('1ページ') && phMade.note.startsWith('本文 2ページだけの'), JSON.stringify(phMade))
  await phone.context.close()
})
rmSync(DOWNLOADS, { recursive: true, force: true })

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
