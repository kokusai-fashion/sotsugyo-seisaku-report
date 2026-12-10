// 大見出しを前のページに詰める（届いた声 1210-001 から。依頼者の選択 2026-12-10 mockups/v140：コースで許して、学生が大見出しごとに選ぶ。
// 上は2行あける：プロデューサー・ジャーナリストコースの先生の選択）。これだけを流すときは node scripts/e2e/run.mjs chapterJoin1210
// - 学生（パソコン）：許したコースで大見出し（2番目から）を書いていると、左の道具の「この見出し」に「前に詰める」。押すと前のページに続き（上は2行）、
//   本文のページが1つ減り、道具は「次のページへ」（押すと戻る）。最初の大見出しには出ない
// - 許していないコース：道具は出ず、詰めた印のある大見出しも新しいページから
// - 学生（スマホ）：大見出しを書いているときの下の道具に「前に詰める」
// - 管理ページ：コースの「大見出しを詰める」のスイッチ。管理者も先生も切り替えて保存できる
import { mkdirSync, readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = 'poc-output/chapterJoin1210'
mkdirSync(OUT, { recursive: true })
const FILM = 'film-stage-costume'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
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

/** 学生のツールを開き、見本の原稿にする。allow：1つ目のコースで大見出しを詰めてよい */
async function openStudent(browser, { allow, phone = false }) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1366, height: 900 })
  await stubConfig(page, allow ? { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, joinChapters: true } : c)) } : {})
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
  return { context, page, ready }
}

/** 大見出しを開いて書いている形にする（その見出しのページへ送ってから） */
async function openHeading(page, ready, id) {
  await page.evaluate((id) => window.__editor.goToPage(window.__editor.pageOfBlock(id), 'none'), id)
  await ready()
  await page.evaluate((id) => window.__editor.openWhenReady(id, 2), id)
  await page.waitForFunction((id) => window.__editor.getSnapshot().editingId === id, { timeout: 20000 }, id)
  await wait(500)
}

/** 紙面の様子：本文のページ数・Ⅲ（c3）のページ・Ⅱ（c2）の最後のページ・詰めた印・Ⅲの上の空き（本文の1行の高さとの比） */
const paperState = (page) =>
  page.evaluate(() => {
    const ed = window.__editor
    const snap = ed.getSnapshot()
    // 紙面（組んだページ）のⅢの大見出し。上の空きは、本文の1行の高さ（line-height）の何倍か
    const h1 = [...document.querySelectorAll('h1.chapter:not([data-sentinel]) [data-block-id="c3"]')].map((e) => e.closest('h1')).find((e) => e && e.closest('[data-vivliostyle-page-container]'))
    const line = h1 ? parseFloat(getComputedStyle(h1.closest('section.body') ?? h1.parentElement).lineHeight) : NaN
    const gap = h1 && line > 0 ? Math.round((parseFloat(getComputedStyle(h1).marginTop) / line) * 100) / 100 : null
    return {
      bodyPages: snap.layout.bodyPages,
      c3Page: ed.pageOfBlock('c3'),
      c2Last: ed.pageOfBlock(snap.report.body[1].blocks.at(-1).id),
      joined: snap.report.body.find((c) => c.id === 'c3').joined ?? null,
      joinedClass: !!h1?.classList.contains('joined'),
      gap,
      editing: snap.editingId,
    }
  })
const headingTools = (page) => page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .ctx-label, .palette .group.ctx .tb')].map((b) => b.textContent.trim()).join('|'))
const clickTool = (page, label) => page.evaluate((label) => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.trim() === label).click(), label)

