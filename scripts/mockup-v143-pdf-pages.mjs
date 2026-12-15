// デザイン案 v143：PDF を、選んだページだけで作る（依頼者 2026-12-15：「指定ページのみのＰＤＦ化は出来ますか？」。
// 使い道の選択：直した所を早く確かめたい）。PDF の窓は本物。選ぶ所・できたあとの言葉は、画面に仮に入れて撮る。
//   node scripts/mockup-v143-pdf-pages.mjs → mockups/v143/screens/*.png と mockups/v143/v143-pdf-pages.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9385'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v143'
const S = `${OUT}/screens`
const DL = resolve(`${OUT}/downloads`)
mkdirSync(S, { recursive: true })
mkdirSync(DL, { recursive: true })

const server = await serveBuilt(resolve('dist-e2e'), 4179)
const APP = 'http://localhost:4179'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TIPS_DONE = () => {
  try {
    for (const k of ['tour', 'zoom-tip', 'pinch-tip', 'tablet-tip', 'land-tip', 'tap-hint']) localStorage.setItem(`sotsugyo-seisaku-report-${k}`, 'done')
    localStorage.setItem('sotsugyo-seisaku-report-writing-zoom', '0')
  } catch {}
}
const crop = (name, box) => {
  execFileSync('magick', [`${S}/${name}-full.png`, '-crop', `${Math.round(box.width)}x${Math.round(box.height)}+${Math.round(box.x)}+${Math.round(box.y)}`, '+repage', `${S}/${name}.png`])
  rmSync(`${S}/${name}-full.png`)
}

// 選ぶ所の見た目（ツールの色・線をそのまま使う）
const BASE_CSS = `
  :focus, :focus-visible { outline: none !important; }
  .v143-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 10px; }
  .v143-pick { border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px 10px; margin: 4px 0 12px; background: #fff; }
  .v143-pick > .h { display: block; font-size: 12px; font-weight: 700; color: var(--muted); letter-spacing: 0.06em; margin: 2px 0 4px; }
  .v143-opt { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; align-items: start; padding: 7px 4px; border-radius: 8px; }
  .v143-opt + .v143-opt { border-top: 1px dashed var(--line); }
  .v143-opt i { width: 16px; height: 16px; margin-top: 2px; border-radius: 50%; border: 1.5px solid #9a958c; background: #fff; display: block; }
  .v143-opt.on i { border: 5px solid var(--accent); }
  .v143-opt b { display: block; font-size: 13.5px; }
  .v143-opt small { display: block; font-size: 12px; color: var(--muted); line-height: 1.6; margin-top: 1px; }
  .v143-sel { display: inline-flex; align-items: center; gap: 4px; margin: 6px 0 2px; flex-wrap: wrap; font-size: 13px; }
  .v143-sel span.box { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px 4px 10px; background: #fff; font-size: 13px; }
  .v143-sel span.box::after { content: '▾'; font-size: 10px; color: var(--muted); }
  .v143-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 2px; }
  .v143-chips span { border: 1px solid var(--line); border-radius: 999px; padding: 3px 10px; font-size: 12.5px; background: #fff; color: var(--ink); }
  .v143-input { margin: 6px 0 3px; border: 1.5px solid var(--accent); border-radius: 8px; padding: 6px 10px; font-size: 14px; background: #fff; max-width: 260px; }
  .v143-input::after { content: ''; display: inline-block; width: 1.5px; height: 1.05em; margin-left: 1px; vertical-align: -2px; background: var(--ink); }
  .v143-opt small .nw { display: inline-block; }
  .v143-got { margin-top: 4px; font-size: 13px; font-weight: 700; color: var(--accent); }
  .v143-chips span.on { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 700; }
`

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL, browserContextId: context.id })
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  await stubConfig(page)
  await answerConfirms(page, () => true)
  await page.goto(`${APP}/?nodrive`, { waitUntil: 'networkidle0', timeout: 120000 })
  const ready = () => page.waitForFunction(() => { const s = window.__editor?.getSnapshot(); return s?.layout && !s.rendering && !s.turning && !document.querySelector('.loading') }, { timeout: 120000 })
  await ready()
  await page.waitForSelector('.guide.step-course .g-opts button', { timeout: 60000 })
  await page.evaluate(() => document.querySelector('.g-opts button').click())
  await page.waitForSelector('.guide.step-word .g-word-opt.no')
  await page.evaluate(() => document.querySelector('.g-word-opt.no').click())
  await closeGuide(page)
  await ready()
  await page.evaluate(setupWriting)
  await sleep(800)
  await ready()
  await page.addStyleTag({ content: BASE_CSS })
  // 本文の2ページめ（なければ1ページめ）を開いておく
  const at = await page.evaluate(() => {
    const kinds = window.__editor.getSnapshot().layout.kinds
    const body = kinds.map((k, i) => (k === 'body' ? i : -1)).filter((i) => i >= 0)
    const i = body[1] ?? body[0]
    return { index: i, n: body.indexOf(i) + 1, names: kinds.map((k, j) => (k === 'body' ? `本文 ${body.indexOf(j) + 1}` : k)) }
  })
  await page.evaluate((i) => window.__editor.goToPage(i, 'none'), at.index)
  await ready()
  await sleep(500)
  await page.click(phone ? '.nav-pdf' : '.side .export')
  await page.waitForSelector('.modal .pdf-start', { timeout: 60000 })
  await sleep(500)
  return { context, page, ready, at }
}

