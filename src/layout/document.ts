import { findCourse, usesChapterJoin, usesFigureFrame, type YearConfig } from '../config'
import type { Chapter, Reference, Report } from '../model/types'
import { photoGrid, shownPhotos } from '../model/photos'
import { bodyContentHtml, chapterHtmls, chapterLabel, chapterNumberIndex, chapterRuns, chapterSentinelHtml, escapeHtml, headingLabels, type BodyRenderOptions } from './bodyHtml'
import { documentCss } from './documentCss'
import { marginsOf, textWidthMm } from './pageGeometry'

/**
 * 報告書全体の HTML 文書を作る。ページ順は手順書どおり：
 * 表紙 → 抄録 → 目次 → 本文 → 引用・参考文献（ある場合）→ 作品写真
 *
 * 学生がまだ入力していない項目は、画面だけに「（学籍番号）」のような仮の文字を出す（data-placeholder）。
 * 未入力の項目はセルフチェックのまだのところになる（PDF には仮の文字を出さず、空のまま）。
 */

/** 編集できる項目の ID（紙面上でクリックした場所の特定に使う） */
export const FIELD_IDS = {
  studentId: 'basic:studentId',
  name: 'basic:name',
  subtitleInput: 'basic:subtitleInput',
  course: 'basic:course',
} as const

export interface DocumentRenderOptions extends BodyRenderOptions {
  /** 作品写真の表示用 URL */
  photoSrc?: (imageId: string) => string
  /**
   * 目次に載せるページ番号（大見出しの ID → 本文のページ番号。引用・参考文献は 'references'）。
   * 組版エンジンのページ参照は本文から振り直した番号に対応しないため、組版した結果から読み取って渡す（measureTocPageNumbers）。
   */
  tocPageNumbers?: Record<string, number>
  /**
   * 表紙のサブタイトルの文字の大きさ（pt）。組んだ紙面で枠に入るかを測って決めたもの（reportRenderer.ts）。
   * なければ字数から見積もる（coverSubtitleFontPt）
   */
  coverSubtitlePt?: number
  /** 抄録を書き始める前の案内（画面だけ。先生の許可を使うコースは、許可を待つ・許可が出た の形。AbstractGate） */
  abstractGate?: AbstractGate
}

/**
 * 抄録を書き始める前の、抄録の欄の案内（画面だけ。PDF では空欄）。
 * self：学生が「先生の許可が出た」を押して書き始める（今まで。先生の許可を使わないコース）。
 * waiting：先生の許可を待っている（許可を使うコース。学生のボタンはない）。granted：許可が出た（by：「12/15　小川先生」）。
 * 依頼者の選択 2026-11-04 mockups/v108 ①
 */
export type AbstractGate = { kind: 'self' } | { kind: 'waiting' } | { kind: 'granted'; by: string }

/** 引用・参考文献の見出しの id（目次のページ番号を読み取るのに使う） */
export const REFERENCES_ANCHOR = 'references'

/** 文字の間に半角スペースを入れる（表紙の「卒 業 制 作」「文 化 学 園 大 学」） */
function spaced(text: string): string {
  return [...text].join(' ')
}

/** 表紙の見出しの、ふだんの字の大きさ（documentCss.ts の .cover .heading）と、字の間を空けた1行の幅の上限 */
const COVER_HEADING_PT = 48
const COVER_HEADING_MAX_MM = 145

/**
 * 表紙の見出しの字の大きさ（pt）。字の間を空けた1行（半角の空きは半分の字として数える）が上限の幅を超えないよう、48pt から小さくする。
 * 「卒 業 制 作」は 48pt のまま、「卒 業 制 作 報 告 書」は 40pt（先生方の希望 2026-11-03。48pt では枠いっぱいで窮屈だった：mockups/v97 案B）
 */
export function coverHeadingPt(text: string): number {
  const n = [...text].length
  for (const pt of [COVER_HEADING_PT, 44, 40, 36, 32]) if ((n + 0.5 * (n - 1)) * pt * (25.4 / 72) <= COVER_HEADING_MAX_MM) return pt
  return 28
}

