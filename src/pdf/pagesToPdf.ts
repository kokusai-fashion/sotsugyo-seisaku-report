import { collectUsedText, documentFontFiles, FontCache, pickFontFiles } from './fontCss'

/**
 * 組版した紙面の各ページを画像にして、A4 の PDF（Blob）にまとめる。
 * 印刷の画面（「PDF に保存」）を通さずに、ツールの手元で PDF を作るためのもの（学生が書き出した PDF の控えを先生のドライブに送るのに使う）。
 * 文字は画像になるので、PDF の中の文字は選べない（先生が読めればよい控え用）。
 *
 * 印刷と同じ中身にする（index.css の @media print と同じこと）：
 * - 紙面のページを複製し、画面の CSS が効かない場所に原寸で置いて撮る。入力欄の仮の文字・選んだ印・指摘の下線・ページの影などは、
 *   画面の CSS（.page-viewport の中だけに効く）か紙面の外の部品なので、複製には出ない。画面では紙面を縮小して表示しているが、複製は縮小しない
 * - 抄録を書き始める前の抄録のページ（.print-skip）は入れない。抄録の欄の案内とボタン（.abstract-lock）は消す
 *
 * 画像にする部品は modern-screenshot：複製を SVG に入れて、ブラウザ自身に描かせる（字の位置・字間・行が印刷とそろう）。
 * 試作では html-to-image（字間が崩れて行の折り返しがずれた）・html2canvas（字が少し下にずれ、作品写真の切り抜きが効かず、遅い）とも比べた。
 * PDF にまとめる部品は jsPDF。どちらも、使うときに読み込む（ふだんのツールの読み込みを重くしない）。
 * iPhone の Safari でメモリが足りなくならないよう、1ページずつ画像にして JPEG にし、画像の作業領域はすぐ解放する。
 */

export interface PagesToPdfOptions {
  /** 画像の細かさ（1インチあたりの点の数）。200 で A4 が 1654×2339 点 */
  dpi?: number
  /** JPEG の画質（0〜1） */
  quality?: number
  /** PDF の題（ファイルの情報に入る） */
  title?: string
  /** PDF の主題（ファイルの情報に入る。最終提出の許可のあとの提出用 PDF に、許可の日付と先生を残す） */
  subject?: string
  /** 1ページ画像にするたびに呼ぶ（進み具合の表示や、縮小画像を作るのに使う。canvas は、この後すぐ解放する） */
  onPage?: (page: CapturedPage) => void | Promise<void>
  /** やめる（ページとページの間で止める。止めたら、signal の理由を投げる） */
  signal?: AbortSignal
  /**
   * 撮る前に、ページの複製に書き足す（clone：置いて組み上がった複製。page：もとのページ）。
   * 直したところの色と印（pdf/changeMarks.ts の drawMarks）を、画面の紙面を変えずに、PDF にだけ付ける
   */
  decorate?: (clone: HTMLElement, page: HTMLElement) => void
}

export interface CapturedPage {
  /** 何ページ目か（0 から。PDF に入れるページだけで数える） */
  index: number
  total: number
  canvas: HTMLCanvasElement
  /** JPEG の大きさ（バイト） */
  bytes: number
  /** このページにかかった時間（ミリ秒） */
  ms: number
}

/** 画像にする時間の内訳（ミリ秒。全ページの合計）：複製を置く・書体を用意する・SVG にする・描く・JPEG にする */
export interface Steps {
  clone: number
  fonts: number
  svg: number
  draw: number
  jpeg: number
}

export interface PagesToPdfResult {
  blob: Blob
  pageCount: number
  /** 1ページの画像の大きさ（点） */
  widthPx: number
  heightPx: number
  /** かかった時間（ミリ秒）：部品の読み込み・画像にする・PDF にまとめる・合計 */
  ms: { load: number; capture: number; assemble: number; total: number }
  steps: Steps
  /** 各ページの JPEG の大きさ（バイト） */
  pageBytes: number[]
  /** 待つ時間の上限まで描き直しても、写真の所が無地のままだったページ（何ページ目か（1から）と、その写真の数。Safari・Firefox だけ調べる） */
  blankPhotos: { page: number; count: number }[]
}

/**
 * 画像の細かさと JPEG の画質。試作では、読みやすさと大きさの釣り合いから 150dpi・画質80 にしたが、
 * 紙に印刷すると文字の縁がぼやけ、まわりに灰色の粒が出るという学生の声（2026年12月8日）から、200dpi・画質90 に上げた
 * （PDF の大きさは約2倍。21ページの見本で約9MB。提出フォームの上限 100MB・先生のフォルダの控えの上限 40MB に収まる）
 */