/** 選ぶ所の中身（案ごと）。here：いま開いているページの名前 */
const PICK = {
  a: (here) => `
    <span class="h">PDF にするページ</span>
    <div class="v143-opt"><i></i><div><b>すべてのページ</b><small>提出するとき・先生に見せるとき</small></div></div>
    <div class="v143-opt on"><i></i><div><b>いま開いているページだけ（${here}）</b><small>直したところを確かめるとき。すぐにできます</small></div></div>`,
  b: (here) => `
    <span class="h">PDF にするページ</span>
    <div class="v143-opt"><i></i><div><b>すべてのページ</b><small>提出するとき・先生に見せるとき</small></div></div>
    <div class="v143-opt on"><i></i><div><b>ページを選ぶ</b>
      <div class="v143-sel"><span class="box">${here}</span>から<span class="box">${here.replace(/\d+/, (n) => String(Number(n) + 1))}</span>まで</div>
      <small>直したところを確かめるとき</small></div></div>`,
  c: (here, names) => `
    <span class="h">PDF にするページ（押して選ぶ）</span>
    <div class="v143-opt"><i></i><div><b>すべてのページ</b><small>提出するとき・先生に見せるとき</small></div></div>
    <div class="v143-opt on"><i></i><div><b>選んだページだけ</b>
      <div class="v143-chips">${names.map((n) => `<span class="${n === here.replace('ページ', '') ? 'on' : ''}">${n}</span>`).join('')}</div>
      <small>直したところを確かめるとき</small></div></div>`,
  // 案D：印刷の画面と同じ（すべて・いま開いているページ・ページを指定）。番号は紙面の下の番号（本文の1ページめが 1）
  d: (here, _names, input = '1, 3', got = '本文 1ページ・本文 3ページ（2ページ）') => `
    <span class="h">PDF にするページ</span>
    <div class="v143-opt"><i></i><div><b>すべてのページ</b><small>提出するとき・先生に見せるとき</small></div></div>
    <div class="v143-opt"><i></i><div><b>いま開いているページだけ（${here}）</b></div></div>
    <div class="v143-opt on"><i></i><div><b>ページを指定</b>
      <div class="v143-input">${input}</div>
      <small><span class="nw">紙面の下のページ番号で</span><span class="nw">入れます</span><span class="nw">（例：1, 3, 5-7）</span><br><span class="nw">表紙・抄録・目次・作品写真は、</span><span class="nw">その言葉で入れます</span></small>
      <div class="v143-got">→ ${got}</div></div></div>`,
}
const NAME_JA = { cover: '表紙', toc: '目次', abstract: '抄録', photos: '作品写真', references: '文献' }

