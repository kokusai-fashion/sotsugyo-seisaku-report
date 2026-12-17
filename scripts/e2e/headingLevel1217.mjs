// 見出しの段（中見出し ⇄ 小見出し）を切り替える・開いたときに原稿の写しの小見出しを戻す（届いた声 1217-001：開き直すと小見出しが
// 中見出しに戻っていた。依頼者の選択 2026-12-17 mockups/v145 案A：自動で戻す＋切り替えの道具）。これだけを流すときは node scripts/e2e/run.mjs headingLevel1217
// - パソコン：見出しを書いているとき、左の道具の「この見出し」に「小見出しにする」（小見出しのときは「中見出しにする」）。「元に戻す」で戻る
// - スマホ：見出しを書いているときの下の道具に「小見出しに」「中見出しに」
// - ログインして使っているとき、先生のフォルダの写しで小見出しだった見出しが、今は中見出しなら、開いたときに小見出しに戻し、
//   「小見出しを元に戻しました（nか所）」と知らせる。この端末では1回だけ（戻したあとで自分で中見出しにしたものは、また戻さない）
// どれを戻すか（同じ見出し・同じ名前・1つでも今も小見出しなら戻さない）は、単体テスト src/model/headingLevel.test.ts で確かめる
import { readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'
import { fakeDrive, routeGoogle } from './fakeGoogle.mjs'
import { closeGuide, fillGuideName } from './nameStep.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, timeout = 30000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(200)) if (await fn()) return true
  return false
}
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const config = JSON.parse(readFileSync(new URL('./config-fixture.json', import.meta.url), 'utf8'))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const ready = (page) => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
/** 見出しの段（3＝小見出し、2＝中見出し、null＝ない） */
const levelOf = (page, id) =>
  page.evaluate((id) => {
    const b = window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).find((x) => x.id === id)
    return b?.type === 'subheading' ? (b.level ?? 2) : null
  }, id)
const editHeading = async (page, id) => {
  await page.evaluate((id) => window.__editor.goToPage(window.__editor.pageOfBlock(id), 'none'), id)
  await ready(page)
  await page.evaluate((id) => window.__editor.openWhenReady(id, 1), id)
  await until(() => page.evaluate((id) => window.__editor.getSnapshot().editingId === id, id), 10000)
  await sleep(400)
}
/** 左の道具の「この見出し」のボタンの名前（絵の中の「ⅰ」「(1)」は除く） */
const ctxTools = (page) => page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => (b.querySelector(':scope > span')?.textContent ?? '').replace(/\s/g, '')))
const clickCtx = (page, word) => page.evaluate((word) => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.replace(/\s/g, '').includes(word))?.click(), word)