/**
 * 学生が入力する項目。空のときの仮の文字（「（学籍番号）」など）は data-placeholder に入れ、
 * 画面の CSS で表示する（紙面の文字としては持たないため、PDF には出ない）。
 */
function field(id: string, value: string, placeholder: string): string {
  return `<span data-block-id="${id}" data-placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</span>`
}

/** サブタイトルの決まり文句（「―」と「の衣装制作―」など。学生が入力する部分の前と後ろ） */
function subtitleParts(report: Report, config: YearConfig): [string, string] {
  const course = findCourse(config, report.basicInfo.courseId)
  const [before, after] = course ? course.subtitleTemplate.split('{input}') : ['', '']
  return [before ?? '', after ?? '']
}

/** サブタイトルの1行全体（決まり文句と入力した部分） */
export function subtitleLine(report: Report, config: YearConfig): string {
  const [before, after] = subtitleParts(report, config)
  return before + report.basicInfo.subtitleInput + after
}

export function coverHtml(report: Report, config: YearConfig, options: Pick<DocumentRenderOptions, 'coverSubtitlePt'> = {}): string {
  const course = findCourse(config, report.basicInfo.courseId)
  const { basicInfo } = report
  // サブタイトルは「―」「の衣装制作―」などの決まり文句と、学生が入力する部分を分けて出す
  const [subtitleBefore, subtitleAfter] = subtitleParts(report, config)
  // 長いときは、枠の1行に入るまで行全体の文字を小さくする（mockups/v23 ① 案A）
  const subtitlePt = options.coverSubtitlePt ?? fitLineFontPt(subtitleLine(report, config), COVER_SUBTITLE)
  const fullWidthYear = String(config.fiscalYear).replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0))
  // 見出しが長いときは字を小さくし、行の真ん中の高さは同じにする
  const headingPt = coverHeadingPt(config.cover.heading)
  const headingStyle = headingPt < COVER_HEADING_PT ? ` style="font-size:${headingPt}pt;padding-top:${(COVER_HEADING_PT - headingPt) / 2}pt"` : ''
  // 氏名が長いときは、下線の幅の1行に入るまで小さくする。字の下の端は、下線の上のまま（上に空きを足す）
  const namePt = fitLineFontPt(basicInfo.name, COVER_NAME, coverTextUnits)
  const nameStyle = namePt < COVER_NAME_PT ? ` style="font-size:${namePt}pt;padding-top:${COVER_NAME_PT - namePt}pt"` : ''
  return `<section class="cover">
<div class="frame"></div>
<div class="el center year">${escapeHtml(fullWidthYear)}年度</div>
<div class="el center heading"${headingStyle}>${escapeHtml(spaced(config.cover.heading))}</div>
<div class="el label">${escapeHtml(config.cover.titleLabel)}</div>
<div class="el title">${escapeHtml(config.commonTitle)}</div>
<div class="rule title-rule"></div>
${course?.noSubtitle ? '' : `<div class="el subtitle" style="font-size:${subtitlePt}pt${subtitlePt < COVER_SUBTITLE.maxPt ? `;padding-top:${COVER_SUBTITLE.maxPt - subtitlePt}pt` : ''}">${escapeHtml(subtitleBefore)}${field(FIELD_IDS.subtitleInput, basicInfo.subtitleInput, '（クリックして入力）')}${escapeHtml(subtitleAfter)}</div>
<div class="rule subtitle-rule"></div>`}
<div class="el department">${escapeHtml(config.faculty)}・${escapeHtml(config.department)}</div>
<div class="el course">${field(FIELD_IDS.course, course?.name ?? '', '（コースを選ぶ）')} コース</div>
<div class="el id-label">学籍番号</div>
<div class="el id-value">${field(FIELD_IDS.studentId, basicInfo.studentId, '（学籍番号）')}</div>
<div class="rule id-rule"></div>
<div class="el name-label">氏　名　：</div>
<div class="el name-value"${nameStyle}>${field(FIELD_IDS.name, basicInfo.name, '（氏名）')}</div>
<div class="rule name-rule"></div>
<div class="rule bottom-rule"></div>
<div class="el center university">${escapeHtml(spaced(config.university))}</div>
</section>`
}

