import { pageMargins, textHeightMm, textWidthMm, type PageMargins } from './pageGeometry'

/**
 * 本文ページの組版 CSS。手順書の書式をここで決める。
 * - A4、余白は年度の設定（はじめは 上下25mm・左右30mm。layout/pageGeometry.ts。手順書は 上・下・右25mm、左35mm）
 * - 11pt、1行38字（字間で調整）、1ページ38行（行送りで調整。上下25mm のとき 18.4pt）。余白を変えても38字×38行のまま
 * - 禁則（行頭の小書き仮名・長音を禁止）、句読点のぶら下げ、和欧間のすき間（Word の既定に合わせる）
 */

export const FONT_SIZE_PT = 11
const CHARS_PER_LINE = 38
const MM_TO_PT = 72 / 25.4
/** Word テンプレートの行送り（368twip）。上下25mm（本文の高さ 247mm）のとき */
const WORD_LINE_PITCH_PT = 18.4

/** chars 字ちょうどで、widthMm の1行が埋まる字間（pt）。丸め誤差で1字少なく落ちないよう、わずかに切り捨てる */
export function fillSpacingPt(widthMm: number, chars: number, fontPt: number): number {
  return Math.floor(((widthMm * MM_TO_PT - chars * fontPt) / chars) * 1000) / 1000
}
/** 本文の字間（38字ちょうどで1行が埋まる。左右30mm・25mm＋35mm のとき 0.189pt） */
export const letterSpacingPt = (m: PageMargins = pageMargins()) => fillSpacingPt(textWidthMm(m), CHARS_PER_LINE, FONT_SIZE_PT)
/** 本文の行送り（38行ちょうどで本文の領域が埋まる。上下25mm のとき Word のひな形と同じ 18.4pt） */
export const linePitchPt = (m: PageMargins = pageMargins()) => Math.round(((WORD_LINE_PITCH_PT * textHeightMm(m)) / 247) * 1000) / 1000
/**
 * 表の行の高さ「写真が入る高さ」の、見出しの行のほかの行の高さ（mm）。映画・舞台衣装デザイナーコースの Word の素材表の行（1957twip）と同じ。
 * 見出しの行と6行で、ページの大部分を使う枠になる（依頼者の選択 2026-10-22 案A）
 */
export const PHOTO_ROW_MM = 34.5
/** その行のセルの画像の高さの上限（mm）。行の高さから、セルの上下の余白（2pt ずつ）・画像の下の余白（1mm）・枠線の分を引いて、少しゆとりを残す */
export const PHOTO_IMAGE_MM = 31

/** 前のページに詰めた大見出しの上の空き（行の数。プロデューサー・ジャーナリストコースの先生の選択 2026-12-10：2行あける） */
const CHAPTER_JOIN_GAP_LINES = 2

