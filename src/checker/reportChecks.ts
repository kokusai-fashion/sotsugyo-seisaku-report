import { findCourse, subtitleInputOnly, usesChapterJoin, usesSubtitle, type YearConfig } from '../config'
import { bodySections, contentToText, editables, figureMentionOrder, misplacedFigureRow, numbering, parenthetical, referenceParagraphIds, referencesHeading, subheadingName, type EditableKind } from '../editor/reportOps'
import { COVER_SUBTITLE, OVERFLOW_RATIO, yearDigits } from '../layout/document'
import { chapterJoined, chapterLabel, subheadingLabel } from '../layout/bodyHtml'
import type { LayoutInfo } from '../layout/measure'
import type { TypedHeading } from '../model/headingText'
import type { Report, TableBlock, TableRow } from '../model/types'
import { nameWithoutSpace, untidyNameGap } from '../model/personName'
import { DEFAULT_STUDENT_ID } from '../model/account'
import { pagePhotoCount, photoCrop, photoGrid, photoSlotName, shownPhotos } from '../model/photos'
import { abstractLineCapacity, PHOTO_GAP_MM } from '../layout/documentCss'
import { marginsOf } from '../layout/pageGeometry'
import { swatchColumn, unusedRows } from '../model/table'
import { charCount, checkText, DEFAULT_WORD_CHECKS, EMOJI_TITLE, findEmoji, type TextFinding } from './textRules'
import type { Severity } from './types'
import { abstractAwayFromBody } from './abstractSource'
import { untouchedStarter } from '../model/starter'

/**
 * 報告書全体のセルフチェック。
 * - 文章のルール（textRules）を、紙面上で編集できるすべての文字列に当てる
 * - 手順書の分量・構成のルール（抄録の字数と行数、本文のページ数、図表の参照など）を確かめる
 * 組版の結果（layout）が必要なルールは、layout が渡されたときだけ判定する。
 */

export type Area = 'cover' | 'abstract' | 'toc' | 'body' | 'references' | 'photos'

export interface ReportFinding {
  ruleId: string
  severity: Severity
  source: 'guide' | 'supplementary'
  title: string
  detail?: string
  area: Area
  /** 紙面上の位置（文字列の指摘のとき） */
  blockId?: string
  /** 作品写真の何ページ目の指摘か（0 から。作品写真が何ページかあるとき。そのページへ移る。mockups/v38 案A） */
  photoPage?: number
  /** 作品写真の何枚目の枠の指摘か（0 から。紙面のその枠に札を出す：photo-cropped） */
  photoSlot?: number
  start?: number
  end?: number
  /**
   * 直し方の文字（文章のルールの指摘。textRules の replacement）。ツールに「直す」のボタンはなく（学生が自分で直す。直し方は detail に書く）、
   * 提出前チェックのページが、指摘の説明「→「身頃」」を作るのに使う
   */
  replacement?: string
  /**
   * 学生が「このままにする（確認済み）」にできる指摘（手順書のルールではない、文章の補助のチェック。作品写真の空いた枠も）の目印。
   * 規則・場所・指摘した文字で決まるので、文を書き足しても同じ指摘なら同じ目印になる。
   * 書き間違えやすい語のエラー（TextFinding.locked）には付けない（前に「確認済み」にしていても、目印がないので隠れない）
   */
  key?: string
}

const AREA_OF_KIND: Record<EditableKind, Area> = {
  field: 'cover',
  abstractParagraph: 'abstract',
  chapter: 'body',
  subheading: 'body',
  paragraph: 'body',
  figureCaption: 'body',
  tableCaption: 'body',
  tableCell: 'body',
}

/** 体言止め・文末の「。」・1文の長さの判定は段落だけにする（見出しや図のタイトル、表のセルは名詞で終わるのが普通） */
const SENTENCE_KINDS: EditableKind[] = ['paragraph', 'abstractParagraph']
const SENTENCE_RULES = ['taigen-dome', 'sentence-end', 'long-sentence']

/**
 * 本文から参照していない図表の、直し方（前は「図1が本文から参照されていない」だけで、何をすればよいか分からなかった。
 * 何も書いていない段落で「図を入れる」「表を入れる」を押すと、（図n）（表n）は入らないため、この指摘が出る）。
 * ツールでは、書いた「表1」は確定すると表とつながる。提出前チェックのページ（Word を確かめる。check/wordCheck.ts）でも、そのまま出す
 */
export function unreferencedDetail(kind: '図' | '表', n: number | undefined): string {
  return `${kind}の前の段落に「${kind}${n ?? ''}に示す」のように書く`
}

function guide(ruleId: string, severity: Severity, title: string, area: Area, extra: Partial<ReportFinding> = {}): ReportFinding {
  return { ruleId, severity, source: 'guide', title, area, ...extra }
}

/**
 * 数える本文のページ数。大見出しの名前が「参考文献」「引用文献」などの章のページは数えない（手順書：引用・参考文献のページは含めない。
 * コースによっては、引用・参考文献を本文の大見出しの1つとして書く：依頼者の選択 2026-12-08）。
 * 大見出しは、いつも新しいページから始まる（layout/documentCss.ts の section）ので、その章の始まりのページから、次の章の前のページまで。
 * 前のページに詰めた参考文献の章（joinChapters：コースで許したとき。依頼者の選択 2026-12-10）は、始まりのページに前の章の本文もあるので、そのページは数える。
 * 参考文献の章のあとの章を詰めたときも、その章の始まりのページ（参考文献と本文が同じページ）は数える
 */
export function countedBodyPages(report: Report, layout: LayoutInfo, joinChapters = false): number {
  let excluded = 0
  report.body.forEach((chapter, i) => {
    const start = layout.tocPageNumbers[chapter.id]
    if (!start || !referencesHeading(chapter.title)) return
    const from = chapterJoined(report.body, i, { joinChapters }) ? start + 1 : start
    const next = report.body.slice(i + 1).map((c) => layout.tocPageNumbers[c.id]).find((n) => !!n)
    excluded += Math.max(0, (next ? next - 1 : layout.bodyPages) - from + 1)
  })
  return Math.max(0, layout.bodyPages - excluded)
}