/** 抄録の見出しの1行（学籍番号・氏名と指導教員）の幅。本文の幅（はじめは 150mm）に収まる文字の大きさを選ぶ */
const ABSTRACT_ROW_WIDTH_MM = 150
const PT_TO_MM = 25.4 / 72
const ABSTRACT_ROW_SIZES_PT = [10, 9.5, 9, 8.5, 8]

/** 文字列の幅（全角を1、半角を0.5として数える） */
export function textUnits(text: string): number {
  return [...text].reduce((n, c) => n + (/[\u0020-\u007e\uff61-\uff9f]/.test(c) ? 0.5 : 1), 0)
}

/** 左右に振り分けた2つの文字列が1行に収まる文字の大きさ（pt）。間に全角2字分のすき間を空ける */
export function abstractRowFontPt(left: string, right: string, widthMm = ABSTRACT_ROW_WIDTH_MM): number {
  const units = textUnits(left) + textUnits(right) + 2
  return ABSTRACT_ROW_SIZES_PT.find((pt) => units * pt * PT_TO_MM <= widthMm) ?? ABSTRACT_ROW_SIZES_PT[ABSTRACT_ROW_SIZES_PT.length - 1]
}

/** 1行の欄：幅（mm）と、文字の大きさのいちばん大きい値・いちばん小さい値（pt） */
export interface LineBox {
  widthMm: number
  maxPt: number
  minPt: number
}

/**
 * 表紙のサブタイトル（幅144.2mm・22pt）。長いときは、枠の1行に入るまで行全体の文字を小さくする（mockups/v23 ① 案A）。
 * 本文の文字（10.5pt）より小さくはしない。それでも入らなければ、セルフチェックのエラーにする
 */
export const COVER_SUBTITLE: LineBox = { widthMm: 144.2, maxPt: 22, minPt: 11 }
/** 抄録の見出しのサブタイトル（本文の幅・12pt。幅は余白で変わる：abstractHtml）。表紙と同じく、1行に入るまで小さくする */
export const ABSTRACT_SUBTITLE: LineBox = { widthMm: 150, maxPt: 12, minPt: 9 }
/** 文字を小さくする刻み（pt） */
const FIT_STEP_PT = 0.5

/** 文字の幅 ÷ 欄の幅（組んだ紙面で測った値）が、この値をこえたら「はみ出している」とする（測り方の細かい誤差は見ない） */
export const OVERFLOW_RATIO = 1.002

/**
 * 表紙の氏名の欄（下線の右の端まで。文字は下線より少し右から始まる）。長い氏名は、1行に入るまで文字を小さくする
 * （学生の声 1112-001：ローマ字の長い氏名が「表紙の氏名が長く、欄に入りません」になり、直しようがなかった。2026-11-12）。
 * それでも入らなければ、今までどおりセルフチェックのエラー（cover-field-fit）
 */
export const COVER_NAME: LineBox = { widthMm: 94.3, maxPt: 20, minPt: 12 }
export const COVER_NAME_PT = 20

/**
 * 表紙の書体（字の幅がそろっていない BIZ UDPゴシック）での、文字列の幅の見積もり（全角1字を1として）。
 * ローマ字の大文字は、半角でも全角の7割ほどの幅がある（測ると 0.72 ほど）ので、少し大きめに見積もる
 */
export function coverTextUnits(text: string): number {
  return [...text].reduce((n, c) => n + (/[A-Z]/.test(c) ? 0.75 : /[ -~]/.test(c) ? 0.6 : /[｡-ﾟ]/.test(c) ? 0.5 : 1), 0)
}

/** 1行に収まる文字の大きさ（pt）を字数から見積もる（全角を1、半角を0.5字として数える）。いちばん小さくしても入らなければ、いちばん小さい値 */
export function fitLineFontPt(text: string, box: LineBox, unitsOf: (text: string) => number = textUnits): number {
  const units = unitsOf(text)
  for (let pt = box.maxPt; pt >= box.minPt; pt -= FIT_STEP_PT) {
    if (units * pt * PT_TO_MM <= box.widthMm) return pt
  }
  return box.minPt
}

