import type { InlineNode, Report } from '../model/types'

/**
 * 「すべてのページ」で PDF を作ったときの文を覚えておく（直したところに色を付ける PDF の、比べる元。
 * プロデューサー・ジャーナリストコースの先生の依頼から。依頼者の選択 2026-12-15 mockups/v144 ②・色は イ 赤字＋下線）。
 * 色を付ける PDF より先に、覚えるところだけを公開する（依頼者 2026-12-15：色付けができた日から、それまでに作った PDF と比べられるように）。
 *
 * 原稿（原稿.json）には入れない：原稿の書き換えの時刻（updatedAt）は「許可のあとに書き換えた」の知らせ・PDF のエラーの送り直しが使い、
 * 原稿の食い違い（別の端末で書いた原稿）も原稿の中身で見るため。この端末の入れ物（model/storage.ts の saveValue）と、
 * 自分のドライブの「卒業制作報告書」フォルダの別のファイル（drive/driveSync.ts の savePdfTexts）に置く。
 * 学生の画面には何も出さない
 */

/** 1回分：PDF を作った日時と、そのときの文（書ける所の ID → 文） */
export interface PdfText {
  /** ISO 8601 */
  at: string
  texts: Record<string, string>
  /** その PDF のページの数（比べる元を選ぶところに出す。2026-12-15 の初めの版で覚えた分にはない） */
  pages?: number
}

/** 覚えておく文（新しい順）。学籍番号：共用のパソコンで、ほかの学生の分と混ぜないため（空のときは見ない） */
export interface PdfTexts {
  version: 1
  studentId: string
  list: PdfText[]
}

/**
 * 覚えておく数（PDF を作った日の数。同じ日に何度作っても、その日のいちばんあとの1つ）。
 * 次の提出が1か月ほどあとでも、前回の提出の分が残るように 30（依頼者 2026-12-15。初めは 5）。1回分は数十 KB
 */
export const PDF_TEXTS_KEEP = 30

/** この端末の入れ物での名前（model/storage.ts の saveValue。「この端末から原稿を消す」で一緒に消える） */
export const PDF_TEXTS_KEY = 'pdfTexts'

/** 図表への参照の印（番号は図が増えると変わるので、番号でなく、つながる図表の ID で覚える） */
export const REF_OPEN = '\uE000'
export const REF_CLOSE = '\uE001'

/** 段落の文（参照は印と図表の ID。括弧ありは「(」を付ける） */
function inlineText(content: InlineNode[]): string {
  return content.map((n) => (n.type === 'text' ? n.text : `${REF_OPEN}${n.withParens ? '(' : ''}${n.targetId}${REF_CLOSE}`)).join('')
}

/**
 * PDF に出る、学生が書いた文（書ける所の ID → 文）。表紙の学籍番号・氏名・サブタイトル、抄録（書き始めていれば）、
 * 大見出し・中見出し・段落・図の名前・表の名前とマス、引用・参考文献（1つの文献を1つに）
 */
export function textsOf(report: Report): Record<string, string> {
  const texts: Record<string, string> = {}
  const put = (id: string, text: string) => {
    if (id) texts[id] = text
  }
  const info = report.basicInfo
  put('basic:studentId', info.studentId)
  put('basic:name', info.name)
  put('basic:subtitleInput', info.subtitleInput)
  if (report.abstract.started !== false) for (const p of report.abstract.paragraphs) put(p.id, inlineText(p.content))
  for (const chapter of report.body) {
    put(chapter.id, chapter.title)
    for (const b of chapter.blocks) {
      if (b.type === 'subheading') put(b.id, b.title)
      else if (b.type === 'paragraph') put(b.id, inlineText(b.content))
      else if (b.type === 'figureRow') for (const f of b.figures) put(f.id, f.caption)
      else if (b.type === 'table') {
        put(b.id, b.caption)
        for (const row of b.rows) for (const cell of row.cells) put(cell.id, cell.text)
      }
    }
  }
  for (const r of report.references) put(r.id, (r.type === 'book' ? [r.author, r.title, r.publisher, r.year, r.pages] : [r.siteTitle, r.url, r.accessedOn]).join('\u001F'))
  return texts
}