/** 管理ページを開き（試験用サーバーの保存を消してから）、映画・舞台衣装デザイナー コースを開く */
async function openAdmin(browser, teacher) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  page.on('dialog', (d) => void d.accept())
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(`${APP}/admin.html${teacher ? '?as=teacher' : ''}`, { waitUntil: 'networkidle0' })
  await page.evaluate(() => {
    for (const key of ['sotsugyo-admin-mock', 'sotsugyo-admin-mock-order', 'sotsugyo-admin-mock-checksheets']) localStorage.removeItem(key)
    sessionStorage.removeItem('sotsugyo-admin-section')
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.admin .side-nav button', { timeout: 30000 })
  await wait(400)
  await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find((b) => b.textContent.includes('コースごとの設定')).click())
  await wait(400)
  await page.evaluate((id) => {
    const c = document.querySelector(`.course[data-course-id="${id}"]`)
    if (!c.classList.contains('open')) c.querySelector('.open-btn').click()
  }, FILM)
  await page.waitForSelector(`.course.open[data-course-id="${FILM}"] #c-${FILM}-join`)
  await wait(200)
  return { context, page }
}
const joinRow = (page) =>
  page.evaluate((id) => {
    const input = document.querySelector(`#c-${id}-join`)
    const row = input?.closest('.set-row')
    const group = row?.closest('.set-list')?.previousElementSibling
    const labels = [...(row?.closest('.set-list')?.querySelectorAll('.set-row .lb') ?? [])].map((l) => l.firstChild?.textContent?.trim() ?? l.textContent.trim())
    return {
      group: group?.textContent ?? '',
      label: input?.closest('label')?.textContent.trim() ?? '',
      on: input?.checked ?? null,
      hint: row?.querySelector('.hint')?.textContent ?? '',
      changed: !!row?.querySelector('.lb .chg'),
      bar: document.querySelector('.dirty-bar .tx span')?.textContent ?? '',
      labels,
    }
  }, FILM)
async function save(page) {
  await page.evaluate(() => [...document.querySelectorAll('.save-group button, .dirty-bar button')].find((b) => b.offsetParent !== null && !b.disabled && b.textContent.includes('保存'))?.click())
  const modal = await page.waitForSelector('.confirm-modal', { timeout: 3000 }).catch(() => null)
  if (modal) await page.evaluate(() => document.querySelector('.confirm-modal [data-confirm="ok"]').click())
  await page.waitForFunction(() => !document.querySelector('.dirty-bar') && !document.querySelector('.confirm-modal'), { timeout: 10000 })
  await wait(300)
}
const savedJoin = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem('sotsugyo-admin-mock')).years[0].config.courses.find((c) => c.id === id).joinChapters ?? null, FILM)

