import type { PageKind } from '../layout/measure'
import { photoPageName } from '../model/photos'

/**
 * PDF にするページを選ぶ（PDF の窓の「PDF にするページ」。依頼者の選択 2026-12-15 mockups/v143 案D：印刷の画面と同じ選び方）。
 * 番号は紙面の下のページ番号（本文の1ページめが 1。引用・参考文献のページは本文の続きの番号。目次の番号と同じ）。
 * 番号のない表紙・抄録・目次・作品写真は、その言葉で入れる（「目次, 1-2」）。
 * ページを選んで作った PDF は確かめ用（先生のフォルダの控え・自分のドライブには置かない。紙の右上に「確かめ用」の印）。
 */

/** 選んだページ（ページの並びの位置。紙面の順） */
export interface ChosenPages {
  indices: number[]
  /** 窓に出す名前（「本文 1ページ・本文 3ページ」） */
  label: string
  /** ファイルの名前に付ける短い名前（「本文1・3ページ」） */
  tag: string
}

export type PageChoiceResult = { ok: true; pages: ChosenPages } | { ok: false; error: string }

/** 言葉で入れるページ（番号のないページ。引用・参考文献は番号でも入れられる） */
const WORDS: [RegExp, PageKind][] = [
  [/^表紙$/, 'cover'],
  [/^抄録$/, 'abstract'],
  [/^目次$/, 'toc'],
  [/^(作品)?写真$/, 'photos'],
  [/^(引用・?)?(参考)?文献$/, 'references'],
  [/^本文$/, 'body'],
]
const KIND_NAME: Partial<Record<PageKind, string>> = { cover: '表紙', abstract: '抄録', toc: '目次', photos: '作品写真', references: '引用・参考文献', body: '本文' }

/** ページ番号の付くページ（本文と、その続きの引用・参考文献） */
const numbered = (kind: PageKind | undefined) => kind === 'body' || kind === 'references'

/** 紙面の番号（番号の付くページだけ。ほかは 0） */
function paperNumbers(kinds: PageKind[]): number[] {
  let n = 0
  return kinds.map((k) => (numbered(k) ? ++n : 0))
}

/**
 * 打った字をそろえる（全角の数字・区切り・「〜」などを半角に）。「ページ」「頁」は外す（「ー」を「-」にする前に）。
 * 「作品写真 2」「本文 3」の間の空きは詰める（窓に出す名前のまま打ったとき）
 */
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/ページ|頁/g, '')
    .replace(/(写真|本文)\s+(?=\d)/g, '$1')
    .replace(/[〜~ー−‐‑–—―]/g, '-')
    .replace(/[、，,・;；\s]+/g, ',')
}

/**
 * 「ページを指定」の字を、ページの位置にする。
 * kinds：紙面のページの種類（画面の並び）。skipped：PDF に入らないページ（写真のない作品写真・書き始める前の抄録）
 */
