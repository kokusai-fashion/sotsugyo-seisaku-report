// デザイン案 v141：本文の図を、学生が小さくできるようにする（依頼者 2026-12-10：舞台衣装の添削で、ページの下に入りきらない図が
// 次のページへ回り、ページの下に大きな空白が残る場面が多い。依頼者の選択：案A〔図ごとに大きさを選ぶ〕の見本を見る）。
// 紙面は、図の大きさの倍率を仮に読む版（dist-mock-v141。bodyHtml.ts の figureBoxSize に1行足してまとめ、終わったら戻す）で本当に組んだもの。
// 道具のボタンは、画面に仮に入れて撮る（ツール本体は変えない）。
//   node scripts/mockup-v141-figure-size.mjs → mockups/v141/screens/*.png と mockups/v141/v141-figure-size.png
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stubConfig } from './e2e/configStub.mjs'
import { setupWriting } from './e2e/sampleReport.mjs'
import { answerConfirms } from './e2e/confirmUi.mjs'
import { closeGuide } from './e2e/nameStep.mjs'
process.env.EDGE_PORT ??= '9385'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v141'
const S = `${OUT}/screens`
mkdirSync(S, { recursive: true })

// 図の倍率（Figure の仮の欄 v141Scale）を読む版をまとめる
const SRC = 'src/layout/bodyHtml.ts'
const LINE = 'const size = options.figureSize(f)'
if (!process.env.SKIP_BUILD) {
  const src = readFileSync(SRC, 'utf8')
  if (!src.includes(LINE)) throw new Error('figureBoxSize の行が見つかりません')
  try {
    writeFileSync(
      SRC,
      src.replace(LINE, 'const k0 = (f as { v141Scale?: number }).v141Scale ?? 1; const s0 = options.figureSize(f); const size = { widthMm: Math.round(s0.widthMm * k0 * 10) / 10, heightMm: Math.round(s0.heightMm * k0 * 10) / 10 }'),
    )
    execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build', '--mode', 'e2e', '--outDir', 'dist-mock-v141', '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' })
  } finally {
    writeFileSync(SRC, src)
  }
}

const server = await serveBuilt(resolve('dist-mock-v141'), 4179)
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
const BASE_CSS = `
  .v141-new { box-shadow: 0 0 0 3px #d2407a !important; border-radius: 8px; }
  :focus, :focus-visible { outline: none !important; }
  body.v141-pages :has(> .zoom) { visibility: hidden !important; }
  .v141-menu { position: absolute; z-index: 50; background: #fff; border: 1px solid #c9c4b8; border-radius: 10px; box-shadow: 0 6px 18px rgba(0,0,0,.18); padding: 6px; display: flex; flex-direction: column; gap: 2px; min-width: 196px; font-size: 14px; }
  .v141-menu button { all: unset; display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 7px; cursor: pointer; color: #2b2b2b; }
  .v141-menu button.on { background: #e9eef6; font-weight: bold; }
  .v141-menu button small { color: #666; font-weight: normal; margin-left: auto; }
  .v141-menu .dot { width: 14px; text-align: center; }
`
// 道具の絵：小さくする（四角と、内向きの矢印）・元の大きさ（外向きの矢印）・大きさ（大小の四角）・前のページに収める（上向きの矢印と線）
const SMALL_ICON = '<rect x="9.5" y="9.5" width="5" height="5" rx="0.5" /><path d="M3 3l4.5 4.5M4.5 7.5h3v-3M21 3l-4.5 4.5M19.5 7.5h-3v-3M3 21l4.5-4.5M4.5 16.5h3v3M21 21l-4.5-4.5M19.5 16.5h-3v3" />'
const BIG_ICON = '<rect x="9" y="9" width="6" height="6" rx="0.5" /><path d="M8 8L3 3M3 6.5V3h3.5M16 8l5-5M21 6.5V3h-3.5M8 16l-5 5M3 17.5V21h3.5M16 16l5 5M21 17.5V21h-3.5" />'
const SIZE_ICON = '<rect x="3" y="9" width="8" height="11" rx="0.5" /><rect x="13" y="4" width="8" height="16" rx="0.5" />'
const FIT_ICON = '<path d="M4 4h16M12 20V8M8 12l4-4 4 4" />'

