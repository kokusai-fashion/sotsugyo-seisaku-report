import { numbering, type Numbering } from '../editor/reportOps'
import type { Report } from '../model/types'
import { REF_CLOSE, REF_OPEN, textsOf, type PdfText } from './pdfTexts'

/**
 * 直したところに色を付ける PDF（確かめ用。プロデューサー・ジャーナリストコースの先生の依頼から。依頼者の選択 2026-12-15 mockups/v144 ②・色は イ 赤字＋下線）。
 * 前に「すべてのページ」で作った PDF のときの文（pdf/pdfTexts.ts）と今の文を比べ、書き換えた所・書き足した所を赤い字と下線に、
 * 消した所に小さな赤い印を付け、その行の左の余白に赤い線を引く。
 *
 * 色は、PDF にする紙面の複製（pdf/pagesToPdf.ts の decorate）にだけ付ける：画面の紙面・原稿には付かない。
 * 字は、包むだけ（字の大きさ・幅は変えない）なので、行の折り返しとページの組み方は変わらない。
 * 比べる文は、図表の番号を今の番号にそろえてから比べる（図が増えて番号が変わっただけの所には、色を付けない）。
 * 写真を入れ替えた所・図や表を足した所の写真には、色は付かない（覚えているのは文だけ）
 */

/** 色（見本 v144 の赤。白黒で印刷すると、下線と余白の線・印で分かる） */
export const MARK_RED = '#d0021b'

/** ひとつの書ける所の、直したところ（位置は、紙面の文字の位置。図表の参照は「（図1）」の字で数える） */
export interface BlockChange {
  /** 色を付ける範囲（終わりは含まない。Infinity は文の終わりまで） */
  spans: [number, number][]
  /** 消した所（その字の前に印。文の長さ以上なら、文の終わりに） */
  cuts: number[]
}

export interface Changes {
  /** 書ける所の ID（段落・見出し・図表の名前・表のマス・表紙の欄：data-block-id。引用・参考文献：data-ref-id）→ 直したところ */
  blocks: Map<string, BlockChange>
}

/** 文の終わりまで（文献は、紙面の1行をまるごと） */
const WHOLE: [number, number][] = [[0, Infinity]]
/** 直したところの間の、変わっていない字がこれ以下なら、つなげて1つにする（「赤」「く」のように、細かく切れないように） */
const JOIN_GAP = 2
/** 間の変わっていない字がこれ以下で、両どなりの直したところの半分以下なら、それもつなげる */
const JOIN_SHORT = 4
/** 文の中で、直したところがこれより多ければ、文ごと色を付ける（ほとんど書き直した文） */
const MOSTLY = 0.6
/** 比べる字の数の積がこれより大きいとき（長い文を広く書き直した）は、細かく比べず、変わった所をまとめて1つにする */
const MAX_CELLS = 400_000

/** 覚えた文（図表の参照は印と ID）を、今の番号の紙面の字にする（参照の先がもうなければ「図?」：紙面と同じ） */
export function displayText(stored: string, num: Numbering): string {
  if (!stored.includes(REF_OPEN)) return stored
  return stored.replace(new RegExp(`${REF_OPEN}(\\(?)([^${REF_CLOSE}]*)${REF_CLOSE}`, 'g'), (_, paren: string, id: string) => {
    const label = `${num.tableIds.has(id) ? '表' : '図'}${num.numbers.get(id) ?? '?'}`
    return paren ? `（${label}）` : label
  })
}

interface Region {
  /** 今の文の中の位置 */
  at: number
  /** 今の文で増えた字の数（色を付ける） */
  added: number
  /** 前の文から消えた字の数 */
  removed: number
}