/**
 * 組んだ紙面で測った「文字の幅 ÷ 欄の幅」（ratio）から、次に組むときの文字の大きさを決める。
 * 文字の幅は大きさに比例するので、入る大きさを 0.5pt 刻みで切り捨てて求める（字数からの見積もりより正確。表紙の書体は字によって幅が違うため）。
 * tooBig：これまでに組んで、はみ出した大きさ（それ以上にはしない。行ったり来たりしないように）
 */
export function refitLineFontPt(pt: number, ratio: number, box: LineBox, tooBig = Infinity): number {
  if (!(ratio > 0)) return pt
  let next = Math.floor(pt / ratio / FIT_STEP_PT + 1e-6) * FIT_STEP_PT
  if (ratio > OVERFLOW_RATIO) next = Math.min(next, pt - FIT_STEP_PT)
  else next = Math.max(next, pt)
  next = Math.min(next, box.maxPt, tooBig - FIT_STEP_PT)
  return Math.max(box.minPt, next)
}

/**
 * 抄録を書き始める前の案内の言葉（紙面の抄録の欄に出す。スマホは、同じ言葉を紙面の下の帯に出す。app/PageBand.tsx）
 */
/**
 * 案内の言葉を、折り返してよい所で分けたもの。紙面の欄では、この切れ目でだけ折り返す（前は「…PDF には入りませ／ん）。」のように
 * 言葉の途中で折れ、最後の行に字が少しだけ残っていた：はじめて使う学生の試し 2026-10-21）
 */
const LOCK_PHRASES = {
  title: ['抄録は、', '本文を書き終えて、', '先生のチェックで', '許可が出てから', '書きます。'],
  note: ['許可が出たら、', '下のボタンを', '押してください', '（それまで、', 'このページは', 'PDF には', '入りません）。'],
}
export const ABSTRACT_LOCK_TEXT = {
  title: LOCK_PHRASES.title.join(''),
  note: LOCK_PHRASES.note.join(''),
  button: '先生の許可が出た（抄録を書き始める）',
} as const
/** 先生の許可を使うコース：許可を待っている間・許可が出たあとの案内（mockups/v108 ①） */
const WAIT_PHRASES = {
  title: ['抄録は、', '先生の許可が', '出てから', '書きます。'],
  note: ['このコースでは、', '先生が点検表で', '許可すると、', 'ここで', '書けるように', 'なります', '（それまで、', 'このページは', 'PDF には', '入りません）。'],
}
export const ABSTRACT_WAIT_TEXT = {
  title: WAIT_PHRASES.title.join(''),
  note: WAIT_PHRASES.note.join(''),
  waiting: '先生の許可を待っています',
  recheck: '許可が出たか、確かめ直す',
  grantedNote: '下のボタンを押すと、抄録を書き始められます。',
  button: '抄録を書き始める',
} as const
/** 「先生の許可が出ました（12/15　小川先生）」 */
export const grantedTitle = (by: string) => `先生の許可が出ました${by ? `（${by}）` : ''}`

/** 抄録の欄の案内（書き始める前） */
function abstractLockHtml(gate: AbstractGate): string {
  if (gate.kind === 'waiting')
    return `<div class="abstract-lock waiting"><b>${phrased(WAIT_PHRASES.title)}</b><span>${phrased(WAIT_PHRASES.note)}</span><span class="abstract-wait">${ABSTRACT_WAIT_TEXT.waiting}</span><span class="abstract-recheck" data-abstract-recheck>${ABSTRACT_WAIT_TEXT.recheck}</span></div>`
  if (gate.kind === 'granted')
    return `<div class="abstract-lock granted"><b>${escapeHtml(grantedTitle(gate.by))}</b><span>${ABSTRACT_WAIT_TEXT.grantedNote}</span><span class="abstract-start" data-abstract-start>${ABSTRACT_WAIT_TEXT.button}</span></div>`
  return `<div class="abstract-lock"><b>${phrased(LOCK_PHRASES.title)}</b><span>${phrased(LOCK_PHRASES.note)}</span><span class="abstract-start" data-abstract-start>${ABSTRACT_LOCK_TEXT.button}</span></div>`
}