// 中見出し「パターンと仮縫い」の終わりに、縦長の図（二回目の仮縫い）を置く。前の段落の文を足して、図が入りきらずに次のページへ回る所を探す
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
  '裾の長さは、靴を履いた状態で決め、階段を上り下りしても踏まないことを確かめた。',
  '最後に、袖の膨らみを支える芯の硬さを二種類試し、柔らかい方を選んだ。',
  '袖の膨らみを保つため、袖山の縫い代を割らずに、袖の側に倒して縫った。',
  '演者からは、腕を上げたときの肩の動きが軽くなったという声をもらった。',
  '仮縫いでの直しは、パターンにもその都度書き写し、本番の布を裁つ前に全体をもう一度確かめた。',
  '本番の布で縫う前に、袖だけを本番の布で試しに縫い、膨らみ方を確かめた。',
  '試しに縫った袖は、照明の下で見ると思ったより重く見えたため、ギャザーを少し減らした。',
]
const P7 = '二回目の仮縫いでは、実際に舞台の上で歩いたり腕を回したりして、動きやすさを確かめた'

/** 中見出し「パターンと仮縫い」を、文 n 個を足した段落と、縦長の図で作る（図の倍率 scale） */
function scenario(n, scale) {
  const r = window.__editor.getSnapshot().report
  const t = (text) => ({ type: 'text', text })
  const c2 = r.body.find((c) => c.id === 'c2')
  const tail = c2.blocks.slice(c2.blocks.findIndex((b) => b.id === 's5'))
  const { P6, MORE, P7 } = window.__v141
  const fig = { id: 'f4', imageId: 'g-photo1', caption: '二回目の仮縫い', ...(scale && scale !== 1 ? { v141Scale: scale } : {}) }
  const blocks = [
    { type: 'subheading', id: 's4', title: 'パターンと仮縫い' },
    { type: 'paragraph', id: 'p6', content: [t(P6 + MORE.slice(0, n).join(''))] },
    { type: 'paragraph', id: 'p7', content: [t(P7), { type: 'ref', targetId: 'f4', withParens: true }, t('。')] },
    { type: 'figureRow', id: 'r4', figures: [fig] },
    ...tail,
  ]
  window.__editor.replace({ ...r, body: r.body.map((c) => (c.id === 'c2' ? { ...c, blocks } : c)) })
}

/** 段落（p7）と図（f4）の載っている紙と、段落の下の空き（mm）。紙は、表に出ている紙面の中から探す */
async function measure(page, ready) {
  const at = (sel) =>
    page.evaluate((sel) => {
      const sheets = [...document.querySelectorAll('.page-viewport.front [data-vivliostyle-page-container]')].filter((p) => p.offsetParent !== null && p.getBoundingClientRect().width > 100)
      const hit = sheets.flatMap((s) => [...s.querySelectorAll(sel)].map((el) => ({ s, el }))).at(-1)
      if (!hit) return null
      const r = hit.s.getBoundingClientRect()
      const e = hit.el.getBoundingClientRect()
      const img = hit.el.querySelector('img')?.getBoundingClientRect()
      return { top: ((e.top - r.top) / r.height) * 297, bottom: ((e.bottom - r.top) / r.height) * 297, imgH: img ? (img.height / r.height) * 297 : null }
    }, sel)
  const go = async (i) => {
    await page.evaluate((i) => window.__editor.goToPage(i, 'none'), i)
    await ready()
    await sleep(300)
  }
  const figPage = await page.evaluate(() => window.__editor.pageOfBlock('f4'))
  const p7Page = await page.evaluate(() => window.__editor.pageOfBlock('p7'))
  await go(figPage)
  const f4 = await at('figure[data-figure-id="f4"]')
  await go(p7Page)
  const p7 = await at('[data-block-id="p7"]')
  return { figPage, p7Page, same: figPage === p7Page, p7Bottom: p7?.bottom ?? null, figTop: f4?.top ?? null, figH: f4?.imgH ?? null }
}