/** PDF の窓（書き出す前）に、選ぶ所を入れて、ファイルの名前を「確かめ用」に変える */
async function putPick(page, html, here, tag = here.replace(' ', '')) {
  await page.evaluate(
    (html, tag) => {
      const file = document.querySelector('.modal .pdf-file')
      const box = document.createElement('div')
      box.className = 'v143-pick v143-new'
      box.innerHTML = html
      file.before(box)
      const fn = file.querySelector('.fn')
      fn.textContent = fn.textContent.replace(/\.pdf$/, `_${tag}.pdf`)
      file.querySelector('small').textContent = '確かめ用です（先生のフォルダ・自分のドライブには置きません）'
      document.activeElement?.blur?.()
    },
    html,
    tag,
  )
  await sleep(300)
}
const modalBox = (page) =>
  page.evaluate(() => {
    const b = document.querySelector('.modal').getBoundingClientRect()
    return { x: (b.left - 6) * 2, y: (b.top - 6) * 2, width: (b.width + 12) * 2, height: (b.height + 12) * 2 }
  })

const ONLY_D = process.argv.includes('--d')
if (ONLY_D) await shootD()
else try {
  await withEdge(async (browser) => {
    // ---- パソコン：書き出す前の窓（今・案A・案B・案C） ----
    for (const v of ['now', 'a', 'b', 'c']) {
      const { page, context, at } = await open(browser, false)
      const here = `本文 ${at.n}ページ`
      const names = at.names.map((n) => NAME_JA[n] ?? n)
      if (v !== 'now') await putPick(page, PICK[v](here, names), here)
      console.log(v, at)
      await page.screenshot({ path: `${S}/pc-${v}-full.png` })
      crop(`pc-${v}`, await modalBox(page))
      // 案A で作ったあと（1ページだけの PDF。本当に作ってから、名前・絵・言葉を1ページの形に変える）
      if (v === 'a') {
        await page.evaluate(() => document.querySelector('.modal .pdf-start').click())
        await page.waitForSelector('.modal .pdf-open', { timeout: 180000 })
        await page.waitForFunction(() => document.querySelector('.modal h2')?.textContent.includes('保存しました'), { timeout: 60000 })
        await sleep(800)
        await page.evaluate(
          (index, here) => {
            const figs = [...document.querySelectorAll('.modal .pdf-thumbs figure')]
            figs.forEach((f, i) => {
              if (i !== index) f.remove()
              else f.lastChild.textContent = here
            })
            const file = document.querySelector('.modal .pdf-file')
            const fn = file.querySelector('.fn')
            fn.textContent = fn.textContent.replace(/\.pdf$/, `_${here.replace(' ', '')}.pdf`)
            file.querySelector('small').textContent = '1ページ・0.4 MB　「ダウンロード」のフォルダ'
            const note = document.createElement('p')
            note.className = 'note v143-new'
            note.innerHTML = `<b>${here}だけの、確かめ用の PDF です。</b>提出するときは、「すべてのページ」で作ります（先生のフォルダには送っていません）。`
            document.querySelector('.modal .pdf-thumbs').after(note)
            document.activeElement?.blur?.()
          },
          at.index,
          here,
        )
        await sleep(400)
        await page.screenshot({ path: `${S}/pc-a-done-full.png` })
        crop('pc-a-done', await modalBox(page))
      }
      await context.close()
    }
    // ---- スマホ：案A・案B・案C ----
    for (const v of ['a', 'b', 'c']) {
      const { page, context, at } = await open(browser, true)
      const here = `本文 ${at.n}ページ`
      await putPick(page, PICK[v](here, at.names.map((n) => NAME_JA[n] ?? n)), here)
      await page.evaluate(() => document.querySelector('.modal .v143-pick').scrollIntoView({ block: 'center' }))
      await sleep(300)
      await page.screenshot({ path: `${S}/phone-${v}.png` })
      await context.close()
    }
  })
} finally {
  server.close()
  rmSync(DL, { recursive: true, force: true })
}

