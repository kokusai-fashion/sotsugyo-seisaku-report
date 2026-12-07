// iPhone・iPad で、表のマスの中で改行すると、ツールが止まりかける（エラーの記録 2026-11-15・12-06：Maximum call stack size exceeded）。これだけを流すときは node scripts/e2e/run.mjs cellBreak1207
// - マスの中の改行は、改行の入力の知らせ（insertParagraph・insertLineBreak）を止めて、ブラウザの文字の入れ方（execCommand の insertText）で「\n」を入れる。
// - Safari（WebKit）は、この入れ方でも、改行ごとに改行の入力の知らせ（insertParagraph）を出す（Chrome・Edge は出さない）。
//   それをまた止めて execCommand を呼んでいたので、きりなく呼び続けて止まり、改行が入らなかった
// - ここでは Edge で、execCommand を Safari と同じ知らせを出すものに置き換えて確かめる（知らせを止められたら、その改行は入れない。WebKit の TypingCommand と同じ）
import { mkdirSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { openSample, showTable } from './tableShape.mjs'

const OUT = 'poc-output/cellBreak1207'
mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const CELL = 'tShapec41' // 「柄」の行の「なし」

/** execCommand を、Safari と同じく、改行ごとに改行の入力の知らせを出すものにする */
const actLikeSafari = (page) =>
  page.evaluate(() => {
    if (window.__realExec) return
    window.__realExec = document.execCommand.bind(document)
    window.__nested = 0
    document.execCommand = function (cmd, ui, value) {
      if (cmd === 'insertText' && typeof value === 'string' && value.includes('\n')) {
        window.__nested++
        const e = new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true })
        ;(document.activeElement ?? document.body).dispatchEvent(e)
        if (e.defaultPrevented) return false
      }
      return window.__realExec(cmd, ui, value)
    }
  })

const state = (page) => page.evaluate(() => ({ text: window.__editor.overlay.text, editing: window.__editor.getSnapshot().editingId, nested: window.__nested }))
const savedText = (page) =>
  page.evaluate((id) => {
    const cells = window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).filter((b) => b.type === 'table').flatMap((t) => t.rows.flatMap((r) => r.cells))
    return cells.find((c) => c.id === id)?.text ?? null
  }, CELL)

for (const phone of [false, true]) {
  const who = phone ? 'iPhone（スマホの形）' : 'iPad（パソコンの形）'
  await withEdge(async (browser) => {
    const { context, page, ready } = await openSample(browser, phone)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await showTable(page, ready)
    const at = await page.evaluate((id) => {
      const el = document.querySelector(`.page-viewport.front [data-cell-id="${id}"]`)
      el.scrollIntoView({ block: 'center' })
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, CELL)
    if (phone) await page.touchscreen.tap(at.x, at.y)
    else await page.mouse.click(at.x, at.y)
    await page.waitForFunction((id) => window.__editor.getSnapshot().editingId === id, { timeout: 10000 }, CELL).catch(() => {})
    await wait(400)
    await page.evaluate(() => window.__editor.overlay.setCaret(window.__editor.overlay.text.length))
    await actLikeSafari(page)

    await page.keyboard.press('Enter')
    await page.keyboard.type('無地')
    const enter = await state(page)
    await page.keyboard.down('Shift')
    await page.keyboard.press('Enter')
    await page.keyboard.up('Shift')
    await page.keyboard.type('光沢')
    const shift = await state(page)
    await page.screenshot({ path: `${OUT}/${phone ? 'phone' : 'pc'}.png` })
    const overflow = errors.filter((m) => /call stack/i.test(m))
    check(`${who}：マスの中で Enter を押すと改行が入り、そのマスを書き続ける`, enter.text === 'なし\n無地' && enter.editing === CELL && enter.nested >= 1, JSON.stringify(enter))
    check(`${who}：Shift+Enter でも改行が入る`, shift.text === 'なし\n無地\n光沢', JSON.stringify(shift))
    check(`${who}：改行で、ツールが止まらない（Maximum call stack size exceeded が出ない）`, overflow.length === 0 && shift.nested < 10, JSON.stringify({ errors: errors.slice(0, 3), nested: shift.nested }))

    // 書き終えると、原稿のマスにも改行が入る
    if (phone) await page.evaluate(() => window.__editor.finishEditing())
    else await page.keyboard.press('Escape')
    await ready()
    const saved = await savedText(page)
    check(`${who}：書き終えると、原稿のマスにも改行が入る`, saved === 'なし\n無地\n光沢', JSON.stringify(saved))
    await context.close()
  })
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