async function open(browser, phone) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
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
  await page.evaluate((v) => (window.__v141 = v), { P6, MORE, P7 })
  await page.addStyleTag({ content: BASE_CSS })
  return { context, page, ready }
}
const apply = async (page, ready, n, scale) => {
  await page.evaluate(`(${scenario.toString()})(${n}, ${scale})`)
  await sleep(400)
  await ready()
  await sleep(300)
}
/** 文をいくつ足すと、図が入りきらずに次のページへ回り、段落の下の空きが 70〜80mm（ページの3割ほど）になるか */
async function findCount(page, ready) {
  for (let n = 0; n <= MORE.length; n++) {
    await apply(page, ready, n, 1)
    const m = await measure(page, ready)
    console.log(n, JSON.stringify(m))
    if (!m.same && m.p7Bottom !== null) {
      const gap = 272 - m.p7Bottom
      if (gap >= 68 && gap <= 82) return n
    }
  }
  throw new Error('ちょうどよい長さが見つかりません')
}

/** 表に出ている紙（index 番目のページ）の四角（画面の画素。2倍） */
const sheetBox = (page, blockSelector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(`.page-viewport.front ${sel}`)
    const b = el.closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    return { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 2 }
  }, blockSelector)

/** 表に出ている紙（いちばん左の1枚）の四角 */
const visibleSheet = (page) =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll('.page-viewport.front [data-vivliostyle-page-container]')].find((p) => p.offsetParent !== null && p.getBoundingClientRect().width > 100).getBoundingClientRect()
    return { x: b.left * 2, y: b.top * 2, width: b.width * 2, height: b.height * 2 }
  })

/** 道具のボタン（となりの道具のボタンを写して、絵と字だけ変える） */
const toolButton = (label, icon, title) => {
  const like = [...document.querySelectorAll('.tb')].find((b) => b.textContent.includes('トリミング') || b.textContent.includes('差し替え'))
  const b = like.cloneNode(true)
  b.classList.remove('on')
  b.removeAttribute('aria-expanded')
  b.title = title
  b.querySelector('svg').innerHTML = icon
  b.querySelector('span').innerHTML = label.split('\n').map((l) => `<span class="tb-line">${l}</span>`).join('')
  return b
}