/** 言葉の切れ目のまとまり（まとまりの中では折り返さない。documentCss.ts の .abstract-lock .ph） */
const phrased = (parts: string[]) => parts.map((part) => `<i class="ph">${part}</i>`).join('')

export function abstractHtml(report: Report, config: YearConfig, gate: AbstractGate = { kind: 'self' }): string {
  const course = findCourse(config, report.basicInfo.courseId)
  const { basicInfo } = report
  // サブタイトルは、本文の幅の1行に入るまで小さくする（抄録の書体は字の幅がそろっているので、字数から決める）
  const subtitle = course?.noSubtitle ? '' : subtitleLine(report, config)
  const widthMm = textWidthMm(marginsOf(config))
  const subtitlePt = fitLineFontPt(subtitle, { ...ABSTRACT_SUBTITLE, widthMm })
  const advisors = course ? course.advisors.join('、') : ''
  // 学籍番号・氏名（左）と指導教員（右）は1行にまとめる。長いときは文字を少し小さくする
  const studentPart = `学籍番号　${basicInfo.studentId}　　氏名　${basicInfo.name}`
  const advisorPart = `（指導教員　${advisors}　）`
  const rowFontPt = abstractRowFontPt(studentPart, advisorPart, widthMm)
  // 書き始めるまでは、抄録の欄に案内と「先生の許可が出た」ボタンを出す（画面だけ。PDF では空欄。先生の許可を使うコースは abstractLockHtml の形）
  const locked = report.abstract.started === false
  const paragraphs = locked
    ? abstractLockHtml(gate)
    : report.abstract.paragraphs
    .map((p) => {
      const text = p.content.map((n) => (n.type === 'text' ? n.text : '')).join('')
      const placeholder = p.hint ? `（${p.hint}）` : '（クリックして抄録を入力）'
      return `<p data-block-id="${escapeHtml(p.id)}" data-placeholder="${escapeHtml(placeholder)}">${escapeHtml(text)}</p>`
    })
    .join('\n')
  return `<section class="abstract">
<div class="head">
<div class="el h">${config.fiscalYear}年度　${escapeHtml(config.abstract.heading)}</div>
<div class="el row row2"><span>${escapeHtml(config.faculty)}　${escapeHtml(config.department)}</span><span class="course-part">${escapeHtml(course?.name ?? '')}　コース</span></div>
<div class="el row row3" style="font-size:${rowFontPt}pt"><span class="student">${escapeHtml(studentPart)}</span><span class="advisors">${escapeHtml(advisorPart)}</span></div>
<div class="el title">${escapeHtml(config.commonTitle)}</div>
<div class="el subtitle" style="font-size:${subtitlePt}pt">${subtitle ? escapeHtml(subtitle) : '&nbsp;'}</div>
</div>
<div class="body">
${paragraphs}
</div>
</section>`
}

/**
 * 目次の行の行き先（大見出し・中見出しのブロック ID。引用・参考文献の行は REFERENCES_ANCHOR）。
 * 画面で目次の行を押すと、その見出しへ移って書き始める（mockups/v41 案C。reportEditor の onClick）。
 * 同じ名前の見出しがあっても取り違えないよう、文字ではなく ID で結ぶ。属性だけなので、紙面の見た目・PDF は変わらない
 */
export const TOC_TARGET_ATTR = 'data-toc-target'

/**
 * 目次のページの言葉（mockups/v41。画面だけ。紙面・PDF には出ない）。
 * jumped：目次の行から見出しへ移ったときの、画面の下の知らせ（案C。スマホは jumpedPhone）。
 * note：目次のページの、行のない所を押したときの、押した所の近くの知らせ（案B。app/TocNotice.tsx）
 */
export const TOC_TEXT = {
  jumped: 'この見出しを直すと、目次も変わります',
  /** スマホ：見出しへ移って光らせるだけ（書き始めない。mockups/v48 B） */
  jumpedPhone: '見出しを押すと書き直せます（目次も変わります）',
  noteTitle: '目次は自動です',
  noteBody: '見出しを直すと、ここも変わります',
  noteButton: '本文の見出しへ',
} as const

