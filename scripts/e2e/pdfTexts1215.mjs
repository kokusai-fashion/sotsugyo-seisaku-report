// 「すべてのページ」で PDF を作ったときの文を覚えておく（直したところに色を付ける PDF の比べる元。依頼者の選択 2026-12-15 mockups/v144 ②。
// 色付けより先に、覚えるところだけを公開する：依頼者 2026-12-15）。これだけを流すときは node scripts/e2e/run.mjs pdfTexts1215
// - この端末の入れ物（原稿とは別の名前 pdfTexts）に覚える。原稿（updatedAt・元に戻す）は変えない。学生の画面には何も出さない
// - ページを選んで作った確かめ用の PDF では覚えない。同じ日にもう一度作ったら、その日の分を新しくする
//   （確かめ用の PDF を作ったときは、先生のフォルダに原稿の写しだけを送る：依頼者の選択 2026-12-17）
// - ドライブにログインしているときは、「卒業制作報告書」フォルダの別のファイル（PDFを作ったときの文（ツール用）.json）にも置き、
//   ほかの端末で作った PDF の分と合わせる（ファイルは1つのまま）
// - 「この端末から原稿を消す」と一緒に消える
// - 色を付けるスイッチの入ったコースでは、先生のフォルダの原稿の写し（最後に「すべてのページ」で作った PDF のときの原稿）を、開いたときに
//   1回受け取って比べる元に足す（覚え始める前の PDF＝前回の提出と比べるため：依頼者 2026-12-15）。ツールを開いたときの写しは使わない
// 覚え方そのもの（どの文を覚えるか・日ごと・30日分まで・ほかの学生の分）は、単体テスト src/pdf/pdfTexts.test.ts で確かめる
import { readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'
import { fakeDrive, routeGoogle } from './fakeGoogle.mjs'
import { fillGuideName } from './nameStep.mjs'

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

/** この端末の入れ物に覚えた分（なければ null） */
const localTexts = (page) =>
  page.evaluate(async () => {
    const { loadValue } = await window.__import('model/storage.ts')
    return (await loadValue('pdfTexts')) ?? null
  })
/** いまの原稿から作る、覚えるはずの文 */
const textsNow = (page) =>
  page.evaluate(async () => {
    const { textsOf } = await window.__import('pdf/pdfTexts.ts')
    return textsOf(window.__editor.getSnapshot().report)
  })
/** 本文のはじめの段落の文を変える */
const editFirst = (page, text) =>
  page.evaluate((text) => {
    const r = window.__editor.getSnapshot().report
    const id = r.body.flatMap((c) => c.blocks).find((b) => b.type === 'paragraph').id
    window.__editor.update((r) => ({ ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, content: [{ type: 'text', text }] } : b)) })) }))
    return id
  }, text)

/** PDF の窓で作る（pages：'all' か「1, 3」などの指定）。できた窓まで待って閉じる */
async function makePdf(page, pages = 'all') {
  await ready(page)
  await page.click('.side .export')
  await page.waitForSelector('.modal .pdf-pages', { timeout: 60000 })
  if (pages !== 'all') {
    await page.evaluate(() => document.querySelector('.modal .pdf-pages input[value=some]').click())
    await page.waitForSelector('.modal .pdf-pages-input')
    await page.type('.modal .pdf-pages-input', pages)
  }
  await page.evaluate(() => document.querySelector('.modal .pdf-start').click())
  await page.waitForSelector('.modal .pdf-open, .modal .pdf-save', { timeout: 180000 })
  await sleep(1200)
  const shown = await page.evaluate(() => document.querySelector('.modal')?.textContent ?? '')
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '閉じる')?.click())
  await sleep(500)
  return shown
}