export const DEFAULT_DPI = 200
export const DEFAULT_QUALITY = 0.9

/**
 * iPhone・iPad では、前の 150dpi・画質80 のまま（exportPdf.ts の pdfSettings）。Safari の1つのページが使えるメモリが小さく、
 * 上限を超えるとページが読み込み直されて、作りかけの PDF が消える。200dpi は計算では余裕があるが、実機で試せていないため（依頼者の選択）
 */
export const APPLE_MOBILE_DPI = 150
export const APPLE_MOBILE_QUALITY = 0.8

/** CSS の 1px ＝ 1/96 インチ */
const CSS_DPI = 96
/** A4 の大きさ（PDF の単位 pt ＝ 1/72 インチ） */
const A4_PT = { width: (210 / 25.4) * 72, height: (297 / 25.4) * 72 }

/** 画面でページに付けるクラス（ページ送りの動き・表示中・選んだ印・指摘の印・PDF に入れない印） */
const SCREEN_CLASSES = ['is-current', 'is-under', 'is-under-current', 'turn-out', 'turn-in', 'fade-out', 'fade-in', 'sp-lift', 'sp-drop', 'print-skip', 'is-selected', 'has-issue']

/**
 * 組版エンジンが紙面の外側の要素に置く CSS の変数（--viv-layoutUnitAdj など）。紙面の文字の大きさなどは
 * 「calc(48pt - var(--viv-layoutUnitAdj))」のように、この変数を使って書かれているので、複製にも写す（写さないと文字の大きさが崩れる）
 */
const KNOWN_VARIABLES = ['--viv-layoutUnitAdj', '--viv-outputScale']

/**
 * Safari・Firefox は、SVG の中の画像や書体を読み込み終える前に描いてしまうことがある。
 * 描き直して、写真の所に絵が入り、絵が変わらなくなるまで待つ（描き直す間と、1ページで待つ時間の上限）。
 * 前は「続けて2回同じ絵なら終わり」だけで、写真の読み込みが遅いと、途中でやめて写真の抜けた PDF になった
 * （Mac の Safari で、写真が何枚も消えた：届いた声 1213-001）
 */
const REDRAW_WAIT_MS = 120
const REDRAW_MAX_MS = 4000
const needsRedraw = () => (navigator.vendor ?? '').startsWith('Apple') || /Firefox\//.test(navigator.userAgent)

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * iPhone・iPad の Safari の「文字の自動拡大」を止める CSS（text-size-adjust：100%）。
 * Safari は、画面より幅の広い所の文字を、読みやすいように勝手に大きくすることがある。複製は原寸（画面より広い）で置くので、
 * 文の多いページだけ字が大きくなって PDF に写った（2026年12月8日、iPhone の学生の声「ページごとに文字が大きくなる」）。
 * ほかのブラウザでは何も変わらない
 */
const NO_TEXT_AUTOSIZE = '-webkit-text-size-adjust:100%;text-size-adjust:100%'

/**
 * 複製を置く場所。まわりの CSS を受け継がない（all: initial）。画面の左上に、見えないように（透明・いちばん奥）置く
 * （撮るときは複製の見た目だけを写すので、置き場所の透明は写らない）。文字の自動拡大は止める（NO_TEXT_AUTOSIZE。中の要素は受け継ぐ）
 */
function makeHost(): HTMLElement {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `all:initial;display:block;position:fixed;left:0;top:0;z-index:-1;opacity:0;pointer-events:none;${NO_TEXT_AUTOSIZE}`
  document.body.append(host)
  return host
}

function engineVariables(page: HTMLElement): [string, string][] {
  const style = getComputedStyle(page)
  const names = new Set(KNOWN_VARIABLES)
  for (let i = 0; i < style.length; i++) if (style[i].startsWith('--viv')) names.add(style[i])
  return [...names].map((name): [string, string] => [name, style.getPropertyValue(name).trim()]).filter(([, value]) => value)
}