/** PDF の目次の下の1行（まだ何も書いていない章を、灰色で載せたときだけ。依頼者の選択 2026-11-04 案3） */
export const TOC_NOT_STARTED_NOTE = '灰色の章は、まだ書いていないので、この PDF には入っていません'

/**
 * 目次。allChapters（PDF で、まだ何も書いていない章を除いて組むときだけ。BodyRenderOptions）があれば、除いた章も載せる：
 * 灰色で、ページ番号（とリーダー）を付けない。中見出し・小見出しの行も灰色。目次の下に、そのわけを1行（TOC_NOT_STARTED_NOTE）。
 * 書く予定の章の並びが、途中の PDF でも見えるように（依頼者の選択 2026-11-04 案3。前は目次からも外していた）。
 * 章の番号は、除く前の並びのまま（本文の見出しも同じ：bodyHtml.ts の chapterNumberIndex）
 */
function tocHtml(report: Report, pageNumbers: Record<string, number>, allChapters?: Chapter[]): string {
  const pno = (key: string) => (pageNumbers[key] ? String(pageNumbers[key]) : '')
  const target = (id: string) => `${TOC_TARGET_ATTR}="${escapeHtml(id)}"`
  const chapters = allChapters ?? report.body
  const printed = new Set(report.body.map((c) => c.id))
  const entries = chapters
    .map((chapter, i) => {
      const left = !printed.has(chapter.id)
      const gray = left ? ' not-started' : ''
      const labels = headingLabels(chapter.blocks)
      const subs = chapter.blocks
        .flatMap((b) => (b.type === 'subheading' ? [b] : []))
        // 中見出しの行も、見出しの字を span に入れる（大見出しの行と同じ形。画面でマウスを乗せたときの下線と「→ 見出しへ」の置き場所。紙面の見た目は変わらない）。
        // 小見出し（（1））の行は、もう一段下げる（minor）
        .map((b) => `<div class="toc-sub${b.level === 3 ? ' minor' : ''}${gray}" ${target(b.id)}><span>${labels.get(b.id) ?? ''}${escapeHtml(b.title)}</span></div>`)
        .join('\n')
      const page = left ? '' : `<span class="leader"></span><span class="pno">${pno(chapter.id)}</span>`
      return `<div class="toc-ch${i > 0 ? ' next' : ''}${gray}" ${target(chapter.id)}><span>${chapterLabel(i)}${escapeHtml(chapter.title)}</span>${page}</div>\n${subs}`
    })
    .join('\n')
  const references = report.references.length
    ? `<div class="toc-ch${chapters.length ? ' next' : ''}" ${target(REFERENCES_ANCHOR)}><span>引用・参考文献</span><span class="leader"></span><span class="pno">${pno(REFERENCES_ANCHOR)}</span></div>`
    : ''
  const note = chapters.some((c) => !printed.has(c.id)) ? `\n<div class="toc-not-started">${TOC_NOT_STARTED_NOTE}</div>` : ''
  return `<section class="toc">
<div class="toc-title">目次</div>
${entries}
${references}${note}
</section>`
}

/** 出版年：全角の数字（「２０１９」）は半角にし、数字のほかは除く（「2019年」→「2019」。引用・参考文献の入力欄） */
export function yearDigits(text: string): string {
  const t = halfDigits(text)
  // 和暦（「令和3年」「平成元年」）は西暦にする（数字だけ残すと「3年」になってしまうため）
  const era = /(令和|平成|昭和|大正)\s*(元|\d+)/.exec(t)
  if (era) return String(ERA_START[era[1]] + (era[2] === '元' ? 1 : Number(era[2])))
  return t.replace(/[^0-9]/g, '')
}

/** 和暦の元年の前の年（令和元年＝2019年） */
const ERA_START: Record<string, number> = { 令和: 2018, 平成: 1988, 昭和: 1925, 大正: 1911 }

/** 全角の数字を半角にする（ほかの文字はそのまま。出版年を書いている途中に使う。「令和」などを途中で消さないように） */
export function halfDigits(text: string): string {
  return text.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
}

/** ページ（「12-30」）：全角の数字とつなぎの線を半角にする */
export function pageRange(text: string): string {
  return halfDigits(text.trim()).replace(/[－‐−―ー〜～]/g, '-')
}

