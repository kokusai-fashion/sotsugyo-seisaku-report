// 大見出しの「削除」で、見出しだけ消すか、中身もすべて消すかを選ぶ（届いた声 1230-001：途中の大見出しだけを消して、後ろを詰めたかった。
// 前は中身もすべて消すしかなかった。依頼者の選択 2026-12-30 mockups/v146 案B）。これだけを流すときは node scripts/e2e/run.mjs headingOnly1230
// - スマホ（大見出しを詰めるコース。声を送った学生と同じ画面の大きさ）：窓の言葉、「やめる」、「見出しだけ消す」、知らせの「戻す」、「中身もすべて消す」、最初の大見出しは今までの窓
// - パソコン（詰めないコース）：左の道具の「削除」。前の章の終わりの改ページは除く。Ctrl+Z で戻る。空の大見出しは窓を出さない
import { mkdirSync, readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { closeGuide } from './nameStep.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = 'poc-output/headingOnly1230'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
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
const ready = (page) => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 60000 })

async function open(browser, phone) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.on('pageerror', (e) => check(`${phone ? 'スマホ' : 'パソコン'}：画面のエラーが出ない`, false, e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1')
    await page.setViewport({ width: 402, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1366, height: 900 })
  await stubConfig(page, phone ? { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, joinChapters: true } : c)) } : {})
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 90000 })
  await ready(page)
  await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt.no')
  await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
  await closeGuide(page)
  await ready(page)
  await page.evaluate(setupWriting)
  await sleep(600)
  await ready(page)
  return page
}
/** 本文の章（名前と、中のブロックの ID） */
const body = (page) => page.evaluate(() => window.__editor.getSnapshot().report.body.map((c) => `${c.title}:${c.blocks.map((b) => b.id).join(',')}`))
/** 紙面の見出しの行（いま出ているページ） */
const paper = (page) => page.evaluate(() => [...document.querySelectorAll('.page-viewport.front :is(h1, h2, h3)')].map((h) => h.textContent.trim()))
const modal = (page) =>
  page.evaluate(() => {
    const m = document.querySelector('.confirm-modal')
    if (!m) return null
    const box = m.getBoundingClientRect()
    const choices = [...m.querySelectorAll('.ask-choices button')]
    return {
      title: m.querySelector('h2').textContent,
      choices: choices.map((b) => `${b.querySelector('b').textContent}｜${b.querySelector('small').textContent}`),
      note: m.querySelector('.confirm-body').textContent,
      buttons: [...m.querySelectorAll('.row-buttons button')].map((b) => b.textContent.trim()),
      focus: document.activeElement?.textContent.trim(),
      fits: choices.every((b) => { const r = b.getBoundingClientRect(); return r.height >= 44 && r.left >= box.left && r.right <= box.right && b.scrollWidth <= b.clientWidth }) && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
    }
  })
const toast = (page) => page.evaluate(() => document.querySelector('.undo-toast')?.textContent ?? '')
/** 大見出しを書いている形にして、道具の「削除」を押す */
async function pressDelete(page, id, phone) {
  await page.evaluate((id) => window.__editor.goToPage(window.__editor.pageOfBlock(id), 'none'), id)
  await ready(page)
  await page.evaluate((id) => window.__editor.openWhenReady(id, 1), id)
  await page.waitForFunction((id) => window.__editor.getSnapshot().editingId === id, { timeout: 20000 }, id)
  await sleep(400)
  if (phone) await (await page.$('.direct-bar .db-row button.danger')).tap()
  else await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('削除')).click())
  await sleep(400)
}
const press = async (page, selector, phone) => {
  const b = await page.waitForSelector(selector, { timeout: 5000 })
  await (phone ? b.tap() : b.click())
  await sleep(700)
  await ready(page)
}
const CHOICES = ['見出しだけ消す｜文章や図は残り、前の章の続きになります。', '中身もすべて消す｜この章の中見出し・段落・図・表も消えます。']
/** 見出しだけ消したあとの章（2番目の章の中身が、1番目の章の続きに） */
const joinedOf = (was) => [`${was[0]},${was[1].split(':')[1]}`, was[2]]