/** 前の文と今の文の、変わった所（字ごとに比べる：最長共通部分列） */
function regions(before: string, after: string): Region[] {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  const a = before.slice(head, before.length - tail)
  const b = after.slice(head, after.length - tail)
  if (!a.length && !b.length) return []
  if (!a.length || !b.length || a.length * b.length > MAX_CELLS) return [{ at: head, added: b.length, removed: a.length }]
  // lcs[i][j]：a の i 字目から・b の j 字目からの、共通部分列の長さ
  const n = a.length
  const m = b.length
  const lcs = new Uint32Array((n + 1) * (m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i * (m + 1) + j] = a[i] === b[j] ? lcs[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1])
  const found: Region[] = []
  let current: Region | null = null
  const open = (j: number) => (current ??= { at: head + j, added: 0, removed: 0 })
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      if (current) found.push(current)
      current = null
      i++
      j++
    } else if (j < m && (i >= n || lcs[i * (m + 1) + j + 1] >= lcs[(i + 1) * (m + 1) + j])) {
      open(j).added++
      j++
    } else {
      open(j).removed++
      i++
    }
  }
  if (current) found.push(current)
  return found
}

/**
 * 細かく切れた直したところを、つなげる：間の変わっていない字が JOIN_GAP 以下か、JOIN_SHORT 以下で両どなりの直したところの半分以下のとき
 * （「の」「を」などが、たまたま前の文と同じ所に残って、書き直した文がまだらにならないように）
 */
function joinRegions(list: Region[]): Region[] {
  const size = (r: Region) => r.added + r.removed
  const out: Region[] = []
  for (const r of list) {
    const prev = out[out.length - 1]
    const gap = prev ? r.at - (prev.at + prev.added) : Infinity
    if (prev && (gap <= JOIN_GAP || (gap <= JOIN_SHORT && gap * 2 <= Math.min(size(prev), size(r))))) {
      out[out.length - 1] = { at: prev.at, added: r.at + r.added - prev.at, removed: prev.removed + gap + r.removed }
    } else out.push({ ...r })
  }
  return out
}

/** 前の文から今の文への、直したところ（同じなら null） */
export function diffText(before: string, after: string): BlockChange | null {
  if (before === after) return null
  const joined = joinRegions(regions(before, after))
  if (!joined.length) return null
  const added = joined.reduce((n, r) => n + r.added, 0)
  if (after.length && added > after.length * MOSTLY) return { spans: [[0, after.length]], cuts: [] }
  const spans: [number, number][] = []
  const cuts: number[] = []
  for (const r of joined) {
    if (r.added) spans.push([r.at, r.at + r.added])
    else cuts.push(r.at)
  }
  return { spans, cuts }
}

/**
 * 前の PDF のときの文（before）から今の原稿（report）への、直したところ。
 * 新しい書ける所（足した段落・見出しなど）は、まるごと色。なくなった書ける所（消した段落など）は、すぐあとに残っている書ける所の初めに印
 * （あとになければ、すぐ前の書ける所の終わりに）
 */
export function findChanges(before: PdfText, report: Report): Changes {
  const num = numbering(report)
  const now = textsOf(report)
  const refIds = new Set(report.references.map((r) => r.id))
  const blocks = new Map<string, BlockChange>()
  for (const [id, text] of Object.entries(now)) {
    const old = before.texts[id]
    if (old === undefined) {
      if (text) blocks.set(id, { spans: WHOLE, cuts: [] })
      continue
    }
    if (refIds.has(id)) {
      if (old !== text) blocks.set(id, { spans: WHOLE, cuts: [] })
      continue
    }
    const change = diffText(displayText(old, num), displayText(text, num))
    if (change) blocks.set(id, change)
  }
  // なくなった書ける所（前の順で、すぐあと・すぐ前に残っているもの）
  const order = Object.keys(before.texts)
  order.forEach((id, k) => {
    if (id in now || !before.texts[id]) return
    const next = order.slice(k + 1).find((o) => o in now)
    const prev = [...order.slice(0, k)].reverse().find((o) => o in now)
    const target = next ?? prev
    if (!target) return
    const at = next ? 0 : Infinity
    const change = blocks.get(target) ?? { spans: [], cuts: [] }
    if (change.spans.some(([s]) => s === 0 && at === 0) || change.cuts.includes(at)) return
    blocks.set(target, { spans: change.spans, cuts: [...change.cuts, at] })
  })
  return { blocks }
}

// ---- 紙面に置く ----

/** 書ける所の要素（data-block-id・文献の data-ref-id） */
const SELECTOR = '[data-block-id],[data-ref-id]'