/**
 * 書名：『』は自動で付けるので、学生が『』（「」）で囲んで入力していたら外す（『『書名』』と二重にならないように）。
 * 片方だけ打ったとき（『書名 ・ 書名』）も外す。書名の途中の『』はそのまま
 */
function bareTitle(title: string): string {
  const t = title.trim()
  if (/^『[^『』]*』$|^「[^「」]*」$/.test(t)) return t.slice(1, -1).trim()
  return t.replace(/^[『「](?=[^『』「」]*$)/, '').replace(/(?<=^[^『』「」]*)[』」]$/, '').trim()
}

/** 引用・参考文献の1項目を手順書の書式にする */
export function formatReference(ref: Reference): string {
  if (ref.type === 'book') {
    const pages = ref.pages.trim() ? `、p.${pageRange(ref.pages)}` : ''
    return `${ref.author}、『${bareTitle(ref.title)}』、${ref.publisher}、${yearDigits(ref.year)}年${pages}`
  }
  const date = ref.accessedOn ? ref.accessedOn.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, '$1/$2/$3') : ''
  return `${ref.siteTitle}（${ref.url}）${date}参照`
}

function referencesHtml(report: Report): string {
  if (!report.references.length) return ''
  const items = report.references.map((r) => `<li data-ref-id="${escapeHtml(r.id)}">・${escapeHtml(formatReference(r))}</li>`).join('\n')
  return `<section class="references body-continued">
<h1 id="${REFERENCES_ANCHOR}">引用・参考文献</h1>
<ul>
${items}
</ul>
</section>`
}

/**
 * 作品写真：枠いっぱいに切り抜いて並べる。切り抜く位置は学生が写真をつかんで動かして決める。
 * 「全体を入れる（切らない）」にした写真（whole）は、枠の中に全体を入れる（まわりは白。mockups/v32 ③ 案A）。
 * ページごとに1つの <section>（何ページ目か：data-photo-page。0 から。mockups/v38 案A）。並べ方はページごとに違ってよい
 */
function photosHtml(report: Report, options: DocumentRenderOptions): string {
  return report.workPhotos
    .map((page, k) => {
      const grid = photoGrid(page)
      const slots = shownPhotos(page)
        .map(({ imageId, position, whole }, i) => {
          // 全体を入れる写真は切り抜かないので、切り抜く位置は使わない（真ん中に置く）。
          // トリミングで大きくした写真は、切り抜く位置を中心に大きくする（枠の外は .slot が隠す。mockups/v94 案2）
          const zoom = position?.zoom && position.zoom > 1 ? `;transform:scale(${position.zoom});transform-origin:${position.x}% ${position.y}%` : ''
          const at = position && !whole ? ` style="object-position:${position.x}% ${position.y}%${zoom}"` : ''
          const img = imageId && options.photoSrc ? `<img src="${escapeHtml(options.photoSrc(imageId))}"${at} alt="">` : ''
          return `<div class="slot${img ? '' : ' empty-slot'}${img && whole ? ' whole' : ''}" data-photo-slot="${i}">${img}</div>`
        })
        .join('')
      return `<section class="photos grid-${grid.columns}x${grid.rows}" data-photo-page="${k}">${slots}</section>`
    })
    .join('\n')
}

