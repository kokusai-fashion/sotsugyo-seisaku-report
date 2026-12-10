// 図の枠（ほかのコースの先生の依頼から。依頼者の選択 2026-12-09 mockups/v139：コースのスイッチでまとめて枠をつけ、学生が図ごとに外せる。
// 線は限りなく黒に近い灰色の 0.5pt。先生も切り替えられる）。これだけを流すときは node scripts/e2e/run.mjs figureFrame1209
// - 学生（パソコン）：枠をつけるコースは、本文の図の写真に枠。紙面の組み方は枠がないときと同じ。図を選ぶと「枠を外す」→ その図だけ外れ、「枠をつける」で戻る。PDF にも枠
// - 枠をつけないコース：枠も道具も出ない
// - 学生（スマホ）：図の道具の「写真」の中に「枠を外す」
// - 低いノートパソコンの画面（1280×720）でも、図の道具が台に入りきる
// - 管理ページ：コースの「図の枠」のスイッチ。管理者も先生も切り替えて保存できる
import { mkdirSync, readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = 'poc-output/figureFrame1209'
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

/** 学生のツールを開き、見本の原稿（図あり）にして、デザイン画（f1）のページへ。frame：1つ目のコースで図に枠をつける */
async function openStudent(browser, { frame, phone = false, size = { width: 1366, height: 900 } }) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport(size)
  await stubConfig(page, frame ? { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, figureFrame: true } : c)) } : {})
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
  await page.evaluate(() => window.__editor.goToPage(window.__editor.pageOfBlock('f1'), 'none'))
  await ready()
  await wait(300)
  return { context, page, ready }
}

/** 紙面のデザイン画（f1）の様子：枠の線（outline）・枠の印・紙面の上の位置（ページの中の割合） */
const figureState = (page) =>
  page.evaluate(() => {
    const fig = document.querySelector('.page-viewport.front figure[data-figure-id="f1"]')
    const sheet = fig.closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    const img = fig.querySelector(':scope > img, :scope > .fig-crop')
    const s = getComputedStyle(img)
    const r = img.getBoundingClientRect()
    const rel = (v, w) => Math.round((v / w) * 10000) / 10000
    const ed = window.__editor
    return {
      frames: !!fig.closest('section.body.frames'),
      noFrameMark: fig.hasAttribute('data-no-frame'),
      outline: s.outlineStyle === 'none' ? 'none' : `${s.outlineStyle} ${s.outlineColor} ${s.outlineOffset}`,
      outlinePx: parseFloat(s.outlineWidth),
      at: [rel(r.left - sheet.left, sheet.width), rel(r.top - sheet.top, sheet.height), rel(r.width, sheet.width), rel(r.height, sheet.height)],
      pages: ed.getSnapshot().layout.kinds.length,
      page: ed.pageOfBlock('f1'),
      noFrame: ed.getSnapshot().report.body.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'figureRow' ? b.figures : [])).find((f) => f.id === 'f1').noFrame ?? null,
    }
  })

/** ツールの中で作る PDF（「PDF を書き出す」と同じ部品）で、デザイン画の左の縁のまわり（縁の左右 3px）のいちばん暗い明るさ（0〜255） */
const pdfEdge = (page) =>
  page.evaluate(async () => {
    const { buildPdf } = await window.__import('pdf/exportPdf.ts')
    const ed = window.__editor
    const sheetEl = ed.pageElements()[ed.pageOfBlock('f1')]
    const img = sheetEl.querySelector('figure[data-figure-id="f1"] > img, figure[data-figure-id="f1"] > .fig-crop')
    const pr = sheetEl.getBoundingClientRect()
    const ir = img.getBoundingClientRect()
    const rel = { x: (ir.left - pr.left) / pr.width, y: (ir.top + ir.height * 0.5 - pr.top) / pr.height }
    let darkest = null
    await buildPdf([sheetEl], {
      title: 'frame-check',
      onPage: ({ canvas }) => {
        const ctx = canvas.getContext('2d')
        const x = Math.round(canvas.width * rel.x)
        const y = Math.round(canvas.height * rel.y)
        let min = 255
        for (let dx = -3; dx <= 3; dx++) {
          const d = ctx.getImageData(x + dx, y, 1, 1).data
          min = Math.min(min, (d[0] + d[1] + d[2]) / 3)
        }
        darkest = Math.round(min)
      },
    })
    return darkest
  })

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
  await page.waitForSelector(`.course.open[data-course-id="${FILM}"] #c-${FILM}-frame`)
  await wait(200)
  return { context, page }
}
const frameRow = (page) =>
  page.evaluate((id) => {
    const input = document.querySelector(`#c-${id}-frame`)
    const row = input?.closest('.set-row')
    const group = row?.closest('.set-list')?.previousElementSibling
    return {
      group: group?.textContent ?? '',
      label: input?.closest('label')?.textContent.trim() ?? '',
      on: input?.checked ?? null,
      hint: row?.querySelector('.hint')?.textContent ?? '',
      changed: !!row?.querySelector('.lb .chg'),
      bar: document.querySelector('.dirty-bar .tx span')?.textContent ?? '',
    }
  }, FILM)