await withEdge(async (browser) => {
  // ---- パソコン：道具で段を切り替える（この端末だけ） ----
  {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    await page.evaluateOnNewDocument(TIPS_DONE)
    await page.setViewport({ width: 1366, height: 900 })
    await stubConfig(page)
    await answerConfirms(page, () => true)
    await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 120000 })
    await ready(page)
    await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
    await page.evaluate(() => document.querySelector('.g-opts button').click())
    await page.waitForSelector('.guide.step-word .g-word-opt.no')
    await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
    await closeGuide(page)
    await ready(page)
    await page.evaluate(setupWriting)
    await sleep(800)
    await ready(page)

    await editHeading(page, 's2')
    const before = await ctxTools(page)
    check('中見出しを書いているとき、左の道具の「この見出し」に「小見出しにする」と「削除」', before.join() === '小見出しにする,削除', before.join())
    await clickCtx(page, '小見出しにする')
    await sleep(500)
    await ready(page)
    await until(() => page.evaluate(() => window.__editor.getSnapshot().editingId === 's2'), 5000)
    await sleep(300)
    const after = await ctxTools(page)
    const paper = await page.evaluate(() => document.querySelector('.page-viewport.front [data-block-id="s2"]')?.closest('h2')?.textContent.trim() ?? '')
    check('押すと小見出しになり（紙面は「（1）デザイン説明」）、書いたまま、道具は「中見出しにする」に', (await levelOf(page, 's2')) === 3 && paper === '（1）デザイン説明' && after.join() === '中見出しにする,削除', JSON.stringify({ paper, after }))
    const del = await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('削除'))?.title ?? '')
    check('小見出しの「削除」の説明は「この小見出しを削除」', del === 'この小見出しを削除', del)
    await page.evaluate(() => window.__editor.finishEditing())
    await sleep(300)
    await page.evaluate(() => window.__editor.undo())
    await sleep(500)
    await ready(page)
    check('「元に戻す」で、中見出しに戻る', (await levelOf(page, 's2')) === 2)
    await editHeading(page, 's3')
    await clickCtx(page, '小見出しにする')
    await sleep(500)
    await ready(page)
    await editHeading(page, 's3')
    await clickCtx(page, '中見出しにする')
    await sleep(500)
    await ready(page)
    check('小見出しの「中見出しにする」で、中見出しに戻る', (await levelOf(page, 's3')) === 2)
    await editHeading(page, 'c2')
    const chapter = await ctxTools(page)
    check('大見出しには出さない', !chapter.some((t) => t.includes('見出しにする')), chapter.join())
    await context.close()
  }

  // ---- スマホ：見出しを書いているときの下の道具 ----
  {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    await page.evaluateOnNewDocument(TIPS_DONE)
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await stubConfig(page)
    await answerConfirms(page, () => true)
    await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 120000 })
    await ready(page)
    await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
    await page.evaluate(() => document.querySelector('.g-opts button').click())
    await page.waitForSelector('.guide.step-word .g-word-opt.no')
    await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
    await closeGuide(page)
    await ready(page)
    await page.evaluate(setupWriting)
    await sleep(800)
    await ready(page)
    await editHeading(page, 's2')
    const bar = () => page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row button')].map((b) => b.textContent.trim()))
    const row = () => page.evaluate(() => { const r = document.querySelector('.direct-bar .db-row'); return r ? r.scrollWidth <= r.clientWidth + 1 : false })
    const first = await bar()
    check('スマホで中見出しを書いているとき、下の道具に「小見出しに」（道具は画面の幅に入る）', first.some((t) => t.endsWith('小見出しに')) && (await row()), first.join('|'))
    await page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row button')].find((b) => b.textContent.trim().endsWith('小見出しに')).click())
    await sleep(600)
    await ready(page)
    await until(() => page.evaluate(() => window.__editor.getSnapshot().editingId === 's2'), 5000)
    await sleep(300)
    const second = await bar()
    check('押すと小見出しになり、道具は「中見出しに」', (await levelOf(page, 's2')) === 3 && second.some((t) => t.endsWith('中見出しに')), second.join('|'))
    await context.close()
  }

  // ---- ログインして使う：開いたとき、先生のフォルダの写しの小見出しを戻す ----
  {
    const drive = fakeDrive()
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    page.on('dialog', (d) => d.accept())
    await answerConfirms(page, () => true)
    await page.evaluateOnNewDocument(TIPS_DONE)
    await page.setViewport({ width: 1366, height: 900 })
    await routeGoogle(page, drive, config)
    await page.goto(`${APP}/`, { waitUntil: 'networkidle0' })
    await page.waitForSelector('.login-over .login-btn')
    await ready(page)
    await page.click('.login-btn')
    await page.waitForFunction(() => !document.querySelector('.login-over'), { timeout: 60000 })
    await page.waitForSelector('.guide .g-opts button')
    await page.evaluate(() => [...document.querySelectorAll('.guide .g-opts button')].find((b) => b.textContent.includes('コース')).click())
    await ready(page)
    await page.waitForSelector('.guide.step-word .g-word-opt.no')
    await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
    await fillGuideName(page)
    await page.waitForSelector('.guide .g-later')
    await page.evaluate(() => [...document.querySelectorAll('.guide button')].find((b) => b.textContent.includes('あとで入力する')).click())
    await ready(page)
    await page.evaluate(setupWriting)
    await sleep(800)
    await ready(page)
    await until(() => !!drive.report(), 30000)
    const myDrafts = () => drive.apiPosts.filter((p) => p.action === 'myDraft')
    const checks = () => drive.apiPosts.filter((p) => p.action === 'checkStatus').length
    const reopen = async () => {
      const n = checks()
      await page.reload({ waitUntil: 'networkidle0' })
      await ready(page)
      await page.waitForFunction(() => !document.querySelector('.login-over'), { timeout: 60000 })
      await until(() => checks() > n, 30000)
    }
    const toast = () => page.evaluate(() => document.querySelector('.undo-toast')?.textContent ?? '')

    // 10日前に作った PDF の写しでは、「デザイン説明」「使用素材」が小見出しだった（今の原稿では、どちらも中見出し）
    const tenDaysAgo = new Date(Date.now() - 10 * 86400_000).toISOString()
    drive.myDraft = await page.evaluate((at) => {
      const r = window.__editor.getSnapshot().report
      const old = { ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === 's2' || b.id === 's3' ? { ...b, level: 3 } : b)) })) }
      return JSON.stringify({ v: 1, kind: 'pdf', at, report: old, images: [] })
    }, tenDaysAgo)
    drive.lastPdf = { at: tenDaysAgo, errorsKnown: true, draft: true }
    await reopen()
    const restored = await until(async () => (await levelOf(page, 's2')) === 3 && (await levelOf(page, 's3')) === 3, 30000)
    const said = await toast()
    check('開いたとき、写しで小見出しだった見出しを小見出しに戻し、「小見出しを元に戻しました（2か所）」と知らせる', restored && said.includes('小見出しを元に戻しました（2か所）') && (await levelOf(page, 's1')) === 2, said)
    check('写しは1回だけ聞く（比べる元に足すのと同じ問い合わせ）', myDrafts().length === 1, String(myDrafts().length))
    const saved = await until(() => {
      const blocks = (drive.report()?.report?.body ?? []).flatMap((c) => c.blocks)
      return blocks.find((b) => b.id === 's2')?.level === 3 && blocks.find((b) => b.id === 's3')?.level === 3
    }, 30000)
    check('戻した原稿を、ドライブにも保存する', saved)

    // 開き直しても、もう聞かない・知らせない。自分で中見出しにしたものは、そのまま
    await editHeading(page, 's2')
    await clickCtx(page, '中見出しにする')
    await sleep(500)
    await ready(page)
    await page.evaluate(() => window.__editor.finishEditing())
    await until(() => (drive.report()?.report?.body ?? []).flatMap((c) => c.blocks).find((b) => b.id === 's2')?.level !== 3, 30000)
    await reopen()
    await sleep(3000)
    check('開き直しても、もう聞かない。自分で中見出しにした見出しは中見出しのまま', myDrafts().length === 1 && (await levelOf(page, 's2')) === 2 && (await levelOf(page, 's3')) === 3 && !(await toast()).includes('元に戻しました'), JSON.stringify({ asked: myDrafts().length, s2: await levelOf(page, 's2') }))

    // ほかの端末で開いた（この端末の印がない）：写しの小見出しが今も小見出しなので、何も戻さない
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.includes('minor-restored')) localStorage.removeItem(k)
    })
    await reopen()
    await until(() => myDrafts().length === 2, 30000)
    await sleep(2000)
    check('ほかの端末で開いても、自分で中見出しにした見出しは戻さない（写しの小見出しが、今も小見出しのものがある）', myDrafts().length === 2 && (await levelOf(page, 's2')) === 2 && !(await toast()).includes('元に戻しました'), String(myDrafts().length))
    await context.close()
  }
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