/** 学籍番号の形（年度の設定の形。なければ・正しくなければ、アカウントと同じ形） */
function studentIdPattern(pattern: string | null | undefined): RegExp {
  try {
    if (pattern) return new RegExp(pattern)
  } catch {
    // 形が正しくなければ、アカウントと同じ形で見る
  }
  return DEFAULT_STUDENT_ID
}

/** 抄録のページに入る行数（年度の設定の余白から。行数の上限の代わりに、1ページに収めるための目安にする） */
export const abstractCapacity = (config: YearConfig): number => abstractLineCapacity(marginsOf(config))

/** 抄録の文字数（空白と改行を除く） */
export function abstractCharCount(report: Report): number {
  const num = numbering(report)
  return report.abstract.paragraphs.reduce((n, p) => n + charCount(contentToText(p.content, num)), 0)
}

/**
 * ツール（学生が書く画面）の指摘（findings）と、学生が「確認済み」にした指摘（acknowledged。エラーに数えない）。
 * checkReport の指摘に、ツールで書いているときだけの指摘（toolFindings）を加える。
 * typing：いま書いている段落（ID・文字）と、書き終えると見出しになるときの名前（editor/reportEditor.ts の headingOf。ならないなら null）。
 * 本文の段落なら、見出しになると消える行の頭の番号（typedHeadingNumber）には「機種依存文字を使わない」を出さない
 */
export function checkReportDetailed(
  report: Report,
  config: YearConfig,
  layout?: LayoutInfo | null,
  typing?: { id: string; text: string; heading: TypedHeading | null } | null,
  imageSize?: (id: string) => { width: number; height: number } | undefined,
): { findings: ReportFinding[]; acknowledged: ReportFinding[] } {
  let all = [...checkReport(report, config, layout, true), ...toolFindings(report, config), ...(imageSize ? croppedPhotos(report, imageSize) : [])]
  // 見出しの形のときだけ、本文の段落か（抄録などではないか）を確かめる（打つたびに全部の欄を調べないように）
  const end = typing ? typedHeadingNumber(typing.text, typing.heading) : null
  if (typing && end !== null && editables(report).some((e) => e.id === typing.id && e.kind === 'paragraph' && e.text === typing.text)) {
    all = all.filter((f) => !(f.ruleId === 'machine-dependent' && f.blockId === typing.id && f.end !== undefined && f.end <= end))
  }
  // 書き出しの文のままの段落（続きを、まだ書いていない）には、「まだ書いていない段落」だけを出す（書きかけの字への「文末に「。」」などは、書いてから）
  const starters = new Set(report.body.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'paragraph' && untouchedStarter(b) ? [b.id] : [])))
  if (starters.size) all = all.filter((f) => !(f.blockId && starters.has(f.blockId) && f.ruleId !== 'paragraph-empty'))
  const keys = new Set(report.acknowledged ?? [])
  return { findings: all.filter((f) => !f.key || !keys.has(f.key)), acknowledged: all.filter((f) => f.key && keys.has(f.key)) }
}

/**
 * 文章のルールの指摘のうち、学生が「このままにする（確認済み）」にできるもの：補助のチェックの要確認（黄）で、正しく使っていることがあるもの
 * （長い文・注意の語・「―」・機種依存文字）。赤いエラー（文末の「。」・「。」が続く・絵文字）と、そのままにしてよい場面がほぼない要確認
 * （全角の英字・半角カナ・図表の参照の半角の括弧）は、直すまで残す（前は補助のチェックならすべて消せ、赤いエラーも「このままにする」で
 * 消えていた：学生の試し 2026-10-29。依頼者の判断）。前に確認済みにしたものも、目印がなくなるので、また数える
 */
const NOT_ACKABLE_TEXT_RULES = new Set(['fullwidth-alpha', 'halfwidth-kana', 'figure-ref-halfwidth-paren'])
const ackableText = (f: { ruleId: string; severity: Severity }) => f.severity === 'warning' && !NOT_ACKABLE_TEXT_RULES.has(f.ruleId)

/** 作品写真の見える所が、写真のこの割合より小さければ「大きく切れている」 */
export const PHOTO_CROP_LIMIT = 0.6

/**
 * 作品写真が大きく切れている（縦長の全身の写真を横長の枠に入れたなど。要確認。このままにできる）。
 * 前は何も言わず、PDF でも大きく切れていた（学生の試し 2026-10-29。依頼者の選択 mockups/v74 ② 案A）。
 * 写真の大きさはツールの中にしかない（端末に保存した画像）ので、ツールのチェックだけ（imageSize）
 */
export function croppedPhotos(report: Report, imageSize: (id: string) => { width: number; height: number } | undefined): ReportFinding[] {
  const many = report.workPhotos.length > 1
  return report.workPhotos.flatMap((page, k) =>
    shownPhotos(page).flatMap((p, i): ReportFinding[] => {
      const size = p.imageId && !p.whole ? imageSize(p.imageId) : undefined
      if (!size) return []
      const crop = photoCrop(page, size, PHOTO_GAP_MM)
      if (crop.visible >= PHOTO_CROP_LIMIT) return []
      const where = `${many ? `${k + 1}ページ目の` : ''}${page.layout === 1 ? '' : `${photoSlotName(page, i)}の`}写真`
      return [
        guide('photo-cropped', 'warning', '作品写真が大きく切れている', 'photos', {
          detail: `${where}は、${crop.cut === 'tb' ? '上と下' : '左と右'}が大きく切れています。写真を押して「全体を入れる（切らない）」か、並べ方を変えます`,
          key: `photo-cropped|${k}|${i}|${p.imageId}|${page.layout}|${photoGrid(page).columns}`,
          photoPage: k,
          photoSlot: i,
        }),
      ]
    }),
  )
}