async function save(page) {
  await page.evaluate(() => [...document.querySelectorAll('.save-group button, .dirty-bar button')].find((b) => b.offsetParent !== null && !b.disabled && b.textContent.includes('保存'))?.click())
  const modal = await page.waitForSelector('.confirm-modal', { timeout: 3000 }).catch(() => null)
  if (modal) await page.evaluate(() => document.querySelector('.confirm-modal [data-confirm="ok"]').click())
  await page.waitForFunction(() => !document.querySelector('.dirty-bar') && !document.querySelector('.confirm-modal'), { timeout: 10000 })
  await wait(300)
}
const savedFrame = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem('sotsugyo-admin-mock')).years[0].config.courses.find((c) => c.id === id).figureFrame ?? null, FILM)

await withEdge(async (browser) => {
  // ---- 学生（パソコン）：枠をつけるコース ----
  {
    const { context, page, ready } = await openStudent(browser, { frame: true })
    const on = await figureState(page)
    check(
      '枠をつけるコース：本文の図の写真に、限りなく黒に近い灰色（#333）の細い線の枠（0.5pt を内側に）',
      on.frames && !on.noFrameMark && on.outline.startsWith('solid rgb(51, 51, 51)') && on.outline.endsWith('px') && on.outline.includes('-') && on.outlinePx > 0 && on.outlinePx < 1.5,
      JSON.stringify(on),
    )
    await page.screenshot({ path: `${OUT}/1-pc-frame.png` })
    // 枠を付けないときと、紙面の組み方が同じ（ページ数・図のページ・図の位置と大きさ）
    await page.evaluate(() => {
      const ed = window.__editor
      ed.setConfig({ ...ed.config, courses: ed.config.courses.map((c) => ({ ...c, figureFrame: undefined })) })
    })
    await wait(400)
    await ready()
    const plain = await figureState(page)
    check(
      '枠があってもなくても、紙面の組み方は同じ（ページ数・図のページ・図の位置と大きさ）',
      !plain.frames && plain.outline === 'none' && plain.pages === on.pages && plain.page === on.page && JSON.stringify(plain.at) === JSON.stringify(on.at),
      `${JSON.stringify(on.at)} / ${JSON.stringify(plain.at)}`,
    )
    await page.evaluate(() => {
      const ed = window.__editor
      ed.setConfig({ ...ed.config, courses: ed.config.courses.map((c, i) => (i === 0 ? { ...c, figureFrame: true } : c)) })
    })
    await wait(400)
    await ready()
    const pdfOn = await pdfEdge(page)
    check('PDF にも枠が出る（写真の左の縁が暗い線）', pdfOn !== null && pdfOn < 140, String(pdfOn))

    // 図を選ぶと、左の道具の「トリミング」の下に「枠を外す」
    await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
    await wait(500)
    const tools = await page.evaluate(() => {
      const names = [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => b.textContent.trim())
      return { names, frame: document.querySelector('.palette .tb-frame')?.textContent.trim() ?? null }
    })
    check('図を選ぶと、左の道具の「トリミング」「小さく」の下に「枠を外す」（「小さく」：mockups/v141）', tools.frame === '枠を外す' && tools.names.indexOf('枠を外す') === tools.names.indexOf('トリミング') + 2 && tools.names.indexOf('小さく') === tools.names.indexOf('トリミング') + 1, JSON.stringify(tools.names))
    await page.screenshot({ path: `${OUT}/2-pc-tool.png` })
    await page.evaluate(() => document.querySelector('.palette .tb-frame').click())
    await wait(400)
    await ready()
    const off = await figureState(page)
    const label = await page.evaluate(() => document.querySelector('.palette .tb-frame')?.textContent.trim() ?? null)
    check('「枠を外す」を押すと、その図だけ枠が外れ（原稿に印）、道具は「枠をつける」になる（図は選んだまま）', off.noFrame === true && off.noFrameMark && off.outline === 'none' && label === '枠をつける', JSON.stringify({ off, label }))
    const others = await page.evaluate(() => [...document.querySelectorAll('.page-viewport section.body.frames figure:not([data-no-frame]) > img')].length)
    check('ほかの図の枠は、そのまま', others > 0, String(others))
    const pdfOff = await pdfEdge(page)
    check('外した図は、PDF でも枠がない（写真の左の縁が白いまま）', pdfOff !== null && pdfOff > 200, String(pdfOff))
    await page.screenshot({ path: `${OUT}/3-pc-off.png` })
    await page.evaluate(() => document.querySelector('.palette .tb-frame').click())
    await wait(400)
    await ready()
    const back = await figureState(page)
    check('「枠をつける」で戻る（印も消える）', back.noFrame === null && !back.noFrameMark && back.outline !== 'none', JSON.stringify(back))
    await context.close()
  }

  // ---- 学生（パソコン）：枠をつけないコース（今までどおり） ----
  {
    const { context, page } = await openStudent(browser, { frame: false })
    const st = await figureState(page)
    await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
    await wait(500)
    const tool = await page.evaluate(() => !!document.querySelector('.palette .tb-frame'))
    check('枠をつけないコース：枠も「枠を外す」の道具も出ない', !st.frames && st.outline === 'none' && !tool, JSON.stringify({ st, tool }))
    await context.close()
  }

  // ---- 低いノートパソコンの画面（1280×720）：図の道具が、台に入りきる ----
  {
    const { context, page } = await openStudent(browser, { frame: true, size: { width: 1280, height: 720 } })
    await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
    await wait(700)
    const fit = await page.evaluate(() => {
      const nav = document.querySelector('.palette')
      const stage = nav.offsetParent.getBoundingClientRect()
      const buttons = [...nav.querySelectorAll('.tb')].filter((b) => b.offsetParent !== null)
      const hidden = buttons.filter((b) => b.getBoundingClientRect().bottom > stage.bottom).map((b) => b.textContent.trim())
      return { count: buttons.length, hidden, frame: !!nav.querySelector('.tb-frame'), cls: nav.className }
    })
    check('1280×720 でも、図を選んだときの道具（「枠を外す」「元に戻す」「やり直す」も）が台の中に収まる', fit.frame && fit.hidden.length === 0, JSON.stringify(fit))
    await page.screenshot({ path: `${OUT}/4-pc-1280x720.png` })
    await context.close()
  }

  // ---- 学生（スマホ）：「写真」の中に「枠を外す」 ----
  {
    const { context, page, ready } = await openStudent(browser, { frame: true, phone: true })
    await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f1' }))
    await wait(700)
    await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
    await wait(400)
    const menu = await page.evaluate(() => [...document.querySelectorAll('.fig-photo-menu .tb')].map((b) => b.textContent.trim()))
    check('スマホ：図の道具の「写真」を押すと、「差し替え」「トリミング」「小さく」「枠を外す」', JSON.stringify(menu) === JSON.stringify(['差し替え', 'トリミング', '小さく', '枠を外す']), JSON.stringify(menu))
    await page.screenshot({ path: `${OUT}/5-phone-menu.png` })
    await page.evaluate(() => document.querySelector('.fig-photo-menu .tb-frame').click())
    await wait(400)
    await ready()
    const st = await figureState(page)
    await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
    await wait(300)
    const again = await page.evaluate(() => document.querySelector('.fig-photo-menu .tb-frame')?.textContent.trim() ?? null)
    check('スマホ：「枠を外す」でその図だけ外れ、次に開くと「枠をつける」', st.noFrame === true && st.outline === 'none' && again === '枠をつける', JSON.stringify({ noFrame: st.noFrame, outline: st.outline, again }))
    await context.close()
  }

  // ---- 管理ページ：管理者も先生も、スイッチで切り替えて保存できる ----
  for (const teacher of [false, true]) {
    const who = teacher ? '先生' : '管理者'
    const { context, page } = await openAdmin(browser, teacher)
    let row = await frameRow(page)
    check(
      `${who}：「コースで選べること」に「図の枠」のスイッチ「本文の図に枠をつける」（はじめは使わない）と説明`,
      row.group === 'コースで選べること' && row.label === '本文の図に枠をつける' && row.on === false && row.hint.includes('学生は、図ごとに枠を外せます'),
      JSON.stringify(row),
    )
    await page.evaluate((id) => document.querySelector(`#c-${id}-frame`).click(), FILM)
    await wait(200)
    row = await frameRow(page)
    check(`${who}：入れると「変更あり」、帯に「図の枠」`, row.on === true && row.changed && row.bar.includes('図の枠'), JSON.stringify(row))
    await page.screenshot({ path: `${OUT}/${teacher ? 7 : 6}-${teacher ? 'teacher' : 'admin'}-on.png` })
    await save(page)
    check(`${who}：保存すると、試験用サーバーに「つける」が残る`, (await savedFrame(page)) === true)
    await page.evaluate((id) => document.querySelector(`#c-${id}-frame`).click(), FILM)
    await wait(200)
    await save(page)
    check(`${who}：切って保存すると、項目ごと消える`, (await savedFrame(page)) === null)
    await context.close()
  }
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
if (failed) process.exit(1)