/** ページを複製し、印刷と同じ中身にする（画面だけの印を外し、原寸・白地にする）。variables：組版エンジンの CSS の変数 */
function printableClone(page: HTMLElement, variables: [string, string][]): HTMLElement {
  const clone = page.cloneNode(true) as HTMLElement
  for (const [name, value] of variables) clone.style.setProperty(name, value)
  for (const el of [clone, ...clone.querySelectorAll<HTMLElement>(SCREEN_CLASSES.map((c) => `.${c}`).join(','))]) el.classList.remove(...SCREEN_CLASSES)
  for (const el of clone.querySelectorAll('.abstract-lock')) el.remove()
  const fixed: Record<string, string> = {
    position: 'relative',
    left: '0',
    top: '0',
    margin: '0',
    transform: 'none',
    display: 'block',
    animation: 'none',
    'box-shadow': 'none',
    opacity: '1',
    'background-color': '#fff',
    overflow: 'hidden',
    // 文字の自動拡大を止める（makeHost と同じ。SVG の中でも効くように、複製にも書く）
    '-webkit-text-size-adjust': '100%',
    'text-size-adjust': '100%',
  }
  for (const [name, value] of Object.entries(fixed)) clone.style.setProperty(name, value, 'important')
  clone.setAttribute('lang', 'ja')
  return clone
}

/** 1行に収まっている要素の、今の white-space に代わる「折り返さない」値（空白の扱いは変えない） */
const NO_WRAP: Record<string, string> = { normal: 'nowrap', 'pre-line': 'nowrap', 'pre-wrap': 'pre', 'break-spaces': 'pre' }

/**
 * 紙面の複製の中で、文字が1行に収まっている要素を、画像にしても折り返さないようにする（white-space を nowrap・pre に）。
 * 画像にする部品（modern-screenshot）は、要素ごとに画面で測った幅と高さを写して固定する。目次の章の行・図のタイトル・見出しのように
 * 幅が文字ぴったりの要素は、画像の中で文字がわずかでも広くなると（端末によっては、写した幅が数字の丸めで少し縮むことも）、
 * 最後の1字が次の行に落ち、下の行に重なる（2026年12月8日、学生の PDF の目次「Ⅰ．企画・立」「案」・図のタイトル「後」「ろ」）。
 * 1行に収まっているものだけを変えるので、紙面の見た目は変わらない。2行以上の段落は、行の折り返しがそのまま要る
 * （幅がページで決まっているので、こうしたずれは起きない）ので、変えない。複製を置いて組み上がったあとに呼ぶ
 */
export function keepSingleLines(root: HTMLElement): void {
  // 要素ごとに、中の文字の箱の「上端のいちばん下」と「下端のいちばん上」。前のほうが小さければ、どの箱も同じ1行に並んでいる
  const lines = new Map<HTMLElement, { maxTop: number; minBottom: number }>()
  const range = document.createRange()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!/\S/.test(node.nodeValue ?? '')) continue
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    if (!rects.length) continue
    const maxTop = Math.max(...rects.map((r) => r.top))
    const minBottom = Math.min(...rects.map((r) => r.bottom))
    for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
      const seen = lines.get(el)
      if (seen) {
        seen.maxTop = Math.max(seen.maxTop, maxTop)
        seen.minBottom = Math.min(seen.minBottom, minBottom)
      } else {
        lines.set(el, { maxTop, minBottom })
      }
    }
  }
  range.detach()
  for (const [el, { maxTop, minBottom }] of lines) {
    if (maxTop >= minBottom) continue
    const next = NO_WRAP[getComputedStyle(el).whiteSpace]
    if (next) el.style.setProperty('white-space', next)
  }
}

async function imagesReady(root: HTMLElement): Promise<void> {
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('紙面を画像にできませんでした（SVG を読み込めません）'))
    img.src = url
  })
}

/** 絵の大まかな特徴（描き直して変わったかを調べるため。小さく縮めて画素を足し合わせる） */
function fingerprint(canvas: HTMLCanvasElement): string {
  const small = document.createElement('canvas')
  small.width = 48
  small.height = 68
  const ctx = small.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  const data = ctx.getImageData(0, 0, small.width, small.height).data
  let hash = 0
  for (let i = 0; i < data.length; i++) hash = (hash * 31 + data[i]) | 0
  small.width = small.height = 0
  return String(hash)
}

/**
 * 写真（img）の見えている所（複製の左上からの CSS の px）。トリミングなどで、はみ出しを隠している枠の外は除く。小さすぎるものは数えない
 */
export function photoAreas(root: HTMLElement): DOMRect[] {
  const base = root.getBoundingClientRect()
  const areas: DOMRect[] = []
  for (const img of root.querySelectorAll('img')) {
    let { left, top, right, bottom } = img.getBoundingClientRect()
    for (let el = img.parentElement; el; el = el === root ? null : el.parentElement) {
      const style = getComputedStyle(el)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const r = el.getBoundingClientRect()
      left = Math.max(left, r.left)
      top = Math.max(top, r.top)
      right = Math.min(right, r.right)
      bottom = Math.min(bottom, r.bottom)
    }
    if (right - left < 12 || bottom - top < 12) continue
    areas.push(new DOMRect(left - base.left, top - base.top, right - left, bottom - top))
  }
  return areas
}