/** 名前を打ち始める前の、見出しの番号だけの行（「Ⅲ」「Ⅲ．」「ⅱ」。前後の空白も） */
const HEADING_NUMBER_ONLY = /^[\s　]*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]{1,3}|[ⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹⅺⅻ]{1,3})[\s　]*(?:[．.、，,:：)）][\s　]*)?$/

/**
 * 本文の段落に、見出しの形（「Ⅲ．まとめ」）で打っている途中：見出しになると消える、行の頭の番号（前の空白と区切りも）の終わりの位置。どちらでもなければ null。
 * この段落は Enter・書き終えたときに見出しになり、番号は組版で付くものに替わる（editor/reportEditor.ts。決まりは model/headingText.ts の typedHeading）。
 * そのため、この番号には「機種依存文字を使わない」を出さない（前は、打っている間だけ右の欄にエラーが出て、見出しになると消えていた）。
 * heading：見出しになるときの名前（ならないなら null）。名前を打ち始める前（「Ⅲ」「Ⅲ．」だけ）も、打っている途中なので、行の全部。
 * 書き終えても段落のままなら（「戻す」を押した・名前がないなど）、今までどおり指摘する（checkReportDetailed の typing は、書いている段落だけ）
 */
export function typedHeadingNumber(text: string, heading: TypedHeading | null): number | null {
  if (!heading) return HEADING_NUMBER_ONLY.test(text) ? text.length : null
  // 名前は、行の終わりの空白を除いた最後の部分（model/headingText.ts の headingFromText）
  const end = text.trimEnd().length - heading.title.length
  return end > 0 && text.slice(end).trimEnd() === heading.title ? end : null
}

/**
 * 見出しの初めに手で書いた番号（「（1）」「1.」「1．」「①」「ⅰ．」「Ⅰ．」「i.」「一、」「第1章」など）。
 * 見出しの番号（Ⅰ．ⅰ．）はツールが自動で付けるため、目次と PDF で「ⅰ．（1）素材」と二重になる。
 * 「3.5mm」のような数は番号にしない（「.」のすぐ後ろが数字のとき）。番号の後ろの空白も含める（指摘の下線を、消すところまで引く）
 */
export const HEADING_NUMBER =
  /^[\s　]*(?:[（(](?:[0-9０-９]{1,3}|[一二三四五六七八九十]{1,3}|[ⅰ-ⅻⅠ-Ⅻ]|[ivxIVX]{1,4}|[a-zA-Zａ-ｚＡ-Ｚ])[）)]|[①-⑳⑴-⒇❶-❿]|[0-9０-９]{1,3}(?:[.．\-－][0-9０-９]{1,3})*(?:[.．](?![0-9０-９])|[、,，)）]|[\s　]+)|[ⅰ-ⅻⅠ-Ⅻ](?:[.．、,，]|[\s　]+)?|[一二三四五六七八九十]{1,3}[、．.]|[ivxIVX]{1,4}[.．)）]|第[0-9０-９一二三四五六七八九十]{1,3}[章節項])[\s　]*/

/**
 * ツールで書いているときだけの指摘（ツールの入力欄や、ツールが自動で入れる（図n）から起きること。提出前チェックの Word の確かめには出さない）。
 * - サブタイトルに、自動で付く前後の決まり文句まで入力している（表紙で「――海の王女の衣装制作―の衣装制作―」と二重になる）
 * - 同じ段落に、同じ図表への参照が2つある（「図を入れる」で自動で入った（表1）と、手で書いた「表1」など）
 * - 見出しに番号を手で書いている（自動で付く「ⅰ．」と二重になる。HEADING_NUMBER）
 */
export function toolFindings(report: Report, config: YearConfig): ReportFinding[] {
  const findings: ReportFinding[] = []
  const course = findCourse(config, report.basicInfo.courseId)
  const input = report.basicInfo.subtitleInput
  const only = course && !course.noSubtitle && input.trim() ? subtitleInputOnly(course, input) : null
  if (course && only !== null && only !== input.trim()) {
    const [before, after] = course.subtitleTemplate.split('{input}')
    findings.push(
      guide('subtitle-fixed-text', 'error', 'サブタイトルの前後が二重になっている', 'cover', {
        blockId: 'basic:subtitleInput',
        start: 0,
        end: input.length,
        detail: `表紙には「${before}〇〇${after ?? ''}」の前後が自動で付きます。〇〇の部分の「${only}」だけを残し、前後を消します`,
      }),
    )
  }

  const num = numbering(report)
  for (const block of report.body.flatMap((c) => c.blocks)) {
    if (block.type !== 'paragraph') continue
    // 図表ごとの、段落の中の参照（文字位置）
    const refs = new Map<string, { start: number; end: number; trailing: boolean; withParens: boolean }[]>()
    let offset = 0
    block.content.forEach((node, i) => {
      const length = contentToText([node], num).length
      if (node.type === 'ref' && num.numbers.has(node.targetId)) {
        refs.set(node.targetId, [...(refs.get(node.targetId) ?? []), { start: offset, end: offset + length, trailing: parenthetical(block.content, i), withParens: node.withParens }])
      }
      offset += length
    })
    for (const [targetId, list] of refs) {
      // 文の中の「図1」どうし（「図1の左は…。図1の右は…」）は、書き手が2回指している。（図1）が重なったときだけ指摘する
      if (list.length < 2 || !list.some((r) => r.withParens)) continue
      const kind = num.tableIds.has(targetId) ? '表' : '図'
      const label = `${kind}${num.numbers.get(targetId)}`
      // 直し方：文末などに添えてあるだけの（図1）を1つ消す（文の中の（図1）を消すと文が崩れるので、そのときはどちらかを消すように言う）
      const extra = [...list].reverse().find((r) => r.trailing)
      const at = extra ?? list[list.length - 1]
      findings.push({
        ruleId: 'duplicate-ref',
        severity: 'error',
        source: 'supplementary',
        title: `同じ段落に「${label}」が2つある`,
        detail: extra ? `下線の（${label}）を消して1つにします` : 'どちらかを消して1つにします',
        area: 'body',
        blockId: block.id,
        start: at.start,
        end: at.end,
      })
    }
  }

  // 見出しに手で書いた番号：学生が消す（番号は自動で付く）。番号のように見えるだけの見出しなら「このままにする」
  for (const e of editables(report)) {
    if (e.kind !== 'chapter' && e.kind !== 'subheading') continue
    const m = HEADING_NUMBER.exec(e.text)
    const number = m?.[0].trim()
    if (!m || !number) continue
    const name = e.kind === 'chapter' ? '大見出し' : subheadingName(report, e.id)
    findings.push({
      ruleId: 'heading-number',
      severity: 'warning',
      source: 'supplementary',
      title: `${name}に番号を手で書いている`,
      detail: `${name}の番号（${e.kind === 'chapter' ? 'Ⅰ．' : name === '小見出し' ? '（1）' : 'ⅰ．'}）は自動で付くので、目次と PDF で二重になります。「${number}」を消します`,
      area: 'body',
      blockId: e.id,
      start: 0,
      end: m[0].length,
      key: `heading-number|${e.id}|${number}`,
    })
  }
  return findings
}