// 一覧の1枚にまとめる
if (!ONLY_D) await withEdge(async (browser) => {
  const img = (name) => `data:image/png;base64,${readFileSync(`${S}/${name}.png`).toString('base64')}`
  const page = await browser.newPage()
  await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 })
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>
    body{font-family:"Yu Gothic UI","Meiryo",sans-serif;margin:0;padding:28px 32px;background:#f4f3ef;color:#2b2b2b;width:1336px}
    h1{font-size:24px;margin:0 0 6px} p.lead{margin:0 0 18px;font-size:15px;color:#444;line-height:1.7}
    h2{font-size:18px;margin:26px 0 10px;border-left:5px solid #2f4a7a;padding-left:10px}
    .row{display:grid;gap:14px;align-items:start}
    .c4{grid-template-columns:repeat(4,1fr)} .c3{grid-template-columns:repeat(3,1fr)} .c2{grid-template-columns:1fr 1fr}
    figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
    figure.rec{border:2px solid #2f4a7a}
    figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
    figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px;line-height:1.6}
    figure img{width:100%;display:block;border-radius:3px}
    .phones{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
    </style>
    <h1>v143　PDF を、選んだページだけで作る（見本）</h1>
    <p class="lead">PDF の窓に「PDF にするページ」を足します。はじめは「すべてのページ」が選ばれていて、今までと同じです。<br>
    ページを選んで作った PDF は、ファイルの名前に「_本文2ページ」などが付く確かめ用です。先生のフォルダへの控えと、自分のドライブには置きません（全体の控えを上書きしないように）。<br>
    ページ番号は、全体の PDF と同じ番号のまま出ます。紙面の組み方は変えません。</p>
    <h2>1. パソコン：書き出す前の窓（ピンクの枠が足す所）</h2>
    <div class="row c2">
      <figure><figcaption>今<small>いつも全ページ</small></figcaption><img src="${img('pc-now')}"></figure>
      <figure class="rec"><figcaption>案A　いま開いているページだけ<small>おすすめ。直したページを開いて、選んで作るだけ</small></figcaption><img src="${img('pc-a')}"></figure>
      <figure><figcaption>案B　ページを選ぶ（から・まで）<small>続いた何ページかを選べる</small></figcaption><img src="${img('pc-b')}"></figure>
      <figure><figcaption>案C　一覧から押して選ぶ<small>離れたページも選べる。ページの多い原稿では一覧が長い</small></figcaption><img src="${img('pc-c')}"></figure>
    </div>
    <h2>2. 作ったあと（案A・B・C とも同じ）</h2>
    <div class="row c2">
      <figure><figcaption>1ページだけの PDF ができたところ<small>確かめ用であること、提出は「すべてのページ」で作ることを出す</small></figcaption><img src="${img('pc-a-done')}"></figure>
      <div></div>
    </div>
    <h2>3. スマホ</h2>
    <div class="phones">
      <figure class="rec"><figcaption>案A</figcaption><img src="${img('phone-a')}"></figure>
      <figure><figcaption>案B</figcaption><img src="${img('phone-b')}"></figure>
      <figure><figcaption>案C</figcaption><img src="${img('phone-c')}"></figure>
    </div>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v143-pdf-pages.png`, fullPage: true })
})
console.log(`${OUT}/v143-pdf-pages.png`)

/** 案D（印刷の画面と同じ選び方）：パソコン2枚（番号だけ・言葉もまぜる）、作ったあと、スマホ */
async function shootD() {
  try {
    await withEdge(async (browser) => {
      const D = [
        { v: 'd', input: '1, 3', got: '本文 1ページ・本文 3ページ（2ページ）', tag: '本文1・3ページ' },
        { v: 'd2', input: '目次, 1-2', got: '目次・本文 1〜2ページ（3ページ）', tag: '目次・本文1-2ページ' },
      ]
      for (const d of D) {
        const { page, context, at } = await open(browser, false)
        const here = `本文 ${at.n}ページ`
        await putPick(page, PICK.d(here, [], d.input, d.got), here, d.tag)
        await page.screenshot({ path: `${S}/pc-${d.v}-full.png` })
        crop(`pc-${d.v}`, await modalBox(page))
        if (d.v === 'd') {
          await page.evaluate(() => document.querySelector('.modal .pdf-start').click())
          await page.waitForSelector('.modal .pdf-open', { timeout: 180000 })
          await page.waitForFunction(() => document.querySelector('.modal h2')?.textContent.includes('保存しました'), { timeout: 60000 })
          await sleep(800)
          await page.evaluate((tag) => {
            const kinds = window.__editor.getSnapshot().layout.kinds
            const body = kinds.map((k, i) => (k === 'body' ? i : -1)).filter((i) => i >= 0)
            const keep = new Map([[body[0], '本文 1ページ'], [body[2], '本文 3ページ']])
            ;[...document.querySelectorAll('.modal .pdf-thumbs figure')].forEach((f, i) => {
              if (!keep.has(i)) f.remove()
              else f.lastChild.textContent = keep.get(i)
            })
            document.querySelector('.modal .pdf-left-warn')?.remove()
            const file = document.querySelector('.modal .pdf-file')
            const fn = file.querySelector('.fn')
            fn.textContent = fn.textContent.replace(/\.pdf$/, `_${tag}.pdf`)
            file.querySelector('small').textContent = '2ページ・0.7 MB　「ダウンロード」のフォルダ'
            const note = document.createElement('p')
            note.className = 'note v143-new'
            note.innerHTML = '<b>本文 1・3ページだけの、確かめ用の PDF です。</b>提出するときは、「すべてのページ」で作ります（先生のフォルダには送っていません）。'
            document.querySelector('.modal .pdf-thumbs').after(note)
            document.activeElement?.blur?.()
          }, d.tag)
          await sleep(400)
          await page.screenshot({ path: `${S}/pc-d-done-full.png` })
          crop('pc-d-done', await modalBox(page))
        }
        await context.close()
      }
      const { page, context, at } = await open(browser, true)
      const here = `本文 ${at.n}ページ`
      await putPick(page, PICK.d(here, []), here, D[0].tag)
      await page.evaluate(() => document.querySelector('.modal .v143-pick').scrollIntoView({ block: 'center' }))
      await sleep(300)
      await page.screenshot({ path: `${S}/phone-d.png` })
      await context.close()
    })
  } finally {
    server.close()
    rmSync(DL, { recursive: true, force: true })
  }
  await withEdge(async (browser) => {
    const img = (name) => `data:image/png;base64,${readFileSync(`${S}/${name}.png`).toString('base64')}`
    const page = await browser.newPage()
    await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 })
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>
      body{font-family:"Yu Gothic UI","Meiryo",sans-serif;margin:0;padding:28px 32px;background:#f4f3ef;color:#2b2b2b;width:1336px}
      h1{font-size:24px;margin:0 0 6px} p.lead{margin:0 0 18px;font-size:15px;color:#444;line-height:1.7}
      h2{font-size:18px;margin:26px 0 10px;border-left:5px solid #2f4a7a;padding-left:10px}
      .row{display:grid;gap:14px;align-items:start}
      .c2{grid-template-columns:1fr 1fr} .c21{grid-template-columns:1.6fr 1fr}
      figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
      figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
      figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px;line-height:1.6}
      figure img{width:100%;display:block;border-radius:3px}
      </style>
      <h1>v143 案D　印刷の画面と同じ選び方（すべて・いま開いているページ・ページを指定）</h1>
      <p class="lead">「ページを指定」では、紙面の下に出ているページ番号で入れます（本文の1ページめが「1」。目次に載っている番号と同じ）。<br>
      番号のない表紙・抄録・目次・作品写真は、その言葉で入れます。入れると、すぐ下に「→ 本文 1ページ・本文 3ページ（2ページ）」と、入るページが出ます。<br>
      ない番号を入れたときは、そこに「本文は 6ページまでです」と出して、作るボタンを押せないようにします。はじめは「すべてのページ」で、今までと同じです。</p>
      <h2>1. パソコン：書き出す前の窓（ピンクの枠が足す所）</h2>
      <div class="row c2">
        <figure><figcaption>番号で「1, 3」<small>本文の1ページと3ページだけ</small></figcaption><img src="${img('pc-d')}"></figure>
        <figure><figcaption>言葉もまぜて「目次, 1-2」<small>目次と、本文の1〜2ページ</small></figcaption><img src="${img('pc-d2')}"></figure>
      </div>
      <h2>2. 作ったあと・スマホ</h2>
      <div class="row c21">
        <figure><figcaption>「1, 3」で作ったところ<small>確かめ用であること、提出は「すべてのページ」で作ることを出す（「まだのところが残ったまま」の知らせは出さない）</small></figcaption><img src="${img('pc-d-done')}"></figure>
        <figure><figcaption>スマホ</figcaption><img src="${img('phone-d')}"></figure>
      </div>`,
      { waitUntil: 'load' },
    )
    await sleep(500)
    await page.screenshot({ path: `${OUT}/v143d-pdf-pages.png`, fullPage: true })
  })
  console.log(`${OUT}/v143d-pdf-pages.png`)
}