let count = Number(process.env.V141_COUNT ?? NaN)
const sizes = {}
if (process.env.COMPOSE_ONLY) server.close()
else try {
  await withEdge(async (browser) => {
    const { page, context, ready } = await open(browser, false)
    if (!Number.isFinite(count)) count = await findCount(page, ready)
    await page.evaluate(() => document.body.classList.add('v141-pages'))
    console.log('count', count)

    // ---- 紙面：今（図は次のページの上へ回り、段落の下が空く） ----
    await apply(page, ready, count, 1)
    const now = await measure(page, ready)
    sizes.now = now
    console.log('now', JSON.stringify(now))
    await page.screenshot({ path: `${S}/now-1-full.png` })
    crop('now-1', await sheetBox(page, '[data-block-id="p7"]'))
    await page.evaluate((i) => window.__editor.goToPage(i, 'none'), now.figPage)
    await ready()
    await sleep(400)
    await page.screenshot({ path: `${S}/now-2-full.png` })
    crop('now-2', await sheetBox(page, 'figure[data-figure-id="f4"]'))

    // ---- 紙面：小さめ（75%：長い辺 6cm） ----
    for (const [name, scale] of [['small', 0.75], ['smaller', 0.625]]) {
      await apply(page, ready, count, scale)
      const m = await measure(page, ready)
      sizes[name] = m
      console.log(name, JSON.stringify(m))
      await page.screenshot({ path: `${S}/${name}-1-full.png` })
      crop(`${name}-1`, await sheetBox(page, '[data-block-id="p7"]'))
      await page.evaluate((i) => window.__editor.goToPage(i + 1, 'none'), await page.evaluate(() => window.__editor.pageOfBlock('p7')))
      await ready()
      await sleep(300)
      await page.screenshot({ path: `${S}/${name}-2-full.png` })
      crop(`${name}-2`, await visibleSheet(page))
    }
    // ---- 紙面：前のページに収める（入るところまで小さく：いちばん大きい倍率を探す） ----
    let fit = 0.5
    for (let s = 0.95; s >= 0.5; s -= 0.01) {
      await apply(page, ready, count, Math.round(s * 100) / 100)
      const m = await measure(page, ready)
      if (m.same) {
        fit = Math.round(s * 100) / 100
        sizes.fit = { ...m, scale: fit }
        break
      }
    }
    console.log('fit', JSON.stringify(sizes.fit))
    await page.screenshot({ path: `${S}/fit-1-full.png` })
    crop('fit-1', await sheetBox(page, '[data-block-id="p7"]'))

    // ---- 学生の道具（パソコン）：図を選んだところ ----
    await page.evaluate(() => document.body.classList.remove('v141-pages'))
    await apply(page, ready, count, 1)
    await page.evaluate((i) => window.__editor.goToPage(i, 'none'), now.figPage)
    await ready()
    await sleep(400)
    await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f4' }))
    await sleep(800)
    const leftBox = () =>
      page.evaluate(() => {
        const pal = document.querySelector('.palette').getBoundingClientRect()
        const fig = document.querySelector('.page-viewport.front figure[data-figure-id="f4"]').getBoundingClientRect()
        const paper = document.querySelector('.page-viewport.front figure[data-figure-id="f4"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
        const top = Math.max(0, Math.min(pal.top, fig.top - 60))
        const bottom = Math.min(window.innerHeight, Math.max(pal.bottom, fig.bottom + 120))
        return { x: Math.max(0, pal.left - 12) * 2, y: top * 2, width: (paper.right + 12 - Math.max(0, pal.left - 12)) * 2, height: (bottom - top) * 2 }
      })
    const addTool = (label, icon, title, after = 'トリミング') =>
      page.evaluate(
        (fn, label, icon, title, after) => {
          document.querySelectorAll('.v141-tool, .v141-menu').forEach((e) => e.remove())
          const toolButton = new Function(`return (${fn})`)()
          const anchor = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes(after))
          const b = toolButton(label, icon, title)
          b.classList.add('v141-tool', 'v141-new')
          anchor.after(b)
          document.activeElement?.blur?.()
        },
        toolButton.toString(),
        label,
        icon,
        title,
        after,
      )
    console.log('palette:', await page.evaluate(() => [...document.querySelectorAll('.palette .group.ctx .tb')].map((b) => b.textContent.trim()).join('|')))
    // 案1：「小さく」（押すと、この図が小さめになり、道具は「元の大きさ」に）
    await addTool('小さく', SMALL_ICON, 'この図を小さくする（長い辺 8cm → 6cm）')
    await sleep(300)
    await page.screenshot({ path: `${S}/pc-1-full.png` })
    crop('pc-1', await leftBox())
    // 案2：「大きさ」（押すと、3つから選ぶ）
    await addTool('大きさ', SIZE_ICON, 'この図の大きさを選ぶ')
    await page.evaluate(() => {
      const b = document.querySelector('.v141-tool')
      b.classList.add('on')
      const r = b.getBoundingClientRect()
      const m = document.createElement('div')
      m.className = 'v141-menu'
      m.innerHTML = `
        <button class="on"><span class="dot">●</span>ふつう<small>長い辺 8cm</small></button>
        <button><span class="dot"></span>小さめ<small>6.5cm</small></button>
        <button><span class="dot"></span>もっと小さく<small>5cm</small></button>`
      m.style.left = `${r.right + 10}px`
      m.style.top = `${r.top - 6}px`
      document.body.append(m)
    })
    await sleep(300)
    await page.screenshot({ path: `${S}/pc-2-full.png` })
    crop('pc-2', await leftBox())
    // 案3：「前のページに収める」（図が入りきらずに次のページへ回ったときだけ出る）
    await addTool('前のページ\nに収める', FIT_ICON, 'この図を、入るところまで小さくして、前のページの下に収める（半分の大きさまで）')
    await sleep(300)
    await page.screenshot({ path: `${S}/pc-3-full.png` })
    crop('pc-3', await leftBox())
    await context.close()

    // ---- 小さくしたあとの道具（案1）：「元の大きさ」 ----
    {
      const { page, context, ready } = await open(browser, false)
      await apply(page, ready, count, 0.75)
      await page.evaluate((i) => window.__editor.goToPage(i, 'none'), await page.evaluate(() => window.__editor.pageOfBlock('f4')))
      await ready()
      await sleep(400)
      await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f4' }))
      await sleep(800)
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const anchor = [...document.querySelectorAll('.palette .group.ctx .tb')].find((b) => b.textContent.includes('トリミング'))
          const b = toolButton('元の大きさ', icon, 'この図を、元の大きさ（長い辺 8cm）に戻す')
          b.classList.add('v141-tool', 'v141-new')
          anchor.after(b)
          document.activeElement?.blur?.()
        },
        toolButton.toString(),
        BIG_ICON,
      )
      await sleep(300)
      const box = await page.evaluate(() => {
        const pal = document.querySelector('.palette').getBoundingClientRect()
        const fig = document.querySelector('.page-viewport.front figure[data-figure-id="f4"]').getBoundingClientRect()
        const paper = document.querySelector('.page-viewport.front figure[data-figure-id="f4"]').closest('[data-vivliostyle-page-container]').getBoundingClientRect()
        const top = Math.max(0, Math.min(pal.top, fig.top - 380))
        const bottom = Math.min(window.innerHeight, Math.max(pal.bottom, fig.bottom + 40))
        return { x: Math.max(0, pal.left - 12) * 2, y: top * 2, width: (paper.right + 12 - Math.max(0, pal.left - 12)) * 2, height: (bottom - top) * 2 }
      })
      await page.screenshot({ path: `${S}/pc-1-after-full.png` })
      crop('pc-1-after', box)
      await context.close()
    }

    // ---- スマホ（案1）：図の道具の「写真」の中に「小さく」 ----
    {
      const { page, context, ready } = await open(browser, true)
      await apply(page, ready, count, 1)
      await page.evaluate((i) => window.__editor.goToPage(i, 'none'), await page.evaluate(() => window.__editor.pageOfBlock('f4')))
      await ready()
      await sleep(400)
      await page.evaluate(() => window.__editor.select({ kind: 'figure', id: 'f4' }))
      await sleep(900)
      await page.evaluate(() => document.querySelector('.fig-photo > .tb').click())
      await sleep(500)
      await page.evaluate(
        (fn, icon) => {
          const toolButton = new Function(`return (${fn})`)()
          const menu = document.querySelector('.fig-photo-menu')
          const b = toolButton('小さく', icon, 'この図を小さくする')
          b.classList.add('v141-new')
          menu.append(b)
          document.activeElement?.blur?.()
        },
        toolButton.toString(),
        SMALL_ICON,
      )
      await sleep(400)
      await page.screenshot({ path: `${S}/phone.png` })
      await context.close()
    }
  })
} finally {
  server.close()
}
if (!process.env.COMPOSE_ONLY) writeFileSync(`${S}/sizes.json`, JSON.stringify({ count, ...sizes }, null, 2))
console.log('done')

