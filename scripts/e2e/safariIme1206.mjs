// iPad・Mac の Safari で、日本語を打つと、カーソルの後ろの文字が消えていく（学生の知らせ 2026-12-06。iPad で書いていて）。これだけを流すときは node scripts/e2e/run.mjs safariIme1206
// - Safari は、日本語の変換を確定するとき、「変換中の字を消す（deleteCompositionText）」「確定した字を入れる（insertFromComposition）」の
//   2つの入力の知らせを、変換の終わり（compositionend）より前に出す（Chrome・Edge は出さない。WebKit の Editor::setComposition）。
//   パソコンの形（iPad の横向きも）の書く欄は、この2つを自分で受け持っていたが、原稿にはまだ変換中の字が入っていないので、
//   「変換中の字を消す」が、カーソルの後ろの、変換中の字と同じ数の字を消していた
// - ここでは Edge で、Safari と同じ順に知らせを出して確かめる（本物の変換と同じく、知らせを止められなかったときは、書く欄の中身を書き換える）
import { mkdirSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { openSample } from './writingWrap.mjs'

const OUT = 'poc-output/safariIme1206'
mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}

/**
 * Safari の日本語の変換を、同じ順の知らせでまねる。caret の所で、steps（変換中の字の移り変わり）を打ち、result で確定する（'' は、変換中の字を全部消した）。
 * 書く欄の中身・カーソルの位置を返す
 */
const safariCompose = (page, caret, steps, result) =>
  page.evaluate(
    async (caret, steps, result) => {
      const ov = window.__editor.overlay
      const el = document.querySelector('.overlay-clip:not([hidden]) .overlay-editor')
      const tick = () => new Promise((r) => setTimeout(r, 20))
      const posAt = (offset) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let acc = 0
        let last = null
        while (w.nextNode()) {
          const n = w.currentNode
          if (offset <= acc + n.length) return { node: n, offset: offset - acc }
          acc += n.length
          last = n
        }
        return last ? { node: last, offset: last.length } : { node: el, offset: 0 }
      }
      const domRange = (a, b) => {
        const p = posAt(a)
        const q = posAt(b)
        const r = document.createRange()
        r.setStart(p.node, p.offset)
        r.setEnd(q.node, q.offset)
        return r
      }
      const caretAt = (a) => {
        const s = window.getSelection()
        s.removeAllRanges()
        s.addRange(domRange(a, a))
      }
      // ブラウザが書く欄の中身を書き換える（知らせを止められなかったとき）
      const replace = (a, b, text) => {
        const r = domRange(a, b)
        r.deleteContents()
        if (text) r.insertNode(document.createTextNode(text))
        caretAt(a + text.length)
      }
      const fire = (inputType, data, a, b) => {
        const p = posAt(a)
        const q = posAt(b)
        const targetRanges = [new StaticRange({ startContainer: p.node, startOffset: p.offset, endContainer: q.node, endOffset: q.offset })]
        const e = new InputEvent('beforeinput', { inputType, data, isComposing: true, cancelable: true, bubbles: true, targetRanges })
        // Edge は Safari だけの知らせの名前（deleteCompositionText・insertFromComposition）を知らず、空にする。名前を付け直す
        Object.defineProperty(e, 'inputType', { value: inputType })
        el.dispatchEvent(e)
        return !e.defaultPrevented
      }
      const input = (inputType, data) => {
        const e = new InputEvent('input', { inputType, data, isComposing: true, bubbles: true })
        Object.defineProperty(e, 'inputType', { value: inputType })
        el.dispatchEvent(e)
      }

      ov.setCaret(caret)
      await tick()
      el.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }))
      let len = 0
      for (const s of steps) {
        if (fire('insertCompositionText', s, caret, caret + len)) replace(caret, caret + len, s)
        input('insertCompositionText', s)
        len = s.length
        await tick()
      }
      // 確定：変換中の字を消してから、確定した字を入れる（Safari の順）
      if (fire('deleteCompositionText', null, caret, caret + len)) replace(caret, caret + len, '')
      input('deleteCompositionText', null)
      await tick()
      if (result) {
        const at = ov.selectionOffsets().start
        if (fire('insertFromComposition', result, at, at)) replace(at, at, result)
        input('insertFromComposition', result)
        await tick()
      }
      el.dispatchEvent(new CompositionEvent('compositionend', { data: result, bubbles: true }))
      await tick()
      return { text: el.textContent, caret: ov.selectionOffsets().start }
    },
    caret,
    steps,
    result,
  )

const editorText = (page) => page.evaluate(() => document.querySelector('.overlay-clip:not([hidden]) .overlay-editor')?.textContent ?? '')
const ctrl = async (page, key) => {
  await page.keyboard.down('Control')
  await page.keyboard.press(key)
  await page.keyboard.up('Control')
}

await withEdge(async (browser) => {
  const { context, page, ready } = await openSample(browser, { width: 1600, height: 1000 })
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('p4'), 'none'))
  await ready()
  await page.evaluate(() => window.__editor.openEditor('p4', 0))
  await wait(200)
  const original = await editorText(page)
  const at = 6

  // 段落の途中で「かんじ」と打って「漢字」に確定する
  let r = await safariCompose(page, at, ['か', 'かん', 'かんじ'], '漢字')
  const want = original.slice(0, at) + '漢字' + original.slice(at)
  check(
    'Safari の変換の確定：確定した字が入り、カーソルの後ろの字は消えない',
    r.text === want,
    JSON.stringify({ want: want.slice(at - 2, at + 8), got: r.text.slice(at - 2, at + 8), lengthDiff: r.text.length - want.length }),
  )
  check('Safari の変換の確定：カーソルは確定した字の後ろ', r.caret === at + 2, `${r.caret}`)
  await page.screenshot({ path: `${OUT}/after-commit.png` })

  // Ctrl+Z で、確定した字だけが戻る
  await ctrl(page, 'z')
  await wait(80)
  check('確定したあと Ctrl+Z：打つ前に戻る', (await editorText(page)) === original)

  // 変換中の字を全部消した（Backspace）：中身は変わらない
  r = await safariCompose(page, at, ['か', 'かん'], '')
  check('Safari で、変換中の字を全部消した：カーソルの後ろの字は消えない', r.text === original, JSON.stringify({ got: r.text.slice(at - 2, at + 8), lengthDiff: r.text.length - original.length }))

  // 段落の最後で打つ（後ろに字がない）
  const end = original.length
  r = await safariCompose(page, end, ['て', 'てす', 'てすと'], 'テスト')
  check('段落の最後で確定：最後に入る', r.text === original + 'テスト', r.text.slice(-8))

  // 書き終えて、紙面の段落にも入っている
  await page.keyboard.press('Escape')
  await ready()
  const saved = await page.evaluate(() => {
    const p = window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).find((b) => b.id === 'p4')
    return (p?.content ?? []).map((n) => n.text ?? '').join('')
  })
  // 書き終えると、段落の終わりに「。」が付く（今までどおり：withPeriod）
  check('書き終えると、原稿にも同じ文が入る', saved === original + 'テスト。', saved.slice(-8))
  await context.close()
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