/** セルフチェック。includeAcknowledged を付けないと、学生が「確認済み」にした指摘は除く */
export function checkReport(report: Report, config: YearConfig, layout?: LayoutInfo | null, includeAcknowledged = false): ReportFinding[] {
  const findings: ReportFinding[] = []
  const num = numbering(report)
  const list = editables(report)
  // 書き間違えやすい語：年度の設定にあればそれを、なければツールに入っている一覧を使う
  const words = config.wordChecks ?? DEFAULT_WORD_CHECKS

  // 抄録の書き出しの文（「先生の許可が出た」で入る「本制作報告書は、」。model/template.ts の abstractOpening と同じ）。
  // 入ったままの段落には「文末に「。」を付ける」を出さない（書き始める前から「直すところ」に出て、続きを打つ間も赤い印が残っていた：学生の試し 5回目 2026-11-01）
  const courseExample = findCourse(config, report.basicInfo.courseId)?.abstractExample
  const opening = ((typeof courseExample === 'string' && courseExample.trim()) || config.abstract.openingExample || '').trim()

  // ---- 文章のルール ----
  // 本文の「参考文献」などの見出しの下は、文献の並び（文ではない）。体言止め・文末の「。」・1文の長さは見ない（届いた声 1208-003）
  const references = referenceParagraphIds(report)
  for (const e of list) {
    const area = AREA_OF_KIND[e.kind]
    const openingOnly = e.kind === 'abstractParagraph' && !!opening && e.text.trim() === opening
    for (const { locked, ...f } of checkText(e.text, words) as TextFinding[]) {
      if (SENTENCE_RULES.includes(f.ruleId) && (!SENTENCE_KINDS.includes(e.kind) || references.has(e.id))) continue
      if (openingOnly && f.ruleId === 'sentence-end') continue
      // 「このままにする」にできるのは、補助のチェックの要確認のうち、正しく使っていることがあるものだけ（ACKABLE_TEXT_RULES）
      const key = f.source === 'supplementary' && !locked && ackableText(f) ? `${f.ruleId}|${e.id}|${e.text.slice(f.start, f.end)}` : undefined
      findings.push({ ...f, area, blockId: e.id, ...(key ? { key } : {}) })
    }
  }

  // 抄録には図表を入れない（依頼者の決まり。2026-10-20）：抄録の文に「図1」「（表2）」などがあれば、書き直してもらう（要確認。抄録だけ）。
  // 本文から貼り付けたときは「（図1）」を除くが、文の中の「図1に示すように」は残るため
  for (const e of list.filter((x) => x.kind === 'abstractParagraph')) {
    for (const m of e.text.matchAll(/[（(][ \t　]*([図表])[ \t　]*([0-9０-９]+)[^（()）\n]*[）)]|(?<![㐀-鿿々])([図表])[ \t　]*([0-9０-９]+)/g)) {
      const label = `${m[1] ?? m[3]}${(m[2] ?? m[4]).replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))}`
      findings.push({
        ruleId: 'abstract-figure-ref',
        severity: 'warning',
        source: 'supplementary',
        title: '抄録に図表の番号がある',
        detail: `抄録には図表を入れません。「${label}」の入った文を書き直してください`,
        area: 'abstract',
        blockId: e.id,
        start: m.index,
        end: m.index + m[0].length,
        key: `abstract-figure-ref|${e.id}|${m[0]}`,
      })
    }
  }

  // 抄録は本文の抜粋（本文にないことを急に書かない：依頼者の指導 2026-10-29。mockups/v75 案A）：本文の文と重なりの少ない文を知らせる
  // （要確認。言い方を変えたまとめの文などは、正しければ「このままにする」）
  for (const a of abstractAwayFromBody(report, config)) {
    findings.push({
      ruleId: 'abstract-source',
      severity: 'warning',
      source: 'supplementary',
      title: '本文にない内容かもしれない文がある',
      // 本文にない語がなければ、言い方が本文と大きく違うと書く（前は理由が書かれなかった：学生の試し 3回目 2026-10-29）
      detail: `「${a.text.slice(0, 14)}…」${a.newWords.length ? `本文にない語：${a.newWords.slice(0, 3).join('・')}。` : '本文と言い方が大きく違います。'}抄録は、本文から抜き出して、言い方を少し整えて書きます`,
      area: 'abstract',
      blockId: a.blockId,
      start: a.start,
      end: a.end,
      key: `abstract-source|${a.text.slice(0, 40)}`,
    })
  }

  // ---- 表紙・基本情報 ----
  const { basicInfo } = report
  const required: [string, string, string][] = [
    ['basic:studentId', basicInfo.studentId, '学籍番号'],
    ['basic:name', basicInfo.name, '氏名'],
    // サブタイトルを使わないコースは、入れなくてよい（依頼者の選択 2026-11-09）
    ...(usesSubtitle(config, basicInfo.courseId) ? [['basic:subtitleInput', basicInfo.subtitleInput, 'サブタイトル'] as [string, string, string]] : []),
  ]
  for (const [blockId, value, label] of required) {
    if (!value.trim()) findings.push(guide('required-field', 'error', `表紙の${label}が入力されていない`, 'cover', { blockId }))
  }
  if (!findCourse(config, basicInfo.courseId)) {
    findings.push(guide('required-field', 'error', 'コースが選ばれていない', 'cover', { blockId: 'basic:course' }))
  }
  // 姓と名の間は全角の空白1つ（model/personName.ts。書き終えたとき・Word から読み込んだときに、ツールがそろえる。
  // ここに出るのは、そろえる前に書いた原稿と、提出前チェックで読んだ Word）。英字の名前のとなりの空白は見ない
  const gap = untidyNameGap(basicInfo.name)
  if (gap) {
    findings.push(
      guide('name-space', 'warning', '姓と名の間は全角の空白にする', 'cover', { blockId: 'basic:name', start: gap.start, end: gap.end, detail: gap.half ? '半角の空白 → 全角の空白（例：文化　花子）' : '空白は1つにする（例：文化　花子）' }),
    )
  }
  // 姓と名の間に空白がない（どこで分けるかはツールに分からないので、学生に入れてもらう。依頼者の選択 2026-10-28 案1）。
  // 姓・名の欄で名を空にしたときも出す（Word の「文化花子」をそのまま姓に入れた・前の原稿の氏名を分けられなかった、が多いため。
  // 名前が1つだけの人は「このままにする」。見直しで分かった：2026-11-04）
  if (nameWithoutSpace(basicInfo.name)) {
    findings.push(guide('name-no-space', 'warning', '姓と名の間に全角の空白を入れる', 'cover', { blockId: 'basic:name', detail: '表紙と抄録の氏名は、姓と名の間を全角の空白1つにそろえます（例：文化　花子）' }))
  }
  // 氏名に数字や「学籍番号」：学籍番号の欄の文までいっしょに入っている（2行ぶんを氏名の欄に貼り付けたなど）。表紙とファイル名がおかしくなる
  const nameText = basicInfo.name.normalize('NFKC')
  if (/[0-9]/.test(nameText) || nameText.replace(/\s/g, '').includes('学籍番号')) {
    findings.push(
      guide('name-text', 'error', '氏名に数字や「学籍番号」が入っている', 'cover', {
        blockId: 'basic:name',
        start: 0,
        end: basicInfo.name.length,
        detail: '氏名の欄には、姓と名だけを入れます（例：文化　花子）。学籍番号は、学籍番号の欄に入れます',
      }),
    )
  }
  // 学籍番号・氏名が、表紙の欄（下線の幅）からはみ出している（組んだ紙面で測る）
  for (const [field, label] of [['studentId', '学籍番号'], ['name', '氏名']] as const) {
    const fit = layout?.coverFields?.[field]
    const value = basicInfo[field]
    if (!fit || fit.ratio <= OVERFLOW_RATIO || !value.trim()) continue
    findings.push(
      guide('cover-field-fit', 'error', `表紙の${label}が長く、欄に入りません`, 'cover', {
        blockId: `basic:${field}`,
        start: 0,
        end: value.length,
        detail: `表紙の欄からはみ出します（今 ${fit.chars}字・${fit.fitChars}字くらいまで入ります）。よけいな字や空白が入っていないかを確かめてください`,
      }),
    )
  }
  // 学籍番号の形：年度の設定の形。なければ、ログインしたアカウントから読むときと同じ形（依頼者の選択 2026-10-29。前は設定がないと確かめず、
  // 「あ」でも表紙が「済み」になった：学生の試し 2026-10-29）
  if (basicInfo.studentId.trim() && !studentIdPattern(config.studentIdPattern).test(basicInfo.studentId.trim().normalize('NFKC').toUpperCase())) {
    // どの形が正しいかを書く（前は題だけで、何を確かめればよいか分からなかった：学生の試し 2026-10-29）
    const shape = config.studentIdPattern ? '' : '（数字2けた＋英字2〜3字＋数字3〜4けた）'
    findings.push(guide('student-id-format', 'warning', '学籍番号の形式を確認する', 'cover', { blockId: 'basic:studentId', detail: `大学のメールアドレスの @ の前と同じ形${shape}か確かめます` }))
  }
  // サブタイトルは、枠の1行に入るまで文字を小さくする（document.ts）。いちばん小さくしても入らないとき（組んだ紙面で測る）。
  // 題目は申告書と同じにする決まりなので、短くするようには言わず、確かめ方と相談先を伝える
  const subtitleFit = layout?.coverSubtitle
  if (subtitleFit && subtitleFit.ratio > OVERFLOW_RATIO && basicInfo.subtitleInput.trim() && usesSubtitle(config, basicInfo.courseId)) {
    findings.push(
      guide('cover-subtitle-fit', 'error', 'サブタイトルが長く、表紙の1行に入りません', 'cover', {
        blockId: 'basic:subtitleInput',
        start: 0,
        end: basicInfo.subtitleInput.length,
        detail:
          `いちばん小さい文字（${COVER_SUBTITLE.minPt}pt）にしても、枠からはみ出します（今 ${subtitleFit.chars}字・${subtitleFit.fitChars}字くらいまで入ります）。` +
          '題目は申告書と同じにする決まりです。申告書のとおりに入力しているか（よけいな字や空白がないか）を確かめ、申告書のとおりでも入らないときは、指導の先生に相談してください',
      }),
    )
  }

  // ---- 抄録 ----
  // 抄録は、先生の許可が出てから書く。書き始めるまでは字数・行数を確かめず、まだ書いていないことだけを知らせる。
  // 抄録のない報告書は提出できないので、エラーにする（まだのところの「先生の許可のあと」。途中の PDF は書き出せて、抄録のページは入らない）
  const chars = abstractCharCount(report)
  const { minChars, maxChars, minLines } = config.abstract
  const abstractStarted = report.abstract.started !== false
  if (!abstractStarted) {
    findings.push(
      guide('abstract-not-started', 'error', '抄録はまだ書いていない', 'abstract', {
        // 先生の許可を使うコース（docs/設計_許可の仕組み.md）は、学生が押すボタンがなく、先生が点検表で許可すると書けるようになる
        detail: findCourse(config, report.basicInfo.courseId)?.permission?.abstract
          ? '本文を書き終えて、先生が点検表で許可すると、抄録のページの「抄録を書き始める」で書き始められます（それまでも PDF を書き出して先生に見せられます。抄録のページは入りません）'
          : '本文を書き終えて、先生のチェックで許可が出たら、抄録のページの「先生の許可が出た」を押して書き始めます（それまでも PDF を書き出して先生に見せられます。抄録のページは入りません）',
      }),
    )
  }
  if (abstractStarted && (chars < minChars || chars > maxChars)) {
    findings.push(
      guide('abstract-length', 'error', `抄録は${minChars}〜${maxChars}字にする`, 'abstract', {
        detail: `現在 ${chars}字。${chars < minChars ? `あと${minChars - chars}字` : `${chars - maxChars}字多い`}`,
      }),
    )
  }
  if (layout && abstractStarted) {
    const lines = layout.abstractLines
    // 行数の上限はなく、1ページに収める（依頼者の判断 2026-10-31。前は手順書の 15〜23行）。はみ出したら、1ページに入る行数と、何行減らすかを書く
    if (layout.abstractPages > 1) {
      const capacity = abstractCapacity(config)
      const detail = lines > capacity ? `現在 ${lines}行（1ページは${capacity}行まで）。${lines - capacity}行多い。文を短くするか、段落をまとめて減らします` : `現在 ${layout.abstractPages}ページ`
      findings.push(guide('abstract-one-page', 'error', '抄録は1ページに収める', 'abstract', { detail }))
    }
    if (lines < minLines) findings.push(guide('abstract-lines', 'error', `抄録は${minLines}行以上にする`, 'abstract', { detail: `現在 ${lines}行。あと${minLines - lines}行以上` }))
  }

  // ---- 本文 ----
  const bodyPages = layout ? countedBodyPages(report, layout, usesChapterJoin(config, report.basicInfo.courseId)) : 0
  if (layout && bodyPages < config.body.minPages) {
    findings.push(
      guide('body-pages', 'error', `本文はA4で${config.body.minPages}ページ以上にする`, 'body', {
        detail: `現在 ${bodyPages}ページ（引用・参考文献のページは含めない）`,
      }),
    )
  }
  // 画像の枚数（1ページあたりの目安）は確かめない（依頼者の判断 2026-10-27：実際には決まりにしていない。管理ページの「画像の目安」ごと外した）
  for (const e of list) {
    if (!e.text.trim() && ['chapter', 'subheading', 'figureCaption', 'tableCaption'].includes(e.kind)) {
      const what = e.kind === 'subheading' ? subheadingName(report, e.id) : { chapter: '大見出し', figureCaption: '図のタイトル', tableCaption: '表のタイトル' }[e.kind as string]
      findings.push(guide('required-text', 'error', `${what}が入力されていない`, 'body', { blockId: e.id }))
    }
  }

  // 書き忘れ：まだ何も書いていない段落（ひな形の「書くことの説明」だけが残っている段落・ひな形の書き出しの文のままの段落：mockups/v111）。
  // 説明のない空の段落（Enter を押して何も書かなかったときなどに残るもの）は、学生が「削除」で消す（指摘を押すとその段落が開き、道具・書く欄に「削除」が出る）
  for (const block of report.body.flatMap((c) => c.blocks)) {
    if (block.type === 'paragraph' && (!contentToText(block.content, num).trim() || untouchedStarter(block))) {
      findings.push({
        ruleId: 'paragraph-empty',
        severity: 'warning',
        source: 'supplementary',
        title: block.hint ? 'まだ書いていない段落がある' : '空の段落がある',
        detail: block.hint ?? '「削除」で、この空の段落を消します',
        area: 'body',
        blockId: block.id,
      })
    }
  }

  // 表のセル：見出しの行の空欄はエラー。ほかの空いているセル（画像もない）は注意。
  // コースの設定「表の空の行」（使わない行は、空のままでよい）のときは、どこかの行を書いた表の、まるごと空の行は数えない（使わなかった枠：unusedRows）
  const blankRowsOk = findCourse(config, report.basicInfo.courseId)?.blankRowsOk === true
  const unusedOf = (table: TableBlock) => (blankRowsOk ? unusedRows(table) : new Set<TableRow>())
  for (const block of report.body.flatMap((c) => c.blocks)) {
    if (block.type !== 'table') continue
    const unused = unusedOf(block)
    block.rows.forEach((row, i) => {
      if (unused.has(row)) return
      for (const c of row.cells) {
        if (c.text.trim() || c.imageId) continue
        if (i === 0) findings.push(guide('required-text', 'error', '表の見出しが入力されていない', 'body', { blockId: c.id }))
        else findings.push({ ruleId: 'table-cell-empty', severity: 'warning', source: 'supplementary', title: '表に空いているセルがある', area: 'body', blockId: c.id })
      }
    })
  }

  // 図表の番号を手で書いている：「図を入れる」「表を入れる」で入れた（図n）は図表とつながっていて、番号が自動でそろう。
  // 手で書いた（図n）も、その番号の図表があれば確定したときにつながる。つながらずに文字のまま残ったものを知らせる
  const manual = /[（(]\s*([図表])\s*([0-9０-９]+)\s*[）)]|(?<![㐀-鿿々])([図表])([0-9０-９]+)/g
  for (const block of report.body.flatMap((c) => c.blocks)) {
    if (block.type !== 'paragraph') continue
    let offset = 0
    for (const node of block.content) {
      const length = contentToText([node], num).length
      if (node.type === 'text') {
        for (const m of node.text.matchAll(manual)) {
          const kind = (m[1] ?? m[3]) as '図' | '表'
          const n = Number((m[2] ?? m[4]).replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)))
          const exists = (kind === '表' ? num.tableByNumber : num.figureByNumber).has(n)
          if (!exists) continue
          findings.push({
            ruleId: 'manual-ref',
            severity: 'error',
            source: 'supplementary',
            title: `${kind}の番号を手で書いている`,
            // 「（図3）」の形で書いてあっても、つながっていないことがある（書いたあとに図を入れた）。その段落を押して書き終えると、つながる
            detail: `この段落を押して書き終えると（Esc・ほかの所を押す）、${kind}${n}とつながります。「${kind}${n}」の形でないときは「（${kind}${n}）」と打ち直します（つながると、番号が自動でそろいます）`,
            area: 'body',
            blockId: block.id,
            start: offset + m.index,
            end: offset + m.index + m[0].length,
          })
        }
      }
      offset += length
    }
  }

  // 改ページ：ページの半分以上が空いている（ページ数を増やすためだけの改ページになっていないか）。
  // ひな形の改ページで、その前（同じ章の、前の改ページか章の初めから）にまだ書いていないひな形の段落があるうちは出さない
  // （書き始めたばかりで空いているのは当たり前のため。書き始めたら、ふつうに確かめる。依頼者の判断）
  const unwrittenBefore = (breakId: string): boolean => {
    for (const chapter of report.body) {
      const at = chapter.blocks.findIndex((x) => x.id === breakId)
      if (at < 0) continue
      for (let i = at - 1; i >= 0; i--) {
        const x = chapter.blocks[i]
        if (x.type === 'pageBreak') break
        if (x.type === 'paragraph' && x.hint && (!contentToText(x.content, num).trim() || untouchedStarter(x))) return true
      }
      return false
    }
    return false
  }
  for (const b of layout?.pageBreaks ?? []) {
    if (b.emptyRatio > 0.5 && !unwrittenBefore(b.id)) {
      findings.push({
        ruleId: 'page-break-gap',
        severity: 'warning',
        source: 'supplementary',
        title: '改ページで、ページの半分以上が空いている',
        detail: `ページの約${Math.round(b.emptyRatio * 10) * 10}%が空いています。改ページが要るか確かめましょう`,
        area: 'body',
        blockId: b.id,
      })
    }
  }

  // 図表：画像、本文中での参照（リンクになった参照も、手で書いた「表1」も、文字列として数える）
  const referenced = new Set<string>()
  for (const e of list.filter((x) => x.kind === 'paragraph')) {
    for (const m of e.text.matchAll(/([図表])\s*([0-9０-９]+)/g)) {
      const id = (m[1] === '表' ? num.tableByNumber : num.figureByNumber).get(Number(m[2].normalize('NFKC')))
      if (id) referenced.add(id)
    }
  }
  for (const block of report.body.flatMap((c) => c.blocks)) {
    if (block.type === 'figureRow') {
      for (const f of block.figures) {
        const n = num.numbers.get(f.id)
        if (!f.imageId) findings.push(guide('figure-image', 'error', `図${n}の画像が入っていない`, 'body', { blockId: f.id }))
        if (!referenced.has(f.id))
          findings.push(guide('figure-unreferenced', 'error', `本文中に「図${n}」または「（図${n}）」を入れる`, 'body', { blockId: f.id, detail: unreferencedDetail('図', n) }))
      }
    } else if (block.type === 'table') {
      const n = num.numbers.get(block.id)
      if (!referenced.has(block.id))
        findings.push(guide('table-unreferenced', 'error', `本文中に「表${n}」または「（表${n}）」を入れる`, 'body', { blockId: block.id, detail: unreferencedDetail('表', n) }))
      // 素材表（見出しに「生地見本」の列がある表）：生地見本に写真を入れる
      const swatch = swatchColumn(block)
      if (swatch >= 0) {
        const unused = unusedOf(block)
        for (const row of block.rows.slice(1)) {
          if (unused.has(row)) continue
          const c = row.cells[swatch]
          if (c && !c.imageId) findings.push(guide('swatch-image', 'error', '素材表の生地見本に写真を入れる', 'body', { blockId: c.id }))
        }
      }
    }
  }
  // 図の順番：本文で出てくる順に並べる（依頼者の要望 2026-10-24）。紙面の順に見て、前の図より先に本文に出てくる図を知らせる
  // （図の番号は紙面の順に付くので、本文では「（図2）」が「（図1）」より先に出てくる）
  const mentions = figureMentionOrder(report)
  let latest: { at: number; n: number } | null = null
  for (const f of report.body.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'figureRow' ? b.figures : []))) {
    const at = mentions.get(f.id)
    const n = num.numbers.get(f.id) ?? 0
    if (at === undefined) continue
    if (latest && at < latest.at) {
      findings.push(guide('figure-order', 'error', `図${latest.n}と図${n}を、本文で出てくる順に並べる`, 'body', { blockId: f.id, detail: `本文では「（図${n}）」が「（図${latest.n}）」より先に出てきます。図${n}を押して「上へ」で前に動かすか、本文の書く順を直します` }))
      continue
    }
    latest = { at, n }
  }
  // 図の場所：図が、本文で「（図n）」と書いた段落と違う見出し（中見出し・大見出し）の下にある（依頼者の選択 2026-11-10。
  // Word から写した原稿で、ⅱ で（図2）と書き、図は ⅲ の下に入れていた）。図を指した段落が、同じ見出しの下に1つでもあればよい
  // （「まとめ」でもう一度指す、など）。正しく置いていることもあるので要確認（学生が「このままにする」で外せる）。
  // 直し方は、図を押して「段落の下へ移す」（見出しを越えて動かせるのは、この図だけ：editor/reportOps.ts の misplacedFigureRow）
  {
    const sections = bodySections(report)
    const sectionName = (key: string) => {
      const [ci, sub] = key.split('-').map(Number)
      const chapter = report.body[ci]
      if (sub === undefined) return `${chapterLabel(ci)}${chapter?.title ?? ''}`
      const heading = chapter?.blocks.filter((x) => x.type === 'subheading' && !x.level)[sub]
      return `${subheadingLabel(sub)}${heading?.type === 'subheading' ? heading.title : ''}`
    }
    for (const row of report.body.flatMap((c) => c.blocks)) {
      if (row.type !== 'figureRow' || !row.figures.length) continue
      const at = misplacedFigureRow(report, row.figures[0].id, sections)
      if (!at) continue
      const label = row.figures.map((f) => `図${num.numbers.get(f.id)}`).join('・')
      findings.push({
        ruleId: 'figure-section',
        severity: 'warning',
        source: 'supplementary',
        title: `${label}が、本文で指した段落と違う見出しの下にある`,
        detail: `本文で指しているのは「${sectionName(at.refSection)}」の段落ですが、${label}は「${sectionName(at.rowSection)}」の下にあります。パソコンで図を押し、「段落の下へ移す」で、指した段落のすぐ下へ移します`,
        area: 'body',
        blockId: row.figures[0].id,
        key: `figure-section|${row.id}|${at.refSection}|${at.rowSection}`,
      })
    }
  }
  // 存在しない図表の番号（削除された図への参照「図?」や、手で書いた「（図9）」）
  for (const e of list.filter((x) => x.kind === 'paragraph')) {
    for (const m of e.text.matchAll(/[（(]?([図表])\s*([0-9０-９]+|\?)[）)]?/g)) {
      if (/[㐀-鿿々]/.test(e.text[m.index - 1] ?? '') && !m[0].startsWith('（') && !m[0].startsWith('(')) continue
      const exists = m[2] !== '?' && (m[1] === '表' ? num.tableByNumber : num.figureByNumber).has(Number(m[2].normalize('NFKC')))
      if (!exists)
        findings.push(
          guide('reference-missing', 'error', `「${m[0]}」の${m[1]}がない`, 'body', {
            blockId: e.id,
            start: m.index,
            end: m.index + m[0].length,
            // 「図?」：消した図表を、文の中で指していた所（消すと文が崩れるので、文字にして残している）
            detail:
              m[2] === '?'
                ? `消した${m[1]}を指していた所です。文を書き直すか、「${m[1]}を入れる」で${m[1]}を入れ直します`
                : '図は「図を入れる」、表は「表を入れる」（スマホは「図」「表」）で入れます。前に入れた図表を指すときは、その番号を（図1）のように書くと自動でつながります',
          }),
        )
    }
  }

  // ---- 引用・参考文献 ----
  report.references.forEach((ref, i) => {
    const missing =
      ref.type === 'book'
        ? [['著者名', ref.author], ['書名', ref.title], ['出版社', ref.publisher], ['出版年', ref.year]]
        : [['サイト名', ref.siteTitle], ['アドレス（URL）', ref.url], ['参照日', ref.accessedOn]]
    for (const [label, value] of missing) {
      if (!value.trim()) findings.push(guide('reference-field', 'error', `引用・参考文献の${label}が入力されていない`, 'references'))
    }
    // 出版年は西暦の4桁（和暦は西暦に直して載せる。それでも4桁にならなければ、そのまま載ると間違うので指摘する）
    if (ref.type === 'book' && ref.year.trim() && !/^\d{4}$/.test(yearDigits(ref.year)))
      findings.push(guide('reference-year', 'error', '引用・参考文献の出版年は、西暦の4桁で入れる', 'references', { detail: `今は「${ref.year.trim()}」（例：2019）` }))
    // 絵文字：本文と同じく指摘する（Web サイトの名前を、ブラウザのタブから写したときなど）
    const emoji = (ref.type === 'book' ? [ref.author, ref.title, ref.publisher, ref.pages] : [ref.siteTitle, ref.url]).flatMap(findEmoji).join('')
    if (emoji) {
      findings.push({
        ruleId: 'emoji',
        severity: 'error',
        source: 'supplementary',
        title: EMOJI_TITLE,
        detail: `${i + 1}つ目の文献の「${emoji}」を消す`,
        area: 'references',
      })
    }
  })

  // ---- 作品写真 ----
  // ページに載るのは先頭から layout 枚（枚数を減らしても、後ろの写真は消さずに残している）。
  // 何ページかあるとき（mockups/v38 案A）：写真のないページは PDF に入らない（pdf/exportPages.ts）ので、まだのところで知らせる（photos-empty-page）。
  // 空いている枠は、写真の入っているページだけ、ページごとに知らせる
  const pages = report.workPhotos
  const counts = pages.map(pagePhotoCount)
  const many = pages.length > 1
  if (counts.every((n) => n === 0)) findings.push(guide('photos-required', 'error', '作品写真を入れる', 'photos', many ? { photoPage: 0 } : {}))
  else
    pages.forEach((page, k) => {
      const n = counts[k]
      if (n === 0) findings.push(guide('photos-empty-page', 'warning', `作品写真の${k + 1}ページ目が空`, 'photos', { photoPage: k, detail: '写真を入れるか、このページを消す（空のページは PDF に入りません）' }))
      else if (n < page.layout)
        // 空いた枠は、わざと残すこともあるので「このままにする」にできる（目印は、ページ・並べ方・枚数で決める。並べ方・枚数を変えると、また知らせる。依頼者の選択 2026-10-25）
        findings.push(guide('photos-empty-slot', 'warning', '作品写真のページに空いている枠がある', 'photos', { detail: `${many ? `${k + 1}ページ目：` : ''}${page.layout}枚の配置に${n}枚`, key: `photos-empty-slot|${k}|${page.layout}|${n}`, ...(many ? { photoPage: k } : {}) }))
    })

  if (includeAcknowledged) return findings
  const acknowledged = new Set(report.acknowledged ?? [])
  return findings.filter((f) => !f.key || !acknowledged.has(f.key))
}