async function phoneChecks(browser) {
  const page = await open(browser, true)
  const was = await body(page)
  await pressDelete(page, 'c2', true)
  const m = await modal(page)
  await page.screenshot({ path: `${OUT}/phone-choose.png` })
  check('スマホ：途中の大見出しの「削除」で、「見出しだけ消す」「中身もすべて消す」を選ぶ窓が出る（はじめは「やめる」を選んでいる）', m?.title === '大見出しを消しますか？' && m.choices.join() === CHOICES.join() && m.buttons.join() === 'やめる' && m.focus === 'やめる', JSON.stringify(m))
  check('スマホ：戻し方の言葉は「画面の上の「戻す」」、ボタンは窓の中に収まる', m?.note === 'どちらも、画面の上の「戻す」で戻せます。' && m.fits, JSON.stringify({ note: m?.note, fits: m?.fits }))
  await press(page, '.confirm-modal [data-confirm="cancel"]', true)
  check('スマホ：「やめる」なら、何も変わらない', (await body(page)).join('/') === was.join('/') && !(await modal(page)))
  await pressDelete(page, 'c2', true)
  await press(page, '[data-choice="title"]', true)
  const after = await body(page)
  const lines = await paper(page)
  const said = await toast(page)
  await page.screenshot({ path: `${OUT}/phone-title-only.png` })
  check('スマホ：「見出しだけ消す」で、大見出しだけが消え、中の文章・図は前の章の続きになる', after.join('/') === joinedOf(was).join('/'), after.join(' / '))
  check('スマホ：紙面でも大見出しの行がなくなり、中見出しの番号は前の章から続く（ⅳ．パターンと仮縫い）', !lines.some((l) => l.includes('制作過程')) && lines.some((l) => l.replace(/\s/g, '') === 'ⅳ．パターンと仮縫い'), lines.join('|'))
  check('スマホ：画面の下に「大見出しだけを消しました［戻す］」', said.startsWith('大見出しだけを消しました') && said.includes('戻す'), said)
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('c3'), 'none'))
  await ready(page)
  await sleep(300)
  const third = await paper(page)
  check('スマホ：後ろの大見出しの番号が1つ詰まる（Ⅱ．まとめ）', third.some((l) => l.replace(/\s/g, '') === 'Ⅱ．まとめ'), third.join('|'))
  await page.evaluate(() => window.__editor.undo())
  await sleep(600)
  await ready(page)
  check('スマホ：「戻す」で、大見出しも中身も元のとおり', (await body(page)).join('/') === was.join('/'))
  await pressDelete(page, 'c2', true)
  await press(page, '[data-choice="all"]', true)
  check('スマホ：「中身もすべて消す」なら、今までどおり章ごと消える', (await body(page)).join('/') === [was[0], was[2]].join('/') && (await toast(page)).startsWith('大見出し（章）を削除しました'), await toast(page))
  await press(page, '.undo-toast button', true)
  check('スマホ：知らせの「戻す」で、元のとおり', (await body(page)).join('/') === was.join('/'))
  await pressDelete(page, 'c1', true)
  const first = await modal(page)
  check('スマホ：いちばん前の大見出しは、続ける前の章がないので、今までどおりの窓', first?.title === '削除しますか？' && first.choices.length === 0 && first.buttons.join() === 'やめる,削除する' && first.note.includes('すべて消えます'), JSON.stringify(first))
  await press(page, '.confirm-modal [data-confirm="cancel"]', true)
}

async function pcChecks(browser) {
  const page = await open(browser, false)
  const plain = await body(page)
  // 前の章の終わりに改ページを入れておく（続きになるので、見出しだけ消すと除く）
  await page.evaluate(() => window.__editor.update((r) => ({ ...r, body: r.body.map((c) => (c.id === 'c1' ? { ...c, blocks: [...c.blocks, { type: 'pageBreak', id: 'pb1' }] } : c)) })))
  await sleep(400)
  await ready(page)
  const was = await body(page)
  await pressDelete(page, 'c2', false)
  const m = await modal(page)
  await page.screenshot({ path: `${OUT}/pc-choose.png` })
  check('パソコン：左の道具の「削除」でも同じ窓。戻し方の言葉は「「元に戻す」」', m?.choices.join() === CHOICES.join() && m.note === 'どちらも、「元に戻す」で戻せます。' && m.fits, JSON.stringify(m))
  await page.keyboard.press('Escape')
  await sleep(300)
  check('パソコン：Esc で閉じると、何も変わらない', !(await modal(page)) && (await body(page)).join('/') === was.join('/'))
  await pressDelete(page, 'c2', false)
  await press(page, '[data-choice="title"]', false)
  check('パソコン：「見出しだけ消す」で、中身は前の章の続きに（前の章の終わりの改ページは除く）', (await body(page)).join('/') === joinedOf(plain).join('/'), (await body(page)).join(' / '))
  await page.screenshot({ path: `${OUT}/pc-title-only.png` })
  await page.keyboard.down('Control')
  await page.keyboard.press('z')
  await page.keyboard.up('Control')
  await sleep(700)
  await ready(page)
  check('パソコン：Ctrl+Z で、改ページも大見出しも元のとおり', (await body(page)).join('/') === was.join('/') && (await toast(page)).includes('大見出しを戻しました'), await toast(page))
  await page.evaluate(() => window.__editor.update((r) => ({ ...r, body: [...r.body, { id: 'cx', title: '空の章', blocks: [{ type: 'paragraph', id: 'px', content: [] }] }] })))
  await sleep(400)
  await ready(page)
  await pressDelete(page, 'cx', false)
  await sleep(300)
  await ready(page)
  check('パソコン：何も書いていない大見出しは、今までどおり窓を出さずに消える', !(await modal(page)) && (await body(page)).join('/') === was.join('/'))
}

await withEdge(async (browser) => {
  await Promise.all([phoneChecks(browser), pcChecks(browser)])
})
const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
process.exitCode = passed === results.length ? 0 : 1