await withEdge(async (browser) => {
  // ---- 学生（パソコン）：詰めてよいコース ----
  {
    const { context, page, ready } = await openStudent(browser, { allow: true })
    const before = await paperState(page)
    check('はじめは、Ⅲ（2番目からの大見出し）も新しいページから（Ⅱの最後のページの次）', before.joined === null && !before.joinedClass && before.c3Page === before.c2Last + 1, JSON.stringify(before))

    await openHeading(page, ready, 'c1')
    const first = await headingTools(page)
    check('最初の大見出し（Ⅰ）を書いているときは「前に詰める」が出ない', first.startsWith('この見出し') && !first.includes('前に'), first)

    await openHeading(page, ready, 'c3')
    const tools = await headingTools(page)
    check('Ⅲを書いていると、左の道具の「この見出し」に「前に詰める」（「削除」の前）', tools === 'この見出し|前に詰める|削除', tools)
    await page.screenshot({ path: `${OUT}/1-pc-before.png` })
    await clickTool(page, '前に詰める')
    await wait(400)
    await ready()
    await wait(600)
    const joined = await paperState(page)
    check(
      '「前に詰める」を押すと、Ⅲは前のページ（Ⅱの終わりと同じページ）に続き、本文のページが1つ減る',
      joined.joined === true && joined.joinedClass && joined.c3Page === joined.c2Last && joined.bodyPages === before.bodyPages - 1,
      JSON.stringify(joined),
    )
    check('詰めた大見出しの上は2行あく（本文の1行の高さの2倍）', joined.gap === 2, String(joined.gap))
    const after = await headingTools(page)
    check('押したあとも書いたまま（紙面はⅢのページへ）、道具は「次のページへ」', joined.editing === 'c3' && after === 'この見出し|次のページへ|削除', `${joined.editing} / ${after}`)
    await page.screenshot({ path: `${OUT}/2-pc-joined.png` })
    await clickTool(page, '次のページへ')
    await wait(400)
    await ready()
    await wait(600)
    const back = await paperState(page)
    check('「次のページへ」で戻る（印が消え、新しいページから・ページ数も元どおり）', back.joined === null && !back.joinedClass && back.c3Page === back.c2Last + 1 && back.bodyPages === before.bodyPages, JSON.stringify(back))

    // 段落を書いているときは出ない
    await page.evaluate(() => window.__editor.finishEditing())
    await ready()
    const para = await page.evaluate(() => window.__editor.getSnapshot().report.body[2].blocks.find((b) => b.type === 'paragraph').id)
    await page.evaluate((id) => window.__editor.goToPage(window.__editor.pageOfBlock(id), 'none'), para)
    await ready()
    await page.evaluate((id) => window.__editor.openWhenReady(id, 0), para)
    await page.waitForFunction((id) => window.__editor.getSnapshot().editingId === id, { timeout: 20000 }, para)
    await wait(400)
    const paraTools = await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => b.textContent.trim()).join('|'))
    check('段落を書いているときは「前に詰める」が出ない', !paraTools.includes('前に'), paraTools)
    await context.close()
  }

  // ---- 学生（パソコン）：許していないコース（今までどおり） ----
  {
    const { context, page, ready } = await openStudent(browser, { allow: false })
    const before = await paperState(page)
    await openHeading(page, ready, 'c3')
    const tools = await headingTools(page)
    check('許していないコース：大見出しを書いていても「前に詰める」が出ない', tools === 'この見出し|削除', tools)
    // 詰めた印のある原稿（スイッチを切ったコースなど）も、新しいページから
    await page.evaluate(() => window.__editor.update((r) => ({ ...r, body: r.body.map((c) => (c.id === 'c3' ? { ...c, joined: true } : c)) })))
    await wait(400)
    await ready()
    await wait(400)
    const st = await paperState(page)
    check('許していないコース：詰めた印があっても、新しいページから（ページ数も同じ）', st.joined === true && !st.joinedClass && st.c3Page === st.c2Last + 1 && st.bodyPages === before.bodyPages, JSON.stringify(st))
    await context.close()
  }

  // ---- 学生（スマホ）：大見出しを書いているときの下の道具に「前に詰める」 ----
  {
    const { context, page, ready } = await openStudent(browser, { allow: true, phone: true })
    await openHeading(page, ready, 'c3')
    const bar = () => page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row:not(.db-add) button')].map((b) => b.textContent.trim()).join('|'))
    const tools = await bar()
    check('スマホ：大見出しを書いていると、下の道具に「前に詰める」（「改ページ」と「削除」の間）', /改ページ\|前に詰める\|削除/.test(tools), tools)
    await page.screenshot({ path: `${OUT}/3-phone.png` })
    await page.evaluate(() => [...document.querySelectorAll('.direct-bar .db-row button')].find((b) => b.textContent.trim() === '前に詰める').click())
    await wait(400)
    await ready()
    await wait(600)
    const st = await paperState(page)
    const after = await bar()
    check('スマホ：押すと前のページに続き、道具は「次のページへ」', st.joined === true && st.c3Page === st.c2Last && after.includes('次のページへ'), `${JSON.stringify(st)} / ${after}`)
    await context.close()
  }

  // ---- 管理ページ：管理者も先生も、スイッチで切り替えて保存できる ----
  for (const teacher of [false, true]) {
    const who = teacher ? '先生' : '管理者'
    const { context, page } = await openAdmin(browser, teacher)
    let row = await joinRow(page)
    check(
      `${who}：「コースで選べること」の「図の枠」の下に「大見出しを詰める」のスイッチ「学生が前のページに詰めてよい」（はじめは使わない）と説明`,
      row.group === 'コースで選べること' && row.label === '学生が前のページに詰めてよい' && row.on === false && row.hint.includes('前のページに続けて書けます') && row.labels.indexOf('大見出しを詰める') === row.labels.indexOf('図の枠') + 1,
      JSON.stringify(row),
    )
    await page.evaluate((id) => document.querySelector(`#c-${id}-join`).click(), FILM)
    await wait(200)
    row = await joinRow(page)
    check(`${who}：入れると「変更あり」、帯に「大見出しを詰める」`, row.on === true && row.changed && row.bar.includes('大見出しを詰める'), JSON.stringify(row))
    await page.screenshot({ path: `${OUT}/${teacher ? 5 : 4}-${teacher ? 'teacher' : 'admin'}-on.png` })
    await save(page)
    check(`${who}：保存すると、試験用サーバーに「詰めてよい」が残る`, (await savedJoin(page)) === true)
    await page.evaluate((id) => document.querySelector(`#c-${id}-join`).click(), FILM)
    await wait(200)
    await save(page)
    check(`${who}：切って保存すると、項目ごと消える`, (await savedJoin(page)) === null)
    await context.close()
  }
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
if (failed) process.exit(1)