export function parsePageChoice(text: string, kinds: PageKind[], skipped: ReadonlySet<number>): PageChoiceResult {
  const tokens = normalize(text).split(',').filter(Boolean)
  if (tokens.length === 0) return { ok: false, error: '' }
  const numbers = paperNumbers(kinds)
  const last = Math.max(0, ...numbers)
  const chosen = new Set<number>()
  for (const token of tokens) {
    const raw = token
    const range = /^(?:本文)?(\d+)[pP]?(?:-(?:本文)?(\d+)[pP]?)?$/.exec(token)
    if (range) {
      let from = Number(range[1])
      let to = range[2] === undefined ? from : Number(range[2])
      if (from > to) [from, to] = [to, from]
      if (from < 1) return { ok: false, error: 'ページの番号は 1 から入れます' }
      if (last === 0) return { ok: false, error: '番号の付いたページ（本文）は、まだありません' }
      if (to > last) return { ok: false, error: `ページの番号は ${last} までです（「${raw}」）` }
      numbers.forEach((n, i) => {
        if (n >= from && n <= to) chosen.add(i)
      })
      continue
    }
    // 「作品写真 2」：作品写真の2ページめ
    const photo = /^(?:作品)?写真(\d+)$/.exec(token)
    if (photo) {
      const photos = kinds.flatMap((k, i) => (k === 'photos' ? [i] : []))
      const i = photos[Number(photo[1]) - 1]
      if (i === undefined || skipped.has(i)) return { ok: false, error: `「${raw}」のページは、PDF に入りません` }
      chosen.add(i)
      continue
    }
    const word = WORDS.find(([re]) => re.test(token))
    if (!word) return { ok: false, error: `「${raw}」は分かりません（番号か、表紙・抄録・目次・作品写真で入れます）` }
    const kind = word[1]
    const at = kinds.flatMap((k, i) => (k === kind && !skipped.has(i) ? [i] : []))
    if (at.length === 0) return { ok: false, error: `${KIND_NAME[kind]}のページは、まだ PDF に入りません` }
    for (const i of at) chosen.add(i)
  }
  const indices = [...chosen].filter((i) => !skipped.has(i)).sort((a, b) => a - b)
  if (indices.length === 0) return { ok: false, error: '選んだページは、PDF に入りません' }
  return { ok: true, pages: describePages(indices, kinds) }
}

/** 選んだページの名前（窓の「→ 本文 1ページ・本文 3ページ」と、ファイルの名前に付ける短い名前） */
export function describePages(indices: number[], kinds: PageKind[]): ChosenPages {
  const numbers = paperNumbers(kinds)
  const photos = kinds.flatMap((k, i) => (k === 'photos' ? [i] : []))
  const labels: string[] = []
  const tags: string[] = []
  // 続いた番号は「本文 1〜3ページ」にまとめる（本文と引用・参考文献は分ける）
  let run: { kind: PageKind; from: number; to: number } | null = null
  const runs: { kind: PageKind; from: number; to: number }[] = []
  const flush = () => {
    if (run) runs.push(run)
    run = null
  }
  const named: string[] = []
  for (const i of indices) {
    const kind = kinds[i]
    if (numbered(kind)) {
      const n = numbers[i]
      if (run && run.kind === kind && run.to === n - 1) run.to = n
      else {
        flush()
        run = { kind, from: n, to: n }
      }
      continue
    }
    flush()
    const name = kind === 'photos' ? photoPageName(photos.indexOf(i), photos.length) : (KIND_NAME[kind] ?? '')
    if (name && !named.includes(name)) {
      named.push(name)
      labels.push(name)
      tags.push(name.replace(/\s/g, ''))
    }
  }
  flush()
  // 番号のページは、言葉のページのあとに、紙面の順で
  const order = (kind: PageKind) => (kind === 'body' ? '本文' : '参考文献')
  for (const kind of ['body', 'references'] as const) {
    const mine = runs.filter((r) => r.kind === kind)
    if (mine.length === 0) continue
    for (const r of mine) labels.push(`${order(kind)} ${r.from === r.to ? r.from : `${r.from}〜${r.to}`}ページ`)
    tags.push(`${order(kind)}${mine.map((r) => (r.from === r.to ? `${r.from}` : `${r.from}-${r.to}`)).join('・')}ページ`)
  }
  // 言葉のページと番号のページを、紙面の順に並べ直す（表紙・抄録・目次は前、作品写真はうしろ）
  const front = (s: string) => /^(表紙|抄録|目次)/.test(s)
  const sortParts = (parts: string[]) => [...parts.filter(front), ...parts.filter((s) => !front(s) && !/^作品写真/.test(s)), ...parts.filter((s) => /^作品写真/.test(s))]
  return { indices, label: sortParts(labels).join('・'), tag: sortParts(tags).join('・') }
}

/** 窓の「→ …」に出す字（ページの数も） */
export function chosenText(pages: ChosenPages): string {
  return `${pages.label}（${pages.indices.length}ページ）`
}
