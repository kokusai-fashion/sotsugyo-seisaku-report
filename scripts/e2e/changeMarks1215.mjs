// 直したところに色を付ける PDF（プロデューサー・ジャーナリストコースの先生の依頼から。依頼者の選択 2026-12-15 mockups/v144 ②・色は イ 赤字＋下線）。
// これだけを流すときは node scripts/e2e/run.mjs changeMarks1215。SHOTS=フォルダ で、窓と PDF のページの写真も撮る（見た目の確かめ用）
// - コースのスイッチ（直したところの色）が入っているコースだけ、PDF の窓に「直したところに色を付ける」。入っていないコースには出ない
// - 前に「すべてのページ」で作った PDF がないうちは選べない（説明が出る）。作ると、その PDF と比べられる
// - 選ぶと、比べる元（前に作った PDF の日時）と「→ 本文 1ページに、直したところが 6か所」、ページの選び方に「直したページだけ」
// - できる PDF は確かめ用（「確かめ用　12月15日からの直し」の印・ファイル名「_直したところ_12月15日から」）。先生のフォルダ・自分のドライブには
//   置かず、作ったときの文も覚えない。直したところの字は赤（PDF の画像で赤い点を数える）。画面の紙面・原稿には何も残らない
// - 直したところがなければ「直したところはありません」で、作れない
// - 管理ページ：コースの「直したところの色」のスイッチ。管理者も先生も切り替えて保存できる
// - 先生の「学生の画面を試す」（お試し）でも、学生と同じように試せる（依頼者 2026-12-16）。「見本に戻す」で、お試しで作った PDF の文も消える
// 違いの見つけ方（どこを色にするか）は、単体テスト src/pdf/changeMarks.test.ts で確かめる
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const FILM = 'film-stage-costume'
const DOWNLOADS = resolve('poc-output/changeMarks1215-downloads')
const SHOTS = process.env.SHOTS ? resolve(process.env.SHOTS) : ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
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
const shot = async (page, name) => {
  if (!SHOTS) return
  const box = await page.evaluate(() => {
    const b = document.querySelector('.modal').getBoundingClientRect()
    return { x: Math.max(0, b.left - 4), y: Math.max(0, b.top - 4), width: b.width + 8, height: Math.min(b.height + 8, window.innerHeight) }
  })
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip: box })
}

/** 学生のツールを開き、見本の原稿にする。allow：1つ目のコースで直したところの色を使う。phone：スマホ（Android） */
async function openStudent(browser, { allow, phone = false }) {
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
  await stubConfig(page, allow ? { courses: fixture.courses.map((c, i) => (i === 0 ? { ...c, changeMarks: true } : c)) } : {})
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
  return { context, page, ready, phone }
}

/** PDF の窓を開く */
async function openExport(s) {
  await s.ready()
  await s.page.click(s.phone ? '.nav-pdf' : '.side .export')
  await s.page.waitForSelector('.modal .pdf-pages', { timeout: 60000 })
  // 前に作った PDF を探し終えるまで
  await s.page.waitForFunction(() => !document.querySelector('.modal .pdf-marks') || !document.querySelector('.modal .pdf-marks')?.textContent.includes('探しています'), { timeout: 30000 })
  await wait(300)
}
const closeModal = async (page) => {
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => ['閉じる', 'やめる', '直しに戻る'].includes(b.textContent.trim()))?.click())
  await wait(500)
}