await withEdge(async (browser) => {
  // ---- この端末だけ（?nodrive） ----
  {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: context.id })
    await page.evaluateOnNewDocument(TIPS_DONE)
    await page.setViewport({ width: 1366, height: 900 })
    await stubConfig(page)
    await answerConfirms(page, () => true)
    await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 90000 })
    await ready(page)
    await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
    await page.evaluate(() => document.querySelector('.g-opts button').click())
    await page.waitForSelector('.guide.step-word .g-word-opt.no')
    await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
    await page.waitForSelector('.guide .g-later')
    await page.evaluate(() => document.querySelector('.guide .g-later').click())
    await ready(page)
    await page.evaluate(setupWriting)
    await sleep(800)
    await ready(page)

    check('はじめは、何も覚えていない', (await localTexts(page)) === null)
    const before = await page.evaluate(() => ({ updatedAt: window.__editor.getSnapshot().report.updatedAt, canUndo: window.__editor.getSnapshot().canUndo }))
    const shown = await makePdf(page)
    const first = await localTexts(page)
    const expected = await textsNow(page)
    const after = await page.evaluate(() => ({ report: window.__editor.getSnapshot().report, canUndo: window.__editor.getSnapshot().canUndo }))
    check(
      '「すべてのページ」で PDF を作ると、そのときの文を、この端末の入れ物に覚える（学籍番号つき・1回分）',
      first?.version === 1 && first.list.length === 1 && JSON.stringify(first.list[0].texts) === JSON.stringify(expected) && first.studentId === after.report.basicInfo.studentId.trim() && Object.keys(expected).length > 10,
      JSON.stringify({ count: first?.list.length, keys: Object.keys(expected).length, studentId: first?.studentId }),
    )
    check(
      '原稿は変えない（書き換えの時刻 updatedAt・元に戻すはそのまま、原稿に覚えた文は入れない）。学生の画面にも出さない',
      after.report.updatedAt === before.updatedAt && after.canUndo === before.canUndo && !('pdfTexts' in after.report) && !/覚え|比べ/.test(shown),
      JSON.stringify({ before, after: { updatedAt: after.report.updatedAt, canUndo: after.canUndo } }),
    )

    // ページを選んだ確かめ用の PDF では覚えない
    const id = await editFirst(page, '確かめ用の PDF の前に直した文。')
    await sleep(600)
    await makePdf(page, '1')
    const partial = await localTexts(page)
    check('ページを選んで作った確かめ用の PDF では覚えない（前の1回分のまま）', JSON.stringify(partial) === JSON.stringify(first), JSON.stringify(partial?.list.map((t) => t.at)))

    // 同じ日にもう一度「すべてのページ」：その日の分を新しくする
    await makePdf(page)
    const again = await localTexts(page)
    check(
      '同じ日にもう一度「すべてのページ」で作ると、その日の分を新しくする（1つのまま・直した文になる）',
      again?.list.length === 1 && again.list[0].texts[id] === '確かめ用の PDF の前に直した文。' && again.list[0].at > first.list[0].at,
      JSON.stringify(again?.list.map((t) => ({ at: t.at, text: t.texts[id] }))),
    )

    // 「この端末から原稿を消す」（model/storage.ts の clearAll）と一緒に消える
    const cleared = await page.evaluate(async () => {
      const { clearAll, loadValue } = await window.__import('model/storage.ts')
      await clearAll()
      return (await loadValue('pdfTexts')) ?? null
    })
    check('「この端末から原稿を消す」と一緒に消える', cleared === null)
    await context.close()
  }

  // ---- ドライブにログインして使う ----
  {
    const drive = fakeDrive()
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    page.on('dialog', (d) => d.accept())
    await answerConfirms(page, () => true)
    await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: context.id })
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

    // ほかの端末（スマホ）で3日前に作った PDF の分が、ドライブにあることにする
    const folder = [...drive.files.values()].find((f) => f.name === '卒業制作報告書' && f.mimeType === 'application/vnd.google-apps.folder')
    const studentId = await page.evaluate(() => window.__editor.getSnapshot().report.basicInfo.studentId.trim())
    const threeDaysAgo = new Date(Date.now() - 3 * 86400_000).toISOString()
    const fromPhone = { version: 1, studentId, list: [{ at: threeDaysAgo, texts: { 'basic:name': 'スマホで作ったときの氏名' } }] }
    drive.files.set('phone-texts', { id: 'phone-texts', name: 'PDFを作ったときの文（ツール用）.json', mimeType: 'application/json', parents: [folder.id], appProperties: { kind: 'pdfTexts' }, trashed: false, modifiedTime: threeDaysAgo, content: Buffer.from(JSON.stringify(fromPhone), 'utf8') })

    await makePdf(page)
    const textFiles = () => [...drive.files.values()].filter((f) => f.appProperties?.kind === 'pdfTexts' && !f.trashed)
    const merged = await until(() => {
      const [f] = textFiles()
      try {
        return JSON.parse(f.content.toString('utf8')).list.length === 2
      } catch {
        return false
      }
    }, 30000)
    const [file] = textFiles()
    const onDrive = JSON.parse(file.content.toString('utf8'))
    const expected = await textsNow(page)
    check(
      'ドライブの「卒業制作報告書」フォルダの別のファイル（PDFを作ったときの文（ツール用）.json）に置き、ほかの端末で作った PDF の分と合わせる（新しい順）',
      merged && textFiles().length === 1 && file.id === 'phone-texts' && file.name === 'PDFを作ったときの文（ツール用）.json' && file.parents[0] === folder.id && onDrive.list[1].at === threeDaysAgo && JSON.stringify(onDrive.list[0].texts) === JSON.stringify(expected),
      JSON.stringify({ files: textFiles().map((f) => f.name), list: onDrive.list.map((t) => t.at) }),
    )
    const local = await localTexts(page)
    check('この端末の入れ物も、合わせたもの（2回分）にする', local?.list.length === 2 && local.list[1].at === threeDaysAgo, JSON.stringify(local?.list.map((t) => t.at)))
    check('原稿.json には入れない', !('pdfTexts' in (drive.report()?.report ?? {})) && !JSON.stringify(drive.report() ?? {}).includes('スマホで作ったときの氏名'))

    // もう一度作っても、ファイルは1つのまま（同じファイルを新しくする）
    await editFirst(page, 'ドライブで続けて直した文。')
    await sleep(600)
    await makePdf(page)
    await sleep(1500)
    const files = textFiles()
    const latest = JSON.parse(files[0].content.toString('utf8'))
    check('続けて作っても、ドライブのファイルは1つのまま（その日の分を新しくする）', files.length === 1 && latest.list.length === 2 && Object.values(latest.list[0].texts).includes('ドライブで続けて直した文。'), JSON.stringify({ files: files.length, list: latest.list.map((t) => t.at) }))

    // ページを選んで作った確かめ用の PDF：PDF の控えは送らず、原稿の写しだけを先生のフォルダへ（kind: check。依頼者の選択 2026-12-17：
    // 抄録のページだけを PDF にして出した学生の抄録が、点検表の「原稿」で見えなかった）
    await editFirst(page, '抄録を書いたあとの文。')
    await sleep(600)
    const pdfsBefore = drive.pdfCopies.length
    await makePdf(page, '1')
    const sentCheck = await until(() => drive.apiPosts.some((p) => p.action === 'draftCopy' && p.kind === 'check'), 30000)
    await sleep(1500)
    const checkPost = drive.apiPosts.find((p) => p.action === 'draftCopy' && p.kind === 'check') ?? {}
    let checkCopy = null
    try {
      checkCopy = JSON.parse(checkPost.draft)
    } catch {}
    check(
      'ページを選んで作った確かめ用の PDF：PDF の控えは送らず、いまの原稿の写しだけを送る（kind: check）',
      sentCheck && drive.pdfCopies.length === pdfsBefore && checkCopy?.kind === 'check' && JSON.stringify(checkCopy.report).includes('抄録を書いたあとの文。') && checkPost.studentId === studentId && !!checkPost.token,
      JSON.stringify({ sent: sentCheck, pdfs: drive.pdfCopies.length - pdfsBefore, kind: checkCopy?.kind }),
    )
    await context.close()
  }

  // ---- 色を付けるスイッチの入ったコース：先生のフォルダの原稿の写しを、比べる元に足す ----
  {
    const drive = fakeDrive()
    const marksConfig = { ...config, courses: config.courses.map((c) => ({ ...c, changeMarks: true })) }
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('pageerror:', e.message))
    page.on('dialog', (d) => d.accept())
    await answerConfirms(page, () => true)
    await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: context.id })
    await page.evaluateOnNewDocument(TIPS_DONE)
    await page.setViewport({ width: 1366, height: 900 })
    await routeGoogle(page, drive, marksConfig)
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
    check('PDF をまだ作っていない（名簿に写しがない）うちは、写しを聞かない', myDrafts().length === 0)

    // 10日前に「すべてのページ」で作った PDF の写しが、先生のフォルダにあることにする（そのときは、はじめの段落が違う文）
    const tenDaysAgo = new Date(Date.now() - 10 * 86400_000).toISOString()
    const { copy, id, studentId } = await page.evaluate((at) => {
      const r = window.__editor.getSnapshot().report
      const id = r.body.flatMap((c) => c.blocks).find((b) => b.type === 'paragraph').id
      const old = { ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, content: [{ type: 'text', text: '前回の提出のときの文。' }] } : b)) })) }
      return { copy: JSON.stringify({ v: 1, kind: 'pdf', at, report: old, images: [] }), id, studentId: r.basicInfo.studentId.trim() }
    }, tenDaysAgo)
    drive.myDraft = copy
    drive.lastPdf = { at: tenDaysAgo, errorsKnown: true, draft: true }
    await reopen()
    const got = await until(async () => (await localTexts(page))?.list.some((t) => t.at === tenDaysAgo), 30000)
    const local = await localTexts(page)
    const seeded = local?.list.find((t) => t.at === tenDaysAgo)
    const ask = myDrafts()[0] ?? {}
    check(
      '開いたときに、自分の原稿の写しを1回聞いて、そのときの文を比べる元に足す（PDF を作った日時のまま）',
      got && myDrafts().length === 1 && ask.studentId === studentId && !!ask.token && seeded?.texts[id] === '前回の提出のときの文。' && local.studentId === studentId,
      JSON.stringify({ asked: myDrafts().length, list: local?.list.map((t) => t.at), text: seeded?.texts[id] }),
    )
    await until(() => {
      const f = [...drive.files.values()].find((f) => f.appProperties?.kind === 'pdfTexts' && !f.trashed)
      return !!f && f.content.toString('utf8').includes('前回の提出のときの文。')
    }, 30000)
    check('ドライブの「PDFを作ったときの文」のファイルにも足す（ほかの端末でも比べられる）', [...drive.files.values()].some((f) => f.appProperties?.kind === 'pdfTexts' && !f.trashed && f.content.toString('utf8').includes('前回の提出のときの文。')))

    // 開き直しても、同じ PDF のことは聞き直さない
    await reopen()
    await sleep(3000)
    check('開き直しても、同じ PDF の写しは聞き直さない', myDrafts().length === 1, String(myDrafts().length))

    // PDF の窓：比べる元に出て、直したところが見つかる
    await page.click('.side .export')
    await page.waitForSelector('.modal .pdf-pages', { timeout: 60000 })
    // 前に作った PDF を探し終えるまで、色を付けるのは選べない
    await page.waitForFunction(() => { const box = document.querySelector('.modal .pdf-marks input[type=checkbox]'); return !!box && !box.disabled }, { timeout: 30000 }).catch(() => {})
    await page.evaluate(() => document.querySelector('.modal .pdf-marks input[type=checkbox]')?.click())
    await until(() => page.evaluate(() => /直したところが/.test(document.querySelector('.modal')?.textContent ?? '')), 30000)
    const dialog = await page.evaluate(() => ({ options: [...document.querySelectorAll('.modal select option')].map((o) => o.textContent), text: document.querySelector('.modal')?.textContent ?? '' }))
    const label = `${new Date(tenDaysAgo).getMonth() + 1}月${new Date(tenDaysAgo).getDate()}日`
    check('PDF の窓の比べる元に、写しの日時が出て、そのときから直したところが見つかる', dialog.options.some((o) => o.includes(label)) && /直したところが/.test(dialog.text), JSON.stringify({ options: dialog.options, label }))
    await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '閉じる')?.click())
    await sleep(500)

    // ツールを開いたときの写し（PDF のときの原稿ではない）は使わない
    const fiveDaysAgo = new Date(Date.now() - 5 * 86400_000).toISOString()
    drive.myDraft = JSON.stringify({ ...JSON.parse(copy), kind: 'open', at: fiveDaysAgo })
    drive.lastPdf = { at: fiveDaysAgo, errorsKnown: true, draft: true }
    await reopen()
    await until(() => myDrafts().length === 2, 30000)
    await sleep(2000)
    const after = await localTexts(page)
    check('ツールを開いたときの写し（kind: open）は、比べる元に足さない', myDrafts().length === 2 && !after?.list.some((t) => t.at === fiveDaysAgo) && after?.list.length === local.list.length, JSON.stringify(after?.list.map((t) => t.at)))
    await context.close()
  }
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
