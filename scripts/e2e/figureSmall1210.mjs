// 本文の図を、学生が「小さく」できる（依頼者 2026-12-10：舞台衣装の添削で、ページの下に入りきらない図が次のページへ回り、ページの下に
// 大きな空白が残る場面が多い。依頼者の選択 mockups/v141 案1：図を押して「小さく」で、長い辺 8cm → 6cm。もう一度押すと元の大きさ）。
// これだけを流すときは node scripts/e2e/run.mjs figureSmall1210
// - 学生（パソコン）：中見出しの終わりの縦長の図が、ページの下に入りきらずに次のページへ回る。図を押すと、左の道具の「トリミング」の下に「小さく」。
//   押すと図が 6cm になって前のページの下に収まり、道具は「元の大きさ」（押すと戻る）。「元に戻す」でも戻る
// - 横に並べた2枚は、まとめて小さくなる（並んだ図の大きさのつり合いはそのまま）
// - 章の終わりの図（下の空きに合わせて自動で大きくなる）は、小さくしたら大きくしない
// - 低い窓（1280×720）でも、図の道具がすべて画面に入る
// - 学生（スマホ）：図の道具の「写真」の中に「小さく」。狭いスマホ（360px）・図に枠をつけるコース（ボタンが4つ）でも、画面からはみ出さない
import { mkdirSync, readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { stubConfig } from './configStub.mjs'
import { setupWriting } from './sampleReport.mjs'
import { answerConfirms } from './confirmUi.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = 'poc-output/figureSmall1210'
mkdirSync(OUT, { recursive: true })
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

// 中見出し「パターンと仮縫い」の終わりに縦長の図（二回目の仮縫い）を置く。前の段落が長く、図はページの下（約 8cm 空く）に入りきらない（mockups/v141）
const P6 = 'デザイン画をもとにパターンを引き、シーチングで仮縫いをした。一回目の仮縫いでは、袖の膨らみが大きすぎて、腕を上げたときに肩が引きつれた。そこで袖山を3cm下げ、袖幅も細くした。'
const MORE = [
  '身頃は、演者の採寸をもとに、胸回りと背幅にゆとりを多めにとった。',
  '舞台では腕を大きく振る動きが多いため、脇の下に三角のまちを入れて、腕を上げても裾が持ち上がらないようにした。',
  '襟ぐりは、頭からかぶって着られるよう、前中心に深いあきを作り、ひもで留める形にした。',
  'ひもは、早替えのときにほどきやすいよう、結ばずに輪に通すだけの留め方にした。',
  '袖口には、腕の動きに合わせて揺れるよう、細かいギャザーを寄せた。',
  'ギャザーの量は、仮縫いで三通り試し、客席から見たときにいちばん柔らかく見えるものを選んだ。',
  '裾は、歩いたときに足にまとわりつかないよう、前を少し短くして、後ろに向かって長くなる形にした。',
  '仮縫いのたびに写真を撮り、正面・横・後ろからの見え方を並べて比べた。',
  '演出の先生にも見ていただき、袖の膨らみが照明でつぶれて見えないかを確かめた。',
  '肩の線は、演者の姿勢がよく見えるよう、実際の肩より少し外に出した。',
  '身頃の丈は、帯を巻いたときにブラウスが帯の上に少しかぶさる長さにした。',
  '後ろ身頃には、背中の動きを妨げないよう、肩甲骨の下にタックを入れてゆとりを持たせた。',
  '袖の重ね布は、仮縫いの段階では薄い木綿で代用し、本番の布との落ち感の違いを見込んで長さを決めた。',
  '一回目の仮縫いの後には、演者と一緒に場面ごとの動きを一つずつ確かめ、直す所を書き出した。',
  '書き出した直しは十か所あり、優先する順に番号を付けて、二回目までに直した。',
  '前あきのひもの位置は、演者が自分で結び直せる高さに下げた。',
  '袖の付け根には、腕を回したときに縫い目が裂けないよう、力布を当てた。',
  '仮縫いの布には、直しの位置を色の違う糸でしつけて、次の仮縫いで比べられるようにした。',
  '肩幅は、帯を巻いたときの全体の釣り合いを見て、左右で一センチずつ広げた。',
]
const P7 = '二回目の仮縫いでは、実際に舞台の上で歩いたり腕を回したりして、動きやすさを確かめた'

/** 中見出し「パターンと仮縫い」を、長い段落と縦長の図（f4）にする。pair なら、図はデザイン画（f5）と横に並べる。end なら、章の終わり（まとめ）にも図（f6）を置く */
function scenario({ P6, MORE, P7, pair, end }) {
  const r = window.__editor.getSnapshot().report
  const t = (text) => ({ type: 'text', text })
  const c2 = r.body.find((c) => c.id === 'c2')
  const tail = c2.blocks.slice(c2.blocks.findIndex((b) => b.id === 's5'))
  const figures = [{ id: 'f4', imageId: 'g-photo1', caption: '二回目の仮縫い' }, ...(pair ? [{ id: 'f5', imageId: 'g-design', caption: '仮縫いの直し' }] : [])]
  const refs = figures.map((f) => ({ type: 'ref', targetId: f.id, withParens: true }))
  const blocks = [
    { type: 'subheading', id: 's4', title: 'パターンと仮縫い' },
    { type: 'paragraph', id: 'p6', content: [t(P6 + MORE.join(''))] },
    { type: 'paragraph', id: 'p7', content: [t(P7), ...refs, t('。')] },
    { type: 'figureRow', id: 'r4', figures },
    ...tail,
  ]
  const c3 = r.body.find((c) => c.id === 'c3')
  const c3blocks = end
    ? [...c3.blocks.slice(0, -1), { ...c3.blocks.at(-1), content: [...c3.blocks.at(-1).content.slice(0, -1), { type: 'text', text: c3.blocks.at(-1).content.at(-1).text.replace(/。$/, '') }, { type: 'ref', targetId: 'f6', withParens: true }, t('。')] }, { type: 'figureRow', id: 'r6', figures: [{ id: 'f6', imageId: 'g-photo1', caption: '完成した衣装' }] }]
    : c3.blocks
  window.__editor.replace({ ...r, body: r.body.map((c) => (c.id === 'c2' ? { ...c, blocks } : c.id === 'c3' ? { ...c, blocks: c3blocks } : c)) })
}

/** 学生のツールを開き、見本の原稿（中見出しの終わりに縦長の図）にする */
async function openStudent(browser, { phone = false, width, height, frame = false, pair = false, end = false } = {}) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  await page.evaluateOnNewDocument(TIPS_DONE)
  if (phone) {
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')
    await page.setViewport({ width: width ?? 390, height: height ?? 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  } else await page.setViewport({ width: width ?? 1366, height: height ?? 900 })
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
  await page.evaluate(`(${scenario.toString()})(${JSON.stringify({ P6, MORE, P7, pair, end })})`)
  await wait(600)
  await ready()
  return { context, page, ready }
}

/** 図（id）のページと、写真の高さ（mm。紙の高さ 297mm から）。段落 p7 のページ */
async function figureState(page, ready, id = 'f4') {
  const figPage = await page.evaluate((id) => window.__editor.pageOfBlock(id), id)
  await page.evaluate((i) => window.__editor.goToPage(i, 'none'), figPage)
  await ready()
  await wait(300)
  return page.evaluate(
    (id, figPage) => {
      const fig = [...document.querySelectorAll(`.page-viewport.front figure[data-figure-id="${id}"]`)].find((f) => f.offsetParent !== null)
      const sheet = fig?.closest('[data-vivliostyle-page-container]')?.getBoundingClientRect()
      const img = fig?.querySelector('img')?.getBoundingClientRect()
      const report = window.__editor.getSnapshot().report
      const row = report.body.flatMap((c) => c.blocks).find((b) => b.type === 'figureRow' && b.figures.some((f) => f.id === id))
      return {
        figPage,
        p7Page: window.__editor.pageOfBlock('p7'),
        heightMm: img && sheet ? Math.round((img.height / sheet.height) * 297 * 10) / 10 : null,
        widthMm: img && sheet ? Math.round((img.width / sheet.height) * 297 * 10) / 10 : null,
        small: row?.figures.map((f) => f.small === true) ?? [],
      }
    },
    id,
    figPage,
  )
}

/** 図を選んで、道具が出るのを待つ */
async function selectFigure(page, id = 'f4') {
  await page.evaluate((id) => window.__editor.select({ kind: 'figure', id }), id)
  await page.waitForFunction(() => window.__editor.getSnapshot().selection?.kind === 'figure', { timeout: 10000 })
  await wait(500)
}
/** 左の道具の「この図」のボタンの名前（並び順） */
const toolLabels = (page) => page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => b.textContent.trim()))
const clickTool = (page, label) =>
  page.evaluate((label) => {
    const b = [...document.querySelectorAll('.palette .group.ctx .tb')].find((x) => x.textContent.trim() === label)
    if (!b) throw new Error(`道具「${label}」がない`)
    b.click()
  }, label)