/** 書き出す前の窓のようす */
const startState = (page) =>
  page.evaluate(() => {
    const m = document.querySelector('.modal')
    const marks = m.querySelector('.pdf-marks')
    return {
      marks: !!marks,
      box: marks?.textContent ?? '',
      checkbox: marks ? { on: marks.querySelector('input[type=checkbox]').checked, disabled: marks.querySelector('input[type=checkbox]').disabled } : null,
      sources: [...(marks?.querySelectorAll('select option') ?? [])].map((o) => o.textContent),
      got: marks?.querySelector('.pdf-pages-got')?.textContent ?? '',
      ng: marks?.querySelector('.pdf-pages-got')?.classList.contains('ng') ?? false,
      options: [...m.querySelectorAll('.pdf-page-opt')].map((o) => o.querySelector('b')?.textContent ?? ''),
      checked: m.querySelector('.pdf-pages input[type=radio]:checked')?.value ?? '',
      file: m.querySelector('.pdf-file .fn')?.textContent ?? '',
      note: m.querySelector('.pdf-file small')?.textContent ?? '',
      startDisabled: m.querySelector('.pdf-start')?.disabled ?? null,
    }
  })
const setColor = (page, on) =>
  page.evaluate((on) => {
    const box = document.querySelector('.modal .pdf-marks input[type=checkbox]')
    if (box.checked !== on) box.click()
  }, on)
const pick = (page, value) => page.evaluate((v) => document.querySelector(`.modal .pdf-pages input[value=${v}]`).click(), value)

/** PDF の中の JPEG（ページの画像）を取り出す */
function pdfImages(file) {
  const buf = readFileSync(file)
  const images = []
  let at = 0
  for (;;) {
    const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), at)
    if (start < 0) break
    const end = buf.indexOf(Buffer.from('endstream'), start)
    let stop = end
    while (stop > start && !(buf[stop - 2] === 0xff && buf[stop - 1] === 0xd9)) stop--
    images.push(buf.subarray(start, stop))
    at = end + 9
  }
  return images
}
/** ページの画像の赤い点の数（右上の印の所＝上から 12% は数えない） */
const redPixels = (page, jpegs) =>
  page.evaluate(async (list) => {
    const out = []
    for (const b64 of list) {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      const top = Math.round(bitmap.height * 0.12)
      const data = ctx.getImageData(0, top, bitmap.width, bitmap.height - top).data
      let red = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90) red++
      out.push(red)
    }
    return out
  }, jpegs.map((j) => j.toString('base64')))