/**
 * 描いた絵の、写真の所が無地のまま（写真がまだ描かれていない）か。縁（図の枠の線）を避けて内側を小さく縮め、明るさのばらつきで見る。
 * 無地に近い写真（布の見本など）も無地と見えることがあるが、そのときは待つ時間の上限まで描き直すだけ（できる PDF は同じ）
 */
function blankPhotos(canvas: HTMLCanvasElement, areas: DOMRect[], scale: number): number {
  const small = document.createElement('canvas')
  small.width = small.height = 12
  const ctx = small.getContext('2d', { willReadFrequently: true })!
  let blank = 0
  for (const a of areas) {
    const inset = 0.15
    ctx.clearRect(0, 0, 12, 12)
    ctx.drawImage(canvas, (a.x + a.width * inset) * scale, (a.y + a.height * inset) * scale, a.width * (1 - 2 * inset) * scale, a.height * (1 - 2 * inset) * scale, 0, 0, 12, 12)
    const data = ctx.getImageData(0, 0, 12, 12).data
    let sum = 0
    let squares = 0
    for (let i = 0; i < data.length; i += 4) {
      const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      sum += y
      squares += y * y
    }
    const n = data.length / 4
    if (squares / n - (sum / n) ** 2 < 1) blank++
  }
  small.width = small.height = 0
  return blank
}

/**
 * 描き直して、写真の所に絵が入り（blank が 0）、前に描いた絵と変わらなくなるまで待つ。maxMs を過ぎたら、そこでやめる。
 * look：今の絵の特徴と、無地のままの写真の数。結果：描き直した回数と、最後に無地のままだった写真の数
 */
export async function redrawUntilSettled(draw: () => void, look: () => { print: string; blank: number }, waitMs = REDRAW_WAIT_MS, maxMs = REDRAW_MAX_MS): Promise<{ redraws: number; blank: number }> {
  const started = performance.now()
  let before = look()
  let redraws = 0
  while (performance.now() - started < maxMs) {
    await sleep(waitMs)
    draw()
    redraws++
    const after = look()
    if (after.print === before.print && after.blank === 0) return { redraws, blank: 0 }
    before = after
  }
  return { redraws, blank: before.blank }
}

/** SVG（data: URL）を、白地の canvas に描く。areas：写真の見えている所（Safari・Firefox で、描けたかを確かめる） */
async function drawSvg(url: string, width: number, height: number, scale: number, areas: DOMRect[]): Promise<{ canvas: HTMLCanvasElement; blank: number }> {
  const img = await loadImage(url)
  await img.decode().catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  const draw = () => {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  }
  draw()
  let blank = 0
  if (needsRedraw()) ({ blank } = await redrawUntilSettled(draw, () => ({ print: fingerprint(canvas), blank: blankPhotos(canvas, areas, scale) })))
  img.src = ''
  return { canvas, blank }
}

type ShotContext = Awaited<ReturnType<(typeof import('modern-screenshot'))['createContext']>>

/**
 * ページの複製を、SVG を通して canvas に描く。steps に、SVG にする時間と描く時間を足す。
 * modern-screenshot の作業の入れ物（shared.context）は、ページごとに作り直すと、毎回、要素の標準の見た目を調べ直す（隠した iframe を作る）ので、
 * 1回の書き出しの間は使い回し、ページごとに中身（撮る要素・書体・SVG の CSS）だけを入れ替える（長い原稿で 2 割ほど速くなる）
 */
async function rasterize(node: HTMLElement, width: number, height: number, scale: number, fontCss: string, steps: Steps, shared: { context: ShotContext | null }): Promise<{ canvas: HTMLCanvasElement; blank: number }> {
  const started = performance.now()
  const { createContext, domToForeignObjectSvg } = await import('modern-screenshot')
  let context = shared.context
  if (!context) {
    context = shared.context = await createContext(node, { width, height, backgroundColor: '#ffffff', font: { cssText: fontCss } })
  } else {
    context.node = node
    context.font = { cssText: fontCss }
    context.svgStyleElement = document.createElement('style')
    context.svgDefsElement = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    context.svgStyles.clear()
    context.fontFamilies.clear()
    // 前のページの写真（data: URL）を持ち続けないよう、読み込んだものは忘れる
    context.requests.clear()
  }
  const svg = await domToForeignObjectSvg(context)
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
  const drawStarted = performance.now()
  steps.svg += drawStarted - started
  const drawn = await drawSvg(url, width, height, scale, needsRedraw() ? photoAreas(node) : [])
  steps.draw += performance.now() - drawStarted
  return drawn
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を JPEG にできませんでした'))), 'image/jpeg', quality))
}

