// 届いた声 1208-003：本文の大見出し「参考文献」の下に文献を並べると、「文末に「。」を付ける」「体言止め」が出て、改行するたびに「。」が付いた。
// コースによっては、引用・参考文献を本文の大見出しの1つとして書く（依頼者 2026-12-08）。参考文献の見出しの下の段落は文献の並びとして扱う。
// 見出しは、プロデューサー・ジャーナリストコースの学生が実際に付けていた「引用文献、参考文献」（読点でつなぐ。2026-12-10 まで当たっていなかった）で試す。
// これだけを流すときは node scripts/e2e/run.mjs refs1208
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
const TIPS_DONE = () => { try { for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done'); localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0') } catch {} }
const URL_LINE = 'https://example.com/costume'
const BOOK_LINE = '文化花子『舞台衣装の歴史』文化出版局、2019年'

await withEdge(async (browser) => {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  await page.setViewport({ width: 1366, height: 768 })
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

  // セルフチェックの「本文のページ」の数（右の欄の行）と、組んだ本文のページ数
  const pagesRow = () =>
    page.evaluate(() => {
      const shown = /本文のページ\s*(\d+ページ)/.exec(document.querySelector('.side .sec.check')?.textContent ?? '')?.[1] ?? ''
      return { shown, laid: window.__editor.getSnapshot().layout.bodyPages }
    })
  const before = await pagesRow()

  // 本文の最後に、大見出し「引用文献、参考文献」と空の段落を足す
  await page.evaluate(() =>
    window.__editor.update((r) => ({ ...r, body: [...r.body, { id: 'cRefs', title: '引用文献、参考文献', blocks: [{ type: 'paragraph', id: 'rp1', content: [{ type: 'text', text: '' }] }] }] })),
  )
  await ready()
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('rp1'), 'none'))
  await ready()
  const texts = () => page.evaluate(() => window.__editor.getSnapshot().report.body.find((c) => c.id === 'cRefs').blocks.filter((b) => b.type === 'paragraph').map((b) => b.content.map((n) => n.text ?? '').join('')))

  // URL を打って Enter（段落が分かれる）→ 本を打って Esc（書き終える）
  await page.evaluate(() => window.__editor.openEditor('rp1', 0))
  await page.waitForFunction(() => window.__editor.getSnapshot().editingId === 'rp1', { timeout: 20000 })
  await wait(300)
  await page.keyboard.type(URL_LINE)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => { const s = window.__editor.getSnapshot(); return s.editingKind === 'paragraph' && s.editingId !== 'rp1' }, { timeout: 20000 })
  await wait(300)
  await page.keyboard.type(BOOK_LINE)
  await page.keyboard.press('Escape')
  await ready()
  await wait(600)
  const refs = await texts()
  check('大見出し「引用文献、参考文献」の下：URL の行で Enter しても「。」が付かない', refs[0] === URL_LINE, JSON.stringify(refs))
  check('大見出し「引用文献、参考文献」の下：本の行を Esc で書き終えても「。」が付かない', refs[1] === BOOK_LINE, JSON.stringify(refs))

  // 「参考文献」の章のページは、セルフチェックの本文のページに数えない（手順書。依頼者の選択 2026-12-08）
  const after = await pagesRow()
  check(
    'セルフチェックの「本文のページ」に、「参考文献」の章のページを数えない（組んだ本文のページは1つ増えても、数は同じ）',
    !!before.shown && after.laid === before.laid + 1 && after.shown === before.shown,
    `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
  )

  // 直すところ（右の欄）に、文献の段落の「文末に「。」」「体言止め」が出ない
  const side = await page.evaluate(() => document.querySelector('.side .sec.check')?.textContent ?? '')
  check('直すところに「文末に「。」を付ける」「体言止め」が出ない', !/文末に「。」|体言止め/.test(side), side.slice(0, 200))

  // ふつうの章では、今までどおり Esc で「。」が付く
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('p16'), 'none'))
  await ready()
  const end = await page.evaluate(() => window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).find((b) => b.id === 'p16').content.map((n) => n.text ?? '').join('').length)
  await page.evaluate((end) => window.__editor.openEditor('p16', end), end)
  await page.waitForFunction(() => window.__editor.getSnapshot().editingId === 'p16', { timeout: 20000 })
  await wait(300)
  await page.keyboard.type('完成した衣装を示す')
  await page.keyboard.press('Escape')
  await ready()
  await wait(400)
  const p16 = await page.evaluate(() => window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).find((b) => b.id === 'p16').content.map((n) => n.text ?? '').join(''))
  check('ふつうの章の段落は、今までどおり Esc で「。」が付く', p16.endsWith('完成した衣装を示す。'), p16.slice(-20))
  await context.close()
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
if (failed) process.exit(1)