/** ページの中の、1つの書ける所の要素に付ける色と印（位置は、その要素の中の字の位置） */
export interface FragmentMark {
  /** ページの中で何番目の書ける所の要素か（SELECTOR の順。複製でも同じ順） */
  index: number
  spans: [number, number][]
  cuts: number[]
}

export interface MarkPlan {
  /** ページ → そのページに付ける色と印 */
  pages: Map<HTMLElement, FragmentMark[]>
  /** 直したところの数（紙面に出る分。色を付けた所と、消した所。ページをまたいでも1つ） */
  count: number
}

function textNodes(el: Element): Text[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  return nodes
}
const textLength = (el: Element) => textNodes(el).reduce((n, t) => n + t.length, 0)
const idOf = (el: HTMLElement) => el.dataset.blockId ?? el.dataset.refId ?? ''

/**
 * どのページの、どの書ける所に、色と印を付けるか。pages：組んだ紙面の全部のページ（順に。段落がページをまたぐと、
 * 同じ ID の要素が続くページにもあるので、前のページの字の数を数えて、位置を合わせる）
 */
export function planMarks(pages: HTMLElement[], changes: Changes): MarkPlan {
  const plan = new Map<HTMLElement, FragmentMark[]>()
  const before = new Map<string, number>()
  const last = new Map<string, { page: HTMLElement; mark: FragmentMark; length: number; end: number }>()
  const placed = new Set<string>()
  const put = (page: HTMLElement, mark: FragmentMark) => {
    const list = plan.get(page) ?? []
    if (!list.includes(mark)) list.push(mark)
    plan.set(page, list)
  }
  for (const page of pages) {
    page.querySelectorAll<HTMLElement>(SELECTOR).forEach((el, index) => {
      const id = idOf(el)
      const change = changes.blocks.get(id)
      if (!change) return
      const length = textLength(el)
      const base = before.get(id) ?? 0
      before.set(id, base + length)
      if (!length) return
      const spans = change.spans.flatMap(([s, e]): [number, number][] => {
        const from = Math.max(s, base) - base
        const to = Math.min(e, base + length) - base
        return from < to ? [[from, to]] : []
      })
      const cuts = change.cuts.filter((c) => c >= base && c < base + length).map((c) => c - base)
      const mark: FragmentMark = { index, spans, cuts }
      last.set(id, { page, mark, length, end: base + length })
      if (spans.length || cuts.length) {
        put(page, mark)
        placed.add(id)
      }
    })
  }
  // 文の終わりで消した所：その書ける所の、最後の要素の終わりに
  for (const [id, change] of changes.blocks) {
    const end = last.get(id)
    if (!end || !change.cuts.some((c) => c >= end.end)) continue
    end.mark.cuts.push(end.length)
    put(end.page, end.mark)
    placed.add(id)
  }
  let count = 0
  for (const id of placed) {
    const change = changes.blocks.get(id)!
    count += change.spans.length + change.cuts.length
  }
  return { pages: plan, count }
}

/** 色と印の付くページ（pages の中の番号） */
export function markedPages(pages: HTMLElement[], plan: MarkPlan): number[] {
  return pages.flatMap((p, i) => (plan.pages.get(p)?.length ? [i] : []))
}

/** 色を付けた字の包み（赤い字・赤い下線。見本 v144 イ） */
const MARK_STYLE = `color:${MARK_RED} !important;-webkit-text-fill-color:${MARK_RED} !important;text-decoration:underline solid ${MARK_RED} !important;text-decoration-thickness:1.5px !important;text-underline-offset:3px !important;text-decoration-skip-ink:none !important`

/** 字の位置 at の、すぐ前（文の終わりなら、最後の字のうしろ）の、紙面の上の位置 */
function caretAt(nodes: Text[], at: number): { x: number; top: number; height: number } | null {
  let offset = 0
  const total = nodes.reduce((n, t) => n + t.length, 0)
  if (!total) return null
  const target = Math.min(at, total - 1)
  for (const node of nodes) {
    if (target < offset + node.length) {
      const range = document.createRange()
      range.setStart(node, target - offset)
      range.setEnd(node, target - offset + 1)
      const r = range.getBoundingClientRect()
      return { x: at >= total ? r.right : r.left, top: r.top, height: r.height }
    }
    offset += node.length
  }
  return null
}