/** PDF を作る（「保存する」を押してから、できた窓まで）。印の字、できた窓のようす、保存したファイルのページの赤い点 */
async function buildAndRead(s, shotName) {
  const { page } = s
  rmSync(DOWNLOADS, { recursive: true, force: true })
  mkdirSync(DOWNLOADS, { recursive: true })
  await page.evaluate(() => {
    window.__marked = []
    window.__markObserver = new MutationObserver((list) => {
      for (const r of list) for (const n of r.addedNodes) if (n.classList?.contains('check-mark')) window.__marked.push(n.textContent)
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
      marked: [...new Set(window.__marked)],
      leftover: document.querySelectorAll('.check-mark, .change-mark, .change-mark-overlay').length,
      file: m.querySelector('.pdf-file .fn')?.textContent ?? '',
      thumbs: [...m.querySelectorAll('.pdf-thumbs figure')].map((f) => f.textContent.trim()),
      note: m.querySelector('.pdf-partial-note')?.textContent ?? '',
      drive: !!m.querySelector('.pdf-drive'),
    }
  })
  if (shotName) await shot(page, shotName)
  let red = []
  for (let i = 0; i < 40 && !readdirSync(DOWNLOADS).some((f) => f.endsWith('.pdf')); i++) await wait(250)
  const files = readdirSync(DOWNLOADS).filter((f) => f.endsWith('.pdf'))
  if (files[0]) {
    const jpegs = pdfImages(`${DOWNLOADS}/${files[0]}`)
    red = await redPixels(page, jpegs)
    if (SHOTS && shotName) jpegs.forEach((j, i) => writeFileSync(`${SHOTS}/${shotName}-page${i + 1}.jpg`, j))
  }
  return { ...done, files, red }
}

const localTexts = (page) =>
  page.evaluate(async () => {
    const { loadValue } = await window.__import('model/storage.ts')
    return (await loadValue('pdfTexts')) ?? null
  })
/** 見本の原稿を直す：中見出しの名前を変え、段落に書き足し、段落から一語消し、段落を1つ足し、図の名前と表のマスに書き足す（直したところ 6か所） */
const editReport = (page) =>
  page.evaluate(() => {
    window.__editor.update((r) => ({
      ...r,
      body: r.body.map((c) => ({
        ...c,
        blocks: c.blocks.flatMap((b) => {
          if (b.id === 's2') return [{ ...b, title: 'デザインの説明' }]
          if (b.id === 'p2') return [{ ...b, content: b.content.map((n) => (n.type === 'text' ? { ...n, text: n.text.replace('目標とした。', 'いちばんの目標とした。') } : n)) }]
          if (b.id === 'p3') return [{ ...b, content: b.content.map((n) => (n.type === 'text' ? { ...n, text: n.text.replace('勇気、', '') } : n)) }]
          if (b.id === 'p4') return [b, { type: 'paragraph', id: 'p-new', content: [{ type: 'text', text: '帯の結び目は、早替えのことも考えて小さくした。' }] }]
          if (b.id === 'r1') return [{ ...b, figures: b.figures.map((f) => ({ ...f, caption: `${f.caption}（正面）` })) }]
          if (b.type === 'table') return [{ ...b, rows: b.rows.map((row, i) => (i === 1 ? { ...row, cells: row.cells.map((c, j) => (j === 1 ? { ...c, text: `${c.text}の身頃` } : c)) } : row)) }]
          return [b]
        }),
      })),
    }))
  })
/** 「すべてのページ」の PDF を作って閉じる */
async function makeFull(s) {
  await openExport(s)
  await s.page.evaluate(() => document.querySelector('.modal .pdf-start').click())
  await s.page.waitForSelector('.modal .pdf-open, .modal .pdf-save', { timeout: 180000 })
  await wait(1200)
  await closeModal(s.page)
}

const savedMarks = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem('sotsugyo-admin-mock')).years[0].config.courses.find((c) => c.id === id).changeMarks ?? null, FILM)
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
  await page.waitForSelector(`.course.open[data-course-id="${FILM}"] #c-${FILM}-marks`)
  await wait(200)
  return { context, page }
}
const marksRow = (page) =>
  page.evaluate((id) => {
    const input = document.querySelector(`#c-${id}-marks`)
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

/** 先生の「学生の画面を試す」で、直したところに色を付ける（スイッチを入れて保存したあと。見本の原稿は FILM のコース） */
async function tryInTrial(browser, admin) {
  await admin.evaluate(() => [...document.querySelectorAll('.side-nav button')].find((b) => b.textContent.includes('学生の画面を試す')).click())
  await admin.waitForSelector('.trial-sec .trial-open .btn')
  await admin.waitForFunction(() => !document.querySelector('.trial-open .btn').disabled)
  const opened = browser.waitForTarget((t) => t.url().includes('trial=1'), { timeout: 20000 })
  await admin.click('.trial-open .btn')
  const page = await (await opened).page()
  page.on('pageerror', (e) => console.log('pageerror(trial):', e.message))
  await answerConfirms(page, () => true)
  await page.setViewport({ width: 1366, height: 900 })
  const ready = () => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
  await ready()
  // 指差し確認・こつの案内は見たことにする（お試しの入れ物の名前は、後ろに -trial）。見本は置いてあるので、読み込み直しても開く
  await page.evaluate(() => {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) for (const end of ['', '-trial']) localStorage.setItem(`sotsugyo-seisaku-report-${k}${end}`, 'done')
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await ready()
  const s = { page, ready, phone: false }
  const texts = () => page.evaluate(async () => (await (await window.__import('model/storage.ts')).loadValue('pdfTexts')) ?? null)
  // はじめ：欄は出るが、前の PDF がないので選べない
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/trial-open.png` })
  await openExport(s)
  const first = await startState(page)
  await closeModal(page)
  check('お試し：「直したところに色を付ける」の欄が出る（前に作った PDF がないうちは選べない）', first.marks && first.checkbox?.disabled === true, JSON.stringify(first))
  // 「すべてのページ」で作る → 見本の原稿を直す → 色を付けられる
  await makeFull(s)
  const remembered = await texts()
  await page.evaluate(() => {
    const id = window.__editor.getSnapshot().report.body.flatMap((c) => c.blocks).find((b) => b.type === 'paragraph').id
    window.__editor.update((r) => ({ ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, content: [{ type: 'text', text: 'お試しで直した文。' }] } : b)) })) }))
  })
  await wait(800)
  await openExport(s)
  await page.evaluate(() => document.querySelector('.modal .pdf-marks input[type=checkbox]').click())
  await page.waitForFunction(() => /直したところが/.test(document.querySelector('.modal .pdf-marks')?.textContent ?? ''), { timeout: 30000 }).catch(() => {})
  const on = await startState(page)
  await closeModal(page)
  check(
    'お試し：「すべてのページ」で作ってから見本の原稿を直すと、学生と同じように色を付けられる（お試しの入れ物に覚える）',
    remembered?.list?.length === 1 && on.checkbox?.on === true && on.sources.length === 1 && /直したところが/.test(on.got),
    JSON.stringify({ remembered: remembered?.list?.length, on }),
  )
  // 「見本に戻す」で、お試しで作った PDF の文も消える
  await page.evaluate(() => document.querySelector('.trial-band .trial-reset').click())
  await wait(1500)
  await ready()
  check('お試し：「見本に戻す」と、お試しで作った PDF の文も消える', (await texts()) === null, JSON.stringify(await texts()))
  await page.close()
  // 管理ページを「コースごとの設定」に戻す（このあとスイッチを切る）
  await admin.bringToFront()
  await admin.evaluate(() => [...document.querySelectorAll('.side-nav button')].find((b) => b.textContent.includes('コースごとの設定')).click())
  await wait(400)
  await admin.evaluate((id) => {
    const c = document.querySelector(`.course[data-course-id="${id}"]`)
    if (!c.classList.contains('open')) c.querySelector('.open-btn').click()
  }, FILM)
  await admin.waitForSelector(`.course.open[data-course-id="${FILM}"] #c-${FILM}-marks`)
  await wait(200)
}

await withEdge(async (browser) => {
  // ---- 学生（パソコン）：直したところの色を使うコース ----
  {
    const s = await openStudent(browser, { allow: true })
    const { page } = s
    const today = await page.evaluate(() => `${new Date().getMonth() + 1}月${new Date().getDate()}日`)
    await openExport(s)
    const none = await startState(page)
    check(
      '前に「すべてのページ」で作った PDF がないうちは、「直したところに色を付ける」は選べず、作れば比べられると出る',
      none.marks && none.checkbox?.disabled === true && none.checkbox.on === false && none.box.includes('「すべてのページ」で PDF を作ると') && none.options.length === 3,
      JSON.stringify(none),
    )
    await closeModal(page)
    await makeFull(s)
    const remembered = await localTexts(page)
    check('「すべてのページ」で作ると、そのときの文をページの数と一緒に覚える', remembered?.list.length === 1 && remembered.list[0].pages > 5, JSON.stringify(remembered?.list.map((t) => ({ at: t.at, pages: t.pages }))))

    await editReport(page)
    await wait(600)
    await s.ready()
    await openExport(s)
    const off = await startState(page)
    check('窓を開いたときは、色を付けない（はじめは外れている・選べる）', off.checkbox?.on === false && off.checkbox.disabled === false && off.box.includes('原稿には付きません') && off.options.length === 3 && off.sources.length === 0, JSON.stringify(off))
    await setColor(page, true)
    await wait(300)
    const on = await startState(page)
    check(
      '選ぶと、比べる元（前に作った PDF の日時とページの数）と「→ …に、直したところが 6か所」',
      on.checkbox?.on === true && on.sources.length === 1 && new RegExp(`^${today} \\d+:\\d\\d（${remembered.list[0].pages}ページ）$`).test(on.sources[0]) && /^→ 本文 .+に、直したところが 6か所$/.test(on.got) && !on.ng,
      JSON.stringify({ sources: on.sources, got: on.got }),
    )
    check(
      'ページの選び方に「直したページだけ（本文 …）」が出る。ファイル名は「_直したところ_今日から」、確かめ用',
      on.options.length === 4 && /^直したページだけ（本文 .+）$/.test(on.options[3]) && on.file === `文化花子_直したところ_${today}から.pdf` && on.note.startsWith('確かめ用です') && on.startDisabled === false,
      JSON.stringify({ options: on.options, file: on.file, note: on.note }),
    )
    await pick(page, 'changed')
    await wait(200)
    await shot(page, 'pc-color')
    const changedLabel = (await startState(page)).options[3]
    const made = await buildAndRead(s, 'pc-changed')
    const after = await localTexts(page)
    check(
      '「直したページだけ」：色の付くページだけの PDF。印は「確かめ用　今日からの直し」、できた窓に「…色を付けた確かめ用の PDF です」。ドライブの1行は出ない',
      made.thumbs.length >= 1 && made.thumbs.length <= 3 && made.thumbs.every((t) => /^本文 \d+$/.test(t)) && made.marked.length === 1 && made.marked[0] === `確かめ用　${today}からの直し` && made.note.startsWith(`${today}からの直したところに、色を付けた確かめ用の PDF です。`) && !made.drive,
      JSON.stringify({ thumbs: made.thumbs, marked: made.marked, note: made.note, label: changedLabel }),
    )
    check('保存したファイルの名前も「_直したところ_今日から」', made.files.length === 1 && made.files[0] === `文化花子_直したところ_${today}から.pdf`, JSON.stringify(made.files))
    check('PDF のどのページにも、直したところの赤い字がある（右上の印の所を除いて数える）', made.red.length === made.thumbs.length && made.red.every((n) => n > 300), JSON.stringify(made.red))
    check('画面の紙面には、色・印が何も残らない。作ったときの文も覚えない（前の1回分のまま）', made.leftover === 0 && JSON.stringify(after) === JSON.stringify(remembered), `${made.leftover} / ${after?.list.length}`)
    await closeModal(page)

    // すべてのページ＋色：直したページにだけ赤
    await openExport(s)
    const again = await startState(page)
    check('窓を開き直すと、色は外れている（毎回選ぶ）', again.checkbox?.on === false && again.options.length === 3, JSON.stringify(again.checkbox))
    await setColor(page, true)
    await wait(300)
    const all = await buildAndRead(s, SHOTS ? 'pc-all' : '')
    const reds = all.red.map((n, i) => ({ page: i + 1, n })).filter((x) => x.n > 300)
    check(
      '「すべてのページ」＋色：全部のページの PDF で、赤い字は直したページにだけ（ほかのページは、写真の赤みの点くらい）',
      all.thumbs.length === remembered.list[0].pages && reds.length === made.thumbs.length && all.red.filter((n) => n > 100 && n <= 300).length === 0,
      JSON.stringify({ pages: all.thumbs.length, red: all.red }),
    )
    await closeModal(page)

    // 色を外すと「直したページだけ」は消え、「すべてのページ」に戻る
    await openExport(s)
    await setColor(page, true)
    await wait(200)
    await pick(page, 'changed')
    await wait(200)
    await setColor(page, false)
    await wait(200)
    const back = await startState(page)
    check('色を外すと「直したページだけ」は消え、「すべてのページ」に戻る（ファイル名も元どおり）', back.options.length === 3 && back.checked === 'all' && back.file === '文化花子.pdf', JSON.stringify({ options: back.options, checked: back.checked, file: back.file }))
    await closeModal(page)

    // 直したあと、もう一度「すべてのページ」で作ると、その日の分が新しくなり、比べても直したところはない
    await makeFull(s)
    await openExport(s)
    await setColor(page, true)
    await wait(300)
    const same = await startState(page)
    check('直したところがないときは「…のあと、直したところはありません」で、作れない', same.sources.length === 1 && same.ng && /のあと、直したところはありません$/.test(same.got) && same.startDisabled === true && same.options.length === 3, JSON.stringify({ got: same.got, start: same.startDisabled }))
    await closeModal(page)
    await s.context.close()
  }

  // ---- 学生：直したところの色を使わないコース（今までどおり） ----
  {
    const s = await openStudent(browser, { allow: false })
    await openExport(s)
    const st = await startState(s.page)
    check('使わないコースの窓には、「直したところに色を付ける」が出ない', !st.marks && st.options.length === 3, JSON.stringify(st))
    await s.context.close()
  }

  // ---- 学生（スマホ） ----
  {
    const s = await openStudent(browser, { allow: true, phone: true })
    await makeFull(s)
    await editReport(s.page)
    await wait(600)
    await s.ready()
    await openExport(s)
    await setColor(s.page, true)
    await wait(300)
    await pick(s.page, 'changed')
    await wait(200)
    const st = await startState(s.page)
    if (SHOTS) {
      await s.page.evaluate(() => document.querySelector('.modal .pdf-marks').scrollIntoView({ block: 'center' }))
      await wait(200)
      await s.page.screenshot({ path: `${SHOTS}/phone.png` })
    }
    check('スマホ：同じように選べる（直したところが 6か所・直したページだけ）', /直したところが 6か所$/.test(st.got) && st.checked === 'changed', JSON.stringify({ got: st.got, checked: st.checked }))
    const made = await buildAndRead(s, SHOTS ? 'phone-changed' : '')
    check('スマホ：直したページだけの PDF ができ、赤い字がある', made.thumbs.length >= 1 && made.red.every((n) => n > 300) && made.leftover === 0, JSON.stringify({ thumbs: made.thumbs, red: made.red }))
    await s.context.close()
  }

  // ---- 管理ページ：管理者も先生も、スイッチで切り替えて保存できる ----
  for (const teacher of [false, true]) {
    const who = teacher ? '先生' : '管理者'
    const { context, page } = await openAdmin(browser, teacher)
    let row = await marksRow(page)
    check(
      `${who}：「コースで選べること」の「大見出しを詰める」の下に「直したところの色」のスイッチ（はじめは使わない）と説明`,
      row.group === 'コースで選べること' && row.label === '学生が、直したところに色を付けた PDF を作れる' && row.on === false && row.hint.includes('赤い字と下線') && row.labels.indexOf('直したところの色') === row.labels.indexOf('大見出しを詰める') + 1,
      JSON.stringify(row),
    )
    await page.evaluate((id) => document.querySelector(`#c-${id}-marks`).click(), FILM)
    await wait(200)
    row = await marksRow(page)
    check(`${who}：入れると「変更あり」、帯に「直したところの色」`, row.on === true && row.changed && row.bar.includes('直したところの色'), JSON.stringify(row))
    if (SHOTS) {
      const box = await page.evaluate((id) => {
        const list = document.querySelector(`#c-${id}-marks`).closest('.set-list')
        list.scrollIntoView({ block: 'center' })
        const b = list.getBoundingClientRect()
        return { x: b.left - 8, y: Math.max(0, b.top - 40), width: b.width + 16, height: Math.min(b.height + 48, window.innerHeight - Math.max(0, b.top - 40)) }
      }, FILM)
      await wait(200)
      await page.screenshot({ path: `${SHOTS}/${teacher ? 'teacher' : 'admin'}-on.png`, clip: box })
    }
    await save(page)
    check(`${who}：保存すると、試験用サーバーに残る`, (await savedMarks(page)) === true)
    if (teacher) await tryInTrial(browser, page)
    await page.evaluate((id) => document.querySelector(`#c-${id}-marks`).click(), FILM)
    await wait(200)
    await save(page)
    check(`${who}：切って保存すると、項目ごと消える`, (await savedMarks(page)) === null)
    await context.close()
  }
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
if (failed) process.exit(1)