/**
 * JPEG を A4 のページに1枚ずつ敷いて、PDF にまとめる（jsPDF。JPEG は作り直さずに、そのまま PDF に入れる）。
 * 試作では pdf-lib とも比べた（時間はどちらも 0.1 秒ほど。jsPDF のほうが読み込む量が少なく（圧縮して約130KB・pdf-lib は約210KB）、今も手入れされている）
 */
async function assemble(jpegs: Blob[], title: string, subject?: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  doc.setProperties({ title, creator: '卒業制作報告書ツール', ...(subject ? { subject } : {}) })
  for (const [i, jpeg] of jpegs.entries()) {
    if (i > 0) doc.addPage('a4')
    doc.addImage(new Uint8Array(await jpeg.arrayBuffer()), 'JPEG', 0, 0, A4_PT.width, A4_PT.height, undefined, 'NONE')
  }
  return doc.output('blob')
}

/**
 * 紙面のページ（組版エンジンのページの要素。PageView.pages()）を画像にして、A4 の PDF にする。
 * .print-skip の付いたページは入れない。ページは文書の中に置いたまま渡すこと（表示していなくてもよい）
 */
export async function pagesToPdf(pages: HTMLElement[], options: PagesToPdfOptions = {}): Promise<PagesToPdfResult> {
  const { dpi = DEFAULT_DPI, quality = DEFAULT_QUALITY, title = '', subject, onPage, signal, decorate } = options
  const started = performance.now()
  // 部品を先に読み込んでおく（読み込みの時間を、画像にする時間と分けて測る）
  await Promise.all([import('modern-screenshot'), import('jspdf')])
  const loaded = performance.now()

  const printed = pages.filter((p) => !p.classList.contains('print-skip'))
  // 組版エンジンの CSS の変数は、はじめに読んでおく（書き出しの途中で紙面が組み直されて、ページが文書から外れても困らないように）
  const variables = printed.length ? engineVariables(printed[0]) : []
  const scale = dpi / CSS_DPI
  const fontFiles = documentFontFiles()
  const fonts = new FontCache()
  const host = makeHost()
  const shared: { context: ShotContext | null } = { context: null }
  const steps: Steps = { clone: 0, fonts: 0, svg: 0, draw: 0, jpeg: 0 }
  const jpegs: Blob[] = []
  const blankPages: { page: number; count: number }[] = []
  let widthPx = 0
  let heightPx = 0
  try {
    for (const [index, page] of printed.entries()) {
      signal?.throwIfAborted()
      const pageStarted = performance.now()
      const clone = printableClone(page, variables)
      host.replaceChildren(clone)
      const { width, height } = clone.getBoundingClientRect()
      await imagesReady(clone)
      keepSingleLines(clone)
      decorate?.(clone, page)
      const fontsStarted = performance.now()
      steps.clone += fontsStarted - pageStarted
      const fontCss = await fonts.css(pickFontFiles(fontFiles, collectUsedText(clone)))
      steps.fonts += performance.now() - fontsStarted
      const { canvas, blank } = await rasterize(clone, width, height, scale, fontCss, steps, shared)
      if (blank) blankPages.push({ page: index + 1, count: blank })
      widthPx = canvas.width
      heightPx = canvas.height
      const jpegStarted = performance.now()
      const jpeg = await toJpeg(canvas, quality)
      steps.jpeg += performance.now() - jpegStarted
      jpegs.push(jpeg)
      await onPage?.({ index, total: printed.length, canvas, bytes: jpeg.size, ms: performance.now() - pageStarted })
      // 画像の作業領域を解放する（iPhone の Safari は、canvas のメモリの上限が小さい）
      canvas.width = canvas.height = 0
      host.replaceChildren()
      // 画面が固まらないよう、ページごとに一息つく
      await nextFrame()
    }
  } finally {
    host.remove()
    if (shared.context) (await import('modern-screenshot')).destroyContext(shared.context)
  }
  signal?.throwIfAborted()
  const captured = performance.now()
  const blob = await assemble(jpegs, title, subject)
  const finished = performance.now()
  return {
    blob,
    pageCount: jpegs.length,
    widthPx,
    heightPx,
    ms: { load: loaded - started, capture: captured - loaded, assemble: finished - captured, total: finished - started },
    steps,
    pageBytes: jpegs.map((j) => j.size),
    blankPhotos: blankPages,
  }
}