const near = (a, b, tol = 1) => a !== null && Math.abs(a - b) <= tol

await withEdge(async (browser) => {
  // ---- パソコン：小さく・元の大きさ・元に戻す ----
  {
    const { context, page, ready } = await openStudent(browser)
    let st = await figureState(page, ready)
    check('今：中見出しの終わりの縦長の図は、ページの下に入りきらずに次のページへ回る（高さ 8cm）', st.figPage === st.p7Page + 1 && near(st.heightMm, 80), JSON.stringify(st))
    await selectFigure(page)
    let labels = await toolLabels(page)
    check('図を押すと、左の道具の「トリミング」のすぐ下に「小さく」', labels.indexOf('小さく') === labels.indexOf('トリミング') + 1, labels.join('|'))
    const title = await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.trim() === '小さく')?.title ?? '')
    check('「小さく」の説明：長い辺 8cm → 6cm', title.includes('8cm → 6cm'), title)
    await page.screenshot({ path: `${OUT}/1-pc-tools.png` })
    await clickTool(page, '小さく')
    await wait(400)
    await ready()
    st = await figureState(page, ready)
    check('「小さく」を押すと、図が 6cm になって、前のページの下（段落と同じページ）に収まる', st.figPage === st.p7Page && near(st.heightMm, 60) && st.small[0] === true, JSON.stringify(st))
    await selectFigure(page)
    labels = await toolLabels(page)
    check('小さくした図を押すと、道具は「元の大きさ」', labels.includes('元の大きさ') && !labels.includes('小さく'), labels.join('|'))
    await page.screenshot({ path: `${OUT}/2-pc-small.png` })
    await clickTool(page, '元の大きさ')
    await wait(400)
    await ready()
    st = await figureState(page, ready)
    check('「元の大きさ」を押すと、図は 8cm に戻り、次のページへ回る（印も消える）', st.figPage === st.p7Page + 1 && near(st.heightMm, 80) && st.small[0] === false, JSON.stringify(st))
    await selectFigure(page)
    await clickTool(page, '小さく')
    await wait(300)
    await ready()
    await page.evaluate(() => window.__editor.undo())
    await wait(300)
    await ready()
    st = await figureState(page, ready)
    check('「小さく」のあと「元に戻す」で、元の大きさに戻る', st.small[0] === false && near(st.heightMm, 80), JSON.stringify(st))
    await context.close()
  }

  // ---- 横に並べた2枚は、まとめて小さくなる ----
  {
    const { context, page, ready } = await openStudent(browser, { pair: true })
    const before = [await figureState(page, ready, 'f4'), await figureState(page, ready, 'f5')]
    await selectFigure(page, 'f5')
    const title = await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.trim() === '小さく')?.title ?? '')
    check('並んだ図の「小さく」の説明：まとめて', title.startsWith('並んだ図を、まとめて'), title)
    await clickTool(page, '小さく')
    await wait(400)
    await ready()
    const after = [await figureState(page, ready, 'f4'), await figureState(page, ready, 'f5')]
    // 並んだ縦長の2枚は、ふつう 5.4×7.2cm（この原稿では、ページの下に収めるため、今の仕組みで少し縮んでいる）。小さくすると 75% の 4.05×5.4cm
    check(
      '右の図で「小さく」を押すと、並んだ2枚とも 75%（4.05×5.4cm）になる（2枚とも印が付く）',
      after.every((a) => near(a.heightMm, 54) && near(a.widthMm, 40.5)) && after[0].small.every(Boolean) && before.every((b) => b.heightMm !== null && b.heightMm <= 72.5),
      JSON.stringify({ before, after }),
    )
    await context.close()
  }

  // ---- 章の終わりの図：自動で大きくなるが、小さくしたら大きくしない ----
  {
    const { context, page, ready } = await openStudent(browser, { end: true })
    const grown = await figureState(page, ready, 'f6')
    check('章の終わりの図は、下の空きに合わせて大きくなる（8cm より大きい）', grown.heightMm !== null && grown.heightMm > 81, JSON.stringify(grown))
    await selectFigure(page, 'f6')
    await clickTool(page, '小さく')
    await wait(500)
    await ready()
    await wait(500)
    await ready()
    const st = await figureState(page, ready, 'f6')
    check('小さくすると、大きくせずに 6cm', near(st.heightMm, 60), JSON.stringify(st))
    await context.close()
  }

  // ---- 低い窓（1280×720）：図の道具がすべて画面に入る ----
  {
    const { context, page, ready } = await openStudent(browser, { width: 1280, height: 720, frame: true, pair: true })
    await figureState(page, ready)
    await selectFigure(page, 'f4')
    const tools = await page.evaluate(() =>
      [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => {
        const r = b.getBoundingClientRect()
        return { label: b.textContent.trim(), inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height > 0 }
      }),
    )
    check('1280×720（枠のコース・並んだ図）でも、図の道具がすべて画面に入る', tools.length >= 8 && tools.every((t) => t.inside) && tools.some((t) => t.label === '小さく'), JSON.stringify(tools))
    await page.screenshot({ path: `${OUT}/3-pc-1280x720.png` })
    await context.close()
  }

  // ---- スマホ：「写真」の中に「小さく」。狭い画面・枠のコースでも、はみ出さない ----
  for (const { width, frame } of [
    { width: 390, frame: false },
    { width: 360, frame: false },
    { width: 360, frame: true },
  ]) {
    const { context, page, ready } = await openStudent(browser, { phone: true, width, height: 780, frame })
    await figureState(page, ready)
    await selectFigure(page)
    await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
    await wait(400)
    const menu = await page.evaluate(() => {
      const m = document.querySelector('.fig-photo-menu')
      const r = m?.getBoundingClientRect()
      return { labels: [...(m?.querySelectorAll('.tb') ?? [])].map((b) => b.textContent.trim()), left: r?.left, right: r?.right, width: innerWidth }
    })
    const name = `スマホ ${width}px${frame ? '・枠のコース' : ''}`
    check(
      `${name}：「写真」の中に「小さく」（${frame ? '枠を外す の前' : 'トリミングの後'}）。画面からはみ出さない`,
      menu.labels.indexOf('小さく') === menu.labels.indexOf('トリミング') + 1 && menu.left >= 0 && menu.right <= menu.width,
      JSON.stringify(menu),
    )
    await page.screenshot({ path: `${OUT}/4-phone-${width}${frame ? '-frame' : ''}.png` })
    if (width === 390) {
      await page.evaluate(() => [...document.querySelectorAll('.fig-photo-menu .tb')].find((b) => b.textContent.trim() === '小さく').click())
      await wait(400)
      await ready()
      const st = await figureState(page, ready)
      const open = await page.evaluate(() => !!document.querySelector('.fig-photo-menu'))
      check('スマホ：押すと図が 6cm になり、前のページに収まる（「写真」の中は閉じる）', st.figPage === st.p7Page && near(st.heightMm, 60) && !open, JSON.stringify({ st, open }))
      await selectFigure(page)
      await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
      await wait(300)
      const labels = await page.evaluate(() => [...document.querySelectorAll('.fig-photo-menu .tb')].map((b) => b.textContent.trim()))
      check('スマホ：小さくした図の「写真」の中は「元の大きさ」', labels.includes('元の大きさ'), labels.join('|'))
    }
    await context.close()
  }
})

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} 件 合格`)
if (failed) process.exit(1)