/** その日（この端末の時計の日付） */
const dayOf = (iso: string) => new Date(iso).toDateString()

const sameTexts = (a: Record<string, string>, b: Record<string, string>) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => b[k] === a[k])
}

/** 日ごとに1つ（同じ日は、あとのもの）・新しい順・PDF_TEXTS_KEEP まで */
function tidy(list: PdfText[]): PdfText[] {
  const byDay = new Map<string, PdfText>()
  for (const t of list) {
    const day = dayOf(t.at)
    const had = byDay.get(day)
    if (!had || had.at < t.at) byDay.set(day, t)
  }
  return [...byDay.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, PDF_TEXTS_KEEP)
}

/** 同じ学生の分か（どちらかの学籍番号が空なら、同じとみなす：学籍番号を入れる前に PDF を作ったとき） */
const sameStudent = (a: string, b: string) => !a || !b || a === b

/**
 * PDF を作ったときの文を足す（prev：これまで。ほかの学生の分なら捨てる）。
 * 前のと文が同じなら足さない（前の日時のまま）。同じ日にもう一度作ったら、その日の分を新しくする
 */
export function addPdfText(prev: PdfTexts | null | undefined, report: Report, at = new Date(), pages?: number): PdfTexts {
  const studentId = report.basicInfo.studentId.trim()
  const list = prev && sameStudent(prev.studentId, studentId) ? prev.list : []
  const texts = textsOf(report)
  const next = list[0] && sameTexts(list[0].texts, texts) ? list : [{ at: at.toISOString(), texts, ...(pages ? { pages } : {}) }, ...list]
  return { version: 1, studentId: studentId || prev?.studentId || '', list: tidy(next) }
}

/** 同じ日か（この端末の時計の日付） */
export const sameDay = (a: string, b: string) => dayOf(a) === dayOf(b)

/**
 * 先生のフォルダの原稿の写し（最後に「すべてのページ」で PDF を作ったときの原稿。drive/draftCopy.ts）を足す。
 * 文を覚え始める前（2026-12-15 より前）に作った PDF＝前回の提出とも比べられるように（依頼者 2026-12-15）。
 * at：写しを作った日時（PDF を作ったとき）。その日の分を覚えていれば、あとの方を残す（いつもと同じ）。ほかの学生の分（prev）は捨てる
 */
export function addCopiedText(prev: PdfTexts | null | undefined, report: Report, at: string): PdfTexts {
  const studentId = report.basicInfo.studentId.trim()
  const list = prev && sameStudent(prev.studentId, studentId) ? prev.list : []
  return { version: 1, studentId: studentId || prev?.studentId || '', list: tidy([...list, { at: new Date(at).toISOString(), texts: textsOf(report) }]) }
}

/** この端末の分と、ドライブの分（ほかの端末で作った PDF）を合わせる。ほかの学生の分（学籍番号が違う）は合わせない */
export function mergePdfTexts(mine: PdfTexts, other: PdfTexts | null | undefined): PdfTexts {
  if (!other || !sameStudent(mine.studentId, other.studentId)) return mine
  return { version: 1, studentId: mine.studentId || other.studentId, list: tidy([...mine.list, ...other.list]) }
}

/** 入れ物・ドライブから読んだものを確かめる（形が違えば null） */
export function parsePdfTexts(raw: unknown): PdfTexts | null {
  const value = typeof raw === 'string' ? safeJson(raw) : raw
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<PdfTexts>
  if (v.version !== 1 || !Array.isArray(v.list)) return null
  const list = v.list.filter(
    (t): t is PdfText =>
      !!t && typeof t.at === 'string' && !Number.isNaN(new Date(t.at).getTime()) && !!t.texts && typeof t.texts === 'object' && Object.values(t.texts).every((s) => typeof s === 'string'),
  )
  // ページの数は、数のときだけ残す
  const clean = list.map((t): PdfText => ({ at: t.at, texts: t.texts, ...(typeof t.pages === 'number' && t.pages > 0 ? { pages: t.pages } : {}) }))
  return { version: 1, studentId: typeof v.studentId === 'string' ? v.studentId : '', list: tidy(clean) }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