/** 本文ページの組版 CSS（余白 m で。省略はいまの余白） */
export function reportCss(m: PageMargins = pageMargins()): string {
  const LINE_PITCH_PT = linePitchPt(m)
  const LETTER_SPACING_PT = letterSpacingPt(m)
  return `
@page {
  size: A4;
  margin: ${m.top}mm ${m.side}mm ${m.bottom}mm;
  @bottom-center {
    content: counter(page);
    font-family: 'BIZ UDMincho', serif;
    font-size: ${FONT_SIZE_PT}pt;
    vertical-align: top;
    padding-top: 10mm;
  }
}

:root {
  font-family: 'BIZ UDMincho', serif;
  font-size: ${FONT_SIZE_PT}pt;
  line-height: ${LINE_PITCH_PT}pt;
}

body {
  margin: 0;
  text-align: justify;
  text-justify: inter-character;
  letter-spacing: ${LETTER_SPACING_PT}pt;
  line-break: strict;
  hanging-punctuation: allow-end;
  text-autospace: normal;
  text-spacing-trim: normal;
  /* テンプレートは「改ページ時1行残して段落を区切らない」がオフ */
  widows: 1;
  orphans: 1;
}

/* 長い URL など、途中で折り返せない英数字の並びも、紙の右端で切れないよう、行の終わりで折り返す */
p, li {
  overflow-wrap: anywhere;
}

/* 本文の「（図1）」「（表1）」は、途中で行を分けない */
.fig-ref {
  white-space: nowrap;
}

h1, h2 {
  font: inherit;
  margin: 0;
  /* 見出しだけがページの最後に取り残されないようにする */
  break-after: avoid;
}

/* 大見出しは改ページして始める（舞台衣装コースのやり方に合わせたもの。学科全体の決まりではない：依頼者 2026-12-10） */
h1.chapter:not(:first-child) {
  break-before: page;
}

/* 前のページに続けて組む大見出し（コースで詰めるとき。学生が「次のページへ」を押したものは除く：Chapter.joined。依頼者 2026-12-10）。上をあける */
h1.chapter.joined:not(:first-child) {
  break-before: auto;
  margin-top: ${CHAPTER_JOIN_GAP_LINES * LINE_PITCH_PT}pt;
}

h2.subheading {
  margin-top: ${LINE_PITCH_PT}pt;
}

h1.chapter + h2.subheading {
  margin-top: 0;
}

/* 小見出し（（1））：中見出しの下の見出し。前を1行あけず、本文に続けて置く（見出しを大・中・小の3つにした：依頼者の選択 2026-11-03） */
h2.subheading.minor {
  margin-top: 0;
}

/* 学生が入れた改ページのすぐ後の中見出しも、ページのいちばん上から始める（Word のひな形と同じ。改ページの後は、上の余白がそのまま残るため） */
.page-break + h2.subheading {
  margin-top: 0;
}

/* 章の終わりの目印（bodyHtml.ts）。高さを持たない */
.flow-end {
  height: 0;
}

/* 学生が入れた改ページ：この後ろは次のページから始める */
.page-break {
  break-after: page;
  height: 0;
}

/* 章のいちばん最後の改ページ（次の章・本文の終わりは、もう次のページから始まる）：改ページしない（bodyHtml.ts の renderChapter） */
.page-break.end {
  break-after: auto;
}

/* 中見出しの下に本文が3行以上入らないときは、中見出しごと次のページへ送る（見出しの下に1〜2行だけ残さない） */
h2.subheading + p {
  orphans: 3;
}

p {
  margin: 0;
  text-indent: calc(1em + ${LETTER_SPACING_PT}pt);
}

/* 図のまとまり（段落のすぐ下）。2枚ずつの段に分け、段の途中では改ページしない */
.figure-group {
  margin: ${LINE_PITCH_PT}pt 0;
}

/*
 * 段落のすぐ下に入りきらない図のまとまりは、次のページの上へ送り、後ろの文章で今のページを埋める。
 * 送るまとまりは、組んだ結果を見て figureFloat.ts が選ぶ（入りきるものまで送ると、段落より上に出てしまうため）
 */
.figure-group.deferred {
  float: block-start;
  float-reference: page;
  margin: 0 0 ${LINE_PITCH_PT}pt;
}

.figure-row {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  column-gap: 8mm;
  break-inside: avoid;
}

.figure-row + .figure-row {
  margin-top: ${LINE_PITCH_PT / 2}pt;
}

figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

figure img {
  display: block;
}

/* トリミングした図：範囲の形の枠の中に写真の全体を置き、範囲の外を隠す（bodyHtml.ts の renderFigure。mockups/v94 案2） */
figure .fig-crop {
  display: block;
  position: relative;
  overflow: hidden;
}

figure .fig-crop > img {
  position: absolute;
  max-width: none;
}

/*
 * 図の枠（コースの設定で、本文の図に枠をつけるとき：document.ts の bodyClass。学生が外した図は data-no-frame）。
 * 写真のふちの内側に線を引く（outline を内側へずらす）ので、図の大きさも紙面の組み方も変わらない。
 * 線は限りなく黒に近い灰色の 0.5pt（依頼者の選択 2026-12-09 mockups/v139 案A＋色）
 */
section.body.frames figure:not([data-no-frame]) > img,
section.body.frames figure:not([data-no-frame]) > .fig-crop {
  outline: 0.5pt solid #333;
  outline-offset: -0.5pt;
}

figcaption,
.table-caption {
  text-align: center;
  text-indent: 0;
  margin-top: ${LINE_PITCH_PT / 2}pt;
}

.data-table {
  margin: 0 0 ${LINE_PITCH_PT}pt;
}

/* 短い表（bodyHtml.ts の KEEP_TABLE_ROWS 行まで）は、ページの終わりで分けずに、まるごと次のページへ送る */
.data-table.keep {
  break-inside: avoid;
}

/* 章の中身の最後の表・図のまとまり（bodyHtml.ts の lastBlockHtml）：下の余白をなくす（次の章は新しいページから始まる。余白のせいで、章の終わりの目印だけが次のページへ送られ、空のページができないように） */
.data-table.chapter-last,
.figure-group.chapter-last {
  margin-bottom: 0;
}

/* 表のタイトルは表の上。表と別のページに分かれないようにする */
.data-table .table-caption {
  margin: 0;
  break-after: avoid;
}

.data-table table {
  width: 100%;
  border-collapse: collapse;
}

/* 列の幅：そろえる（同じ幅）／中身に合わせる */
.data-table table.widths-equal {
  table-layout: fixed;
}

.data-table table.widths-auto {
  table-layout: auto;
}

/* 列の幅：自分で決める（列ごとの幅は、表の colgroup に % で書く：bodyHtml.ts の renderTable）。
   狭くした列でも、最後の行が1字だけにならないように組む（中身に合わせると同じ。使えないブラウザでは今までどおり） */
.data-table table.widths-custom {
  table-layout: fixed;
}

.data-table table.widths-custom th,
.data-table table.widths-custom td {
  text-wrap-style: pretty;
}

.data-table th,
.data-table td {
  border: 0.75pt solid #000;
  font-weight: normal;
  text-align: center;
  vertical-align: middle;
  text-indent: 0;
  padding: 2pt 4pt;
  white-space: pre-line;
}

.data-table tr {
  break-inside: avoid;
}

/* 列の幅「中身に合わせる」の表：短い字のセル（.nw。字数の上限は列の数で決める：bodyHtml.ts の noWrapLimit）は折り返さない。
   前は、長い字の列に幅を取られた列で「使用箇／所」のように1字だけの行ができた。折り返しは長い字のセルが受け持つ。
   折り返すセルも、最後の行が1字だけにならないように組む（text-wrap-style: pretty。使えないブラウザでは今までどおり）。
   列の幅「そろえる」の表は変えない */
.data-table table.widths-auto th,
.data-table table.widths-auto td {
  text-wrap-style: pretty;
}

.data-table table.widths-auto .nw {
  white-space: pre;
}

/* セルの画像（生地見本など）：セルの幅に合わせて縮め、縦に長くなりすぎないようにする */
.data-table td img,
.data-table th img {
  display: block;
  max-width: 100%;
  max-height: 40mm;
  margin: 0 auto 1mm;
  object-fit: contain;
}

/* 行の高さ「写真が入る高さ」：見出しの行のほかの行を、生地見本の写真が入る高さにする（中身が多い行は、その行だけ高くなる）。
   セルの画像は、その高さの行に入る大きさまで縮める（行の高さが変わらないように） */
.data-table table.heights-photo > tbody > tr {
  height: ${PHOTO_ROW_MM}mm;
}

.data-table table.heights-photo td img {
  max-height: ${PHOTO_IMAGE_MM}mm;
}

/* セルの画像を「切り抜く」：マスの幅いっぱい・写真が入る高さに広げ、選んだ位置を見せる（object-position は bodyHtml.ts） */
.data-table td img.crop,
.data-table th img.crop {
  width: 100%;
  max-width: none;
  height: ${PHOTO_IMAGE_MM}mm;
  max-height: none;
  object-fit: cover;
}
`
}