/** HTML 文書の形（中身 body のまわり。報告書全体でも、一部だけでも同じ） */
function documentHtml(config: YearConfig, body: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>${escapeHtml(config.reportName)}</title>
<style>${documentCss(marginsOf(config))}</style>
</head>
<body>
${body}
</body>
</html>`
}

/**
 * 本文の section の class。コースの設定で図に枠をつけるときは frames（枠は reportCss.ts。学生が外した図は data-no-frame：bodyHtml.ts。
 * 依頼者の選択 2026-12-09 mockups/v139）
 */
function bodyClass(report: Report, config: YearConfig): string {
  return usesFigureFrame(config, report.basicInfo.courseId) ? 'body frames' : 'body'
}

/** 本文を組むときの決まりに、コースの設定（大見出しを前に詰めてよいか）を足す */
function withCourse(report: Report, config: YearConfig, options: DocumentRenderOptions): DocumentRenderOptions {
  return { ...options, joinChapters: usesChapterJoin(config, report.basicInfo.courseId) }
}

/** 本文から後ろ（本文・引用参考文献・作品写真）。ページ番号は本文の1ページ目を「1」とし、引用参考文献まで続ける */
function mainHtml(report: Report, config: YearConfig, options: DocumentRenderOptions): string {
  return `<section class="${bodyClass(report, config)}">
${bodyContentHtml(report.body, withCourse(report, config, options))}
</section>
${referencesHtml(report)}
${photosHtml(report, options)}`
}

export function buildReportDocument(report: Report, config: YearConfig, options: DocumentRenderOptions): string {
  return documentHtml(
    config,
    `${coverHtml(report, config, options)}
${abstractHtml(report, config, options.abstractGate)}
${tocHtml(report, options.tocPageNumbers ?? {}, options.allChapters)}
${mainHtml(report, config, options)}`,
  )
}

/**
 * 報告書を分けて組むときの部分（表示枠の中に、この順に並べる：表紙・抄録・目次・章ごと・残り）。
 * 表紙・抄録・目次・本文の各章は、それぞれ改ページで始まり、前の部分の組み方に影響されない。
 * 分けて組むと、変わった部分だけを組み直せる（段落を書いたときはその章だけ、目次のページ番号が変わったときは目次だけ、
 * 表紙のサブタイトルの大きさを直すときは表紙だけ）。
 * - chapters：章ごとの文書（最後の章を除く）。章の終わりには「次の章の始まり」の代わりを置き、本文全体を組んだときと同じく、
 *   章の終わりの直後を改ページにする（chapterSentinelHtml）。ページ番号は、組んだあとで本文から通しの番号に直す（reportRenderer.ts）。
 *   前のページに詰めた章（Chapter.joined）は、前の章と同じ文書に続けて入れる（chapterRuns）
 * - tail：最後の章（と、その前に詰めた章）・引用参考文献・作品写真（分けない。本文の最後のページの図を次のページへ送るとき、次が何のページかで送り方が変わるため）。
 *   splitChapters が false のときは、本文全体と引用参考文献・作品写真（chapters は空）
 */
export interface ReportParts {
  cover: string
  abstract: string
  toc: string
  chapters: string[]
  tail: string
}

/** 報告書を部分ごとの HTML 文書にする（それぞれ、buildReportDocument の同じ部分と同じ中身・同じ CSS） */
export function buildReportParts(report: Report, config: YearConfig, options: DocumentRenderOptions, splitChapters = true): ReportParts {
  const body = withCourse(report, config, options)
  const chapters = chapterHtmls(report.body, body)
  // 新しいページから始まる章ごとのまとまり（前に詰めた章は、前の章と同じまとまり）
  const runs = chapterRuns(report.body, body)
  const split = splitChapters && runs.length > 1
  const section = (inner: string) => `<section class="${bodyClass(report, config)}">\n${inner}\n</section>`
  const runHtml = (run: number[]) => run.map((i) => chapters[i]).join('\n')
  return {
    cover: documentHtml(config, coverHtml(report, config, options)),
    abstract: documentHtml(config, abstractHtml(report, config, options.abstractGate)),
    toc: documentHtml(config, tocHtml(report, options.tocPageNumbers ?? {}, options.allChapters)),
    chapters: split
      ? runs.slice(0, -1).map((run, r) => {
          const next = runs[r + 1][0]
          return documentHtml(config, section(`${runHtml(run)}\n${chapterSentinelHtml(report.body[next], chapterNumberIndex(report.body[next], next, options))}`))
        })
      : [],
    tail: split ? documentHtml(config, `${section(runHtml(runs[runs.length - 1]))}\n${referencesHtml(report)}\n${photosHtml(report, options)}`) : documentHtml(config, mainHtml(report, config, options)),
  }
}

/** 部分の文書を、表示枠に並べる順に */
export function partList(parts: ReportParts): string[] {
  return [parts.cover, parts.abstract, parts.toc, ...parts.chapters, parts.tail]
}