/** 字の範囲を包む（テキストノードごと。うしろから包むと、前の位置がずれない） */
function wrapSpans(nodes: Text[], spans: [number, number][]): HTMLElement[] {
  const pieces: { node: Text; from: number; to: number }[] = []
  let offset = 0
  for (const node of nodes) {
    for (const [s, e] of spans) {
      const from = Math.max(s, offset) - offset
      const to = Math.min(e, offset + node.length) - offset
      if (from < to) pieces.push({ node, from, to })
    }
    offset += node.length
  }
  const wrappers: HTMLElement[] = []
  for (const { node, from, to } of pieces.reverse()) {
    const middle = node.splitText(from)
    middle.splitText(to - from)
    const span = document.createElement('span')
    span.className = 'change-mark'
    span.style.cssText = MARK_STYLE
    middle.replaceWith(span)
    span.append(middle)
    wrappers.push(span)
  }
  return wrappers
}

/** 紙面の上に置く印（複製の左上からの位置） */
function overlay(style: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'change-mark-overlay'
  el.style.cssText = `position:absolute;z-index:9;pointer-events:none;box-sizing:content-box;${style}`
  return el
}


/**
 * PDF にするページの複製（clone）に、色と印を置く（pdf/pagesToPdf.ts の decorate から。複製は、置いて組み上がったあと）。
 * 字は包むだけ。消した所の印と余白の線は、紙面の上に重ねて置く（字の並びを変えない）
 */
export function drawMarks(clone: HTMLElement, marks: FragmentMark[] | undefined): void {
  if (!marks?.length) return
  const elements = clone.querySelectorAll<HTMLElement>(SELECTOR)
  const box = clone.getBoundingClientRect()
  // 本文の左の端（段落の左。段落のないページ＝表紙などは、その書ける所の左）。余白の線は、左の余白のまん中に引く（見本 v144）
  const paragraphLefts = [...clone.querySelectorAll('p[data-block-id]')].map((p) => p.getBoundingClientRect().left).filter((x) => x > box.left)
  const bodyLeft = paragraphLefts.length ? Math.min(...paragraphLefts) : null
  const lines = new Map<number, { top: number; bottom: number; left: number }>()
  const addLine = (top: number, bottom: number, left: number) => {
    const key = Math.round(top / 4)
    const had = lines.get(key)
    lines.set(key, had ? { top: Math.min(had.top, top), bottom: Math.max(had.bottom, bottom), left: Math.min(had.left, left) } : { top, bottom, left })
  }
  const pieces: HTMLElement[] = []
  for (const mark of marks) {
    const el = elements[mark.index]
    if (!el) continue
    const column = bodyLeft ?? el.getBoundingClientRect().left
    const nodes = textNodes(el)
    // 消した所は、包む前に測る（包んでも位置は変わらないが、字の位置で数えるため）
    const carets = mark.cuts.map((c) => caretAt(nodes, c)).filter((c): c is NonNullable<typeof c> => !!c)
    for (const w of wrapSpans(nodes, mark.spans)) for (const r of w.getClientRects()) if (r.width > 0) addLine(r.top, r.bottom, column)
    for (const c of carets) {
      const x = c.x - box.left
      const top = c.top - box.top
      // 縦の線（字の高さより少し長く）と、上の小さな三角
      pieces.push(overlay(`left:${x - 1}px;top:${top - c.height * 0.15}px;width:0;height:${c.height * 1.25}px;border-left:2px solid ${MARK_RED}`))
      pieces.push(overlay(`left:${x - 4.5}px;top:${top - c.height * 0.45}px;width:0;height:0;border:4.5px solid transparent;border-top:6px solid ${MARK_RED};border-bottom:0`))
      addLine(c.top, c.top + c.height, column)
    }
  }
  for (const { top, bottom, left } of lines.values()) {
    const x = Math.max(4, (left - box.left) / 2 - 1)
    pieces.push(overlay(`left:${x}px;top:${top - box.top}px;width:2.5px;height:${bottom - top}px;background:${MARK_RED}`))
  }
  clone.append(...pieces)
}