// 一覧の1枚にまとめる（空いた所の印は、測った位置から：紙の高さ 297mm に対する割合）
const sz = JSON.parse(readFileSync(`${S}/sizes.json`, 'utf8'))
const gapTop = (sz.now.p7Bottom / 297) * 100 + 0.6
const gapBottom = (272 / 297) * 100
const gapCm = Math.round((272 - sz.now.p7Bottom) / 10)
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
    .c4{grid-template-columns:repeat(4,1fr)} .c3{grid-template-columns:repeat(3,1fr)} .c2{grid-template-columns:1fr 1fr}
    .pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}
    figure.rec{border:2px solid #2f4a7a}
    figcaption{font-size:15px;font-weight:bold;margin-bottom:8px}
    figcaption small{display:block;font-weight:normal;font-size:13px;color:#555;margin-top:2px;line-height:1.6}
    figure img{width:100%;display:block;border-radius:3px}
    .sheet{position:relative;border:1px solid #e2e0da}
    .gap{position:absolute;left:12%;right:12%;top:${gapTop}%;bottom:${100 - gapBottom}%;border:2px dashed #d2407a;border-radius:4px;background:rgba(210,64,122,.06);display:flex;align-items:center;justify-content:center;color:#b0305f;font-weight:bold;font-size:14px}
    .tag{font-size:13px;color:#555;text-align:center;margin-top:4px}
    ul{margin:8px 0 0;padding-left:1.2em;font-size:14px;line-height:1.7;color:#333}
    li.minus{color:#7a4a00}
    .note{font-size:14px;color:#444;margin:10px 0 0;line-height:1.7}
    </style>
    <h1>v141　本文の図を、学生が小さくできるようにする（見本）</h1>
    <p class="lead">中見出しの最後の縦長の図が、ページの下に入りきらずに次のページへ回り、ページの下に空白が残る場面です。<br>
    図を小さくすると、そのページの下に収まり、空白がなくなります。押した図だけが変わるので、ほかの学生の原稿のページ割りは変わりません。</p>
    <h2>1. 紙面：今と、小さくしたあと（長い辺 8cm → 6cm）</h2>
    <div class="row c2">
      <figure><figcaption>今<small>図3が入りきらずに次のページの上へ回り、4ページの下に約${gapCm}cmの空白が残る</small></figcaption>
        <div class="pair"><div><div class="sheet"><img src="${img('now-1')}"><div class="gap">空白（約${gapCm}cm）</div></div><div class="tag">4ページ</div></div><div><div class="sheet"><img src="${img('now-2')}"></div><div class="tag">5ページ</div></div></div></figure>
      <figure class="rec"><figcaption>図3を小さくしたあと<small>4ページの下に収まり、5ページは次の中見出しから始まる</small></figcaption>
        <div class="pair"><div><div class="sheet"><img src="${img('small-1')}"></div><div class="tag">4ページ</div></div><div><div class="sheet"><img src="${img('small-2')}"></div><div class="tag">5ページ</div></div></div></figure>
    </div>
    <h2>2. 大きさの選び方（パソコン：図を選ぶと出る、左の道具）</h2>
    <div class="row c3">
      <figure class="rec"><figcaption>案1　「小さく」を押す（おすすめ）<small>押すと長い辺が 8cm → 6cm。もう一度押すと元に戻る</small></figcaption><img src="${img('pc-1')}">
        <ul><li>ボタン1つで、いちばん分かりやすい</li><li>6cm でも少し入らないときは、今の仕組みで自動でもう少し縮めて入れる（5cm ほどまで）</li><li class="minus">空きがページの4分の1より狭いと入らない（それより小さい図は、細部が見えにくい）</li></ul></figure>
      <figure><figcaption>案2　「大きさ」で3つから選ぶ<small>ふつう 8cm／小さめ 6.5cm／もっと小さく 5cm</small></figcaption><img src="${img('pc-2')}">
        <ul><li>空きに合わせて、大きさを選べる</li><li class="minus">どれなら入るかは、選んでみないと分からない</li><li class="minus">押してから、もう一度選ぶ（1手増える）</li></ul></figure>
      <figure><figcaption>案3　「前のページに収める」を押す<small>図が入りきらずに次のページへ回ったときだけ出るボタン</small></figcaption><img src="${img('pc-3')}">
        <ul><li>入るところまで、自動で小さくする（半分の大きさまで。この見本では約${(sz.fit.figH / 10).toFixed(1)}cm）</li><li class="minus">文を書き足すと、図の大きさが勝手に変わる</li><li class="minus">ボタンが出たり消えたりする</li></ul></figure>
    </div>
    <h2>3. 案1の、押したあとと、スマホ</h2>
    <div class="row c2">
      <figure><figcaption>押したあと（パソコン）<small>図3が4ページの下に入り、ボタンは「元の大きさ」に変わる</small></figcaption><img src="${img('pc-1-after')}"></figure>
      <figure><figcaption>スマホ<small>図の道具の「写真」の中に「小さく」（差し替え・トリミングと同じ所）</small></figcaption><img src="${img('phone')}" style="max-width:380px;margin:0 auto"></figure>
    </div>
    <p class="note">・横に並べた2枚の図は、2枚まとめて小さくなります（並んだ図の大きさのつり合いは、そのまま）。<br>
    ・小さくした図は、PDF でも同じ大きさです。何も押さなければ、今までどおりの大きさです。</p>`,
    { waitUntil: 'load' },
  )
  await sleep(500)
  await page.screenshot({ path: `${OUT}/v141-figure-size.png`, fullPage: true })
})
console.log(`${OUT}/v141-figure-size.png`)
