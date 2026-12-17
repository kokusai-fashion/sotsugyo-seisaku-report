import { migrateReport } from '../model/migrate'
import { usedImageIds, type StoredImage } from '../model/storage'
import type { Report } from '../model/types'

/**
 * 原稿の写し（依頼者の選択 2026-12-08 mockups/v137）。先生が管理ページの点検表の「原稿」から、学生の原稿を見るだけで開き、
 * PDF の崩れの理由（見出しのすぐ下の改ページなど）を確かめるためのもの。
 * - 学生が PDF を作るたびに、PDF の控えと一緒に送る（いちばん新しいものだけ。学生の画面には何も出さない：PDF の控えと同じ）
 * - 写しがまだない学生（この仕組みの前に PDF を作った）は、次にツールを開いたときに1回だけ送る（kind: 'open'）
 * - ページを選んだ・色を付けた確かめ用の PDF を作ったときも、写しだけを送る（kind: 'check'。PDF の控えは送らない。点検表の「最新 PDF」は
 *   すべてのページで作った最後の PDF のまま。抄録のページだけを PDF にして出した学生の抄録が、先生の側に見えなかった：依頼者の選択 2026-12-17）
 * - 写真は送らない。写真の大きさ（画素）だけを送り、見るときは同じ大きさの灰色の枠にする（ページの割り付けは PDF と同じになる）
 */

/** 写しの形の版 */
export const DRAFT_COPY_VERSION = 1
/** 写しの文字数の上限（窓口の上限と同じ。ふつうは数十 KB。超えたら送らない） */
export const DRAFT_COPY_MAX_CHARS = 3_000_000

/** いつの写しか：PDF を作ったとき・開いたとき（写しのない学生が、次に開いたときに1回）・確かめ用の PDF を作ったとき */
export type DraftCopyKind = 'pdf' | 'open' | 'check'

/** 写真の大きさ（画素） */
export interface DraftImageSize {
  id: string
  w: number
  h: number
}

export interface DraftCopy {
  v: typeof DRAFT_COPY_VERSION
  kind: DraftCopyKind
  /** 写しを作った日時（ISO） */
  at: string
  report: Report
  images: DraftImageSize[]
}

/** 原稿と、この端末にある写真から、写しを作る（原稿に使っていない写真は入れない。この端末にまだない写真は、見るときに 4:3 の枠） */
export function draftCopyOf(report: Report, images: Pick<StoredImage, 'id' | 'widthPx' | 'heightPx'>[], kind: DraftCopyKind, at = new Date()): DraftCopy {
  const used = new Set(usedImageIds(report))
  return {
    v: DRAFT_COPY_VERSION,
    kind,
    at: at.toISOString(),
    report,
    images: images.filter((img) => used.has(img.id) && img.widthPx > 0 && img.heightPx > 0).map((img) => ({ id: img.id, w: Math.round(img.widthPx), h: Math.round(img.heightPx) })),
  }
}

/** 送る文字（JSON）。上限を超えたら null（送らない） */
export function draftCopyText(copy: DraftCopy): string | null {
  const text = JSON.stringify(copy)
  return text.length <= DRAFT_COPY_MAX_CHARS ? text : null
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const IMAGE_ID = /^[\w-]{1,64}$/
/** 写真の大きさの上限（画素。取り込むときの上限より大きめ） */
const MAX_PX = 10000

/** 受け取った写しの形を確かめる（文字・中身のどちらでも。崩れていたら null） */
export function readDraftCopy(raw: unknown): DraftCopy | null {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!isObj(value) || value.v !== DRAFT_COPY_VERSION || (value.kind !== 'pdf' && value.kind !== 'open' && value.kind !== 'check') || typeof value.at !== 'string' || isNaN(Date.parse(value.at)) || !Array.isArray(value.images)) return null
  const images: DraftImageSize[] = []
  for (const img of value.images) {
    if (!isObj(img) || typeof img.id !== 'string' || !IMAGE_ID.test(img.id)) return null
    const w = Number(img.w)
    const h = Number(img.h)
    if (!(w >= 1 && w <= MAX_PX && h >= 1 && h <= MAX_PX)) return null
    images.push({ id: img.id, w: Math.round(w), h: Math.round(h) })
  }
  try {
    return { v: DRAFT_COPY_VERSION, kind: value.kind, at: new Date(value.at).toISOString(), report: migrateReport(value.report), images }
  } catch {
    return null
  }
}
