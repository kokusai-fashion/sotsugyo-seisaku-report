import { addCheckMarks, CHECK_MARK_TEXT, TRIAL_MARK_TEXT } from '../pdf/checkMark'
import type { FinalGate } from '../drive/checkStatus'
import { useEffect, useMemo, useRef, useState } from 'react'
import { usesChangeMarks, type YearConfig } from '../config'
import { countOf, exportNote, type ProgressRow } from '../checker/progress'
import type { ReportFinding } from '../checker/reportChecks'
import { deviceName } from '../drive/device'
import type { EditorSnapshot, ReportEditor } from '../editor/reportEditor'
import { buildPdf, downloadPdf, saveMode, sharePdf, sizeText, thumbnail, type BuiltPdf } from '../pdf/exportPdf'
import { chapterNotStarted } from '../editor/reportOps'
import { chapterLabel } from '../layout/bodyHtml'
import { skippedPages } from '../pdf/exportPages'
import { chosenText, describePages, parsePageChoice, type ChosenPages } from '../pdf/pageChoice'
import { drawMarks, findChanges, markedPages, planMarks } from '../pdf/changeMarks'
import type { PdfText } from '../pdf/pdfTexts'
import { Spinner } from './Busy'
import { checkSummary, goToTarget, pdfErrorsOfFixes } from './checkSummary'
import { Modal } from './dialogs'
import { Icon } from './icons'
import { AREA_LABELS } from './labels'
import type { PdfErrors } from '../drive/pdfCopy'
import type { DrivePdfState } from './useDrivePdf'
import { Keep } from './keepPhrases'

/** 前に PDF を作った日（「12月10日」）と、日時（「12月10日 14:20」） */
const dayLabel = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}
const dateTimeLabel = (iso: string) => {
  const d = new Date(iso)
  return `${dayLabel(iso)} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}
/** ページの短い名前を、窓に出す形に（「本文1・5ページ」→「本文 1・5ページ」、「本文1-2ページ」→「本文 1〜2ページ」） */
const shortPages = (tag: string) => tag.replace(/(本文|参考文献)(\d)/g, '$1 $2').replace(/(\d)-(\d)/g, '$1〜$2')

/** 保存の画面が開くのを待つ長さ（これを過ぎたら「保存しました」にする。保存の画面を出さずに「ダウンロード」へ保存するブラウザのため） */
const SAVE_WAIT_MS = 4000

/**
 * 「PDFを書き出す」の窓（mockups/v28 案C「窓の中で、できたページを見せる」）。
 * PDF をツールの中で作る（進み具合と、できたページの小さな絵が1枚ずつ並ぶ）→ できた。
 * パソコン・Android は、できたらそのまま「ダウンロード」に保存する。iPhone・iPad は「保存する」を押して、共有の画面から保存する。
 * パソコン・Android は、ブラウザが保存の画面を開くまで数秒かかることがあるので、その間は「保存の画面を開いています…」と出し、
 * 保存の画面が開いたら（窓のフォーカスが外れたら）か、約4秒で「保存しました」にする（依頼者の判断 2026-10-19 案A）。
 * ドライブにログインして使っているときは、同じ PDF を自分のドライブの「卒業制作報告書」フォルダにも置き、できた窓に1行で知らせる（app/useDrivePdf.ts）。
 * PDF は1つだけ（依頼者の判断 2026-10-19）：前の「下書きの PDF」（透かし入り）と、提出用の PDF の前の3つの確かめ（チェック欄）はなくした。
 * 直すところ・まだのところが残っているときは、右の欄と同じ言葉で一覧にし（押すと、その場所へ）、提出の前に直すよう伝える。そのまま書き出すこともできる。
 * 作れなかったとき・うまくいかないときのために、今までの印刷の画面から保存する道も残す（窓の左下）
 */

/** 印刷の画面での PDF の保存のしかた（端末とブラウザによって、印刷の画面が違う） */
function PrintSteps() {
  const device = deviceName()
  if (/^(iPhone|iPad)/.test(device)) {
    return (
      <ul>
        <li>
          印刷の画面の右上（または下）の <b>共有のボタン（四角に上向きの矢印）</b> を押し、<b className="nb">「"ファイル"に保存」</b> を選ぶ
        </li>
        <li>保存する場所（「iCloud Drive」や「このiPhone内」など）を選んで「保存」</li>
        <li>うまく保存できないときは、パソコンで書き出してください</li>
      </ul>
    )
  }
  if (/^Android/.test(device)) {
    return (
      <ul>
        <li>
          上のプリンターを <b>「PDF 形式で保存」</b> にする
        </li>
        <li>
          用紙サイズ：<b>A4</b>　→　<b>PDF のボタン</b> を押して保存
        </li>
      </ul>
    )
  }
  if (/^Mac・Safari/.test(device)) {
    return (
      <ul>
        <li>
          「詳細を表示」を押し、用紙サイズ：<b>A4</b>　「背景をプリント」：<b>チェックを入れる</b>　「ヘッダとフッタをプリント」：<b>チェックを外す</b>
        </li>
        <li>
          左下の <b>「PDF」</b> から <b>「PDF として保存」</b> を選ぶ
        </li>
      </ul>
    )
  }
  return (
    <ul>
      <li>
        送信先：<b>{/Edge/.test(device) ? 'PDF として保存' : 'PDF に保存'}</b>
      </li>
      <li>
        用紙サイズ：<b>A4</b>　／　倍率：<b>既定（100%）</b>
      </li>
      <li>
        詳細設定の「ヘッダーとフッター」：<b>オフ</b>　「背景のグラフィック」：<b>オン</b>
      </li>
    </ul>
  )
}

/** 印刷の画面で選ぶことと、ファイル名（作れなかったとき・うまくいかないとき） */
function PrintGuide({ fileName }: { fileName: string }) {
  return (
    <div className="print-guide">
      <b>印刷の画面で、次のように選んでください（{deviceName()}）</b>
      <PrintSteps />
      ファイル名は「<span className="fn">{fileName}</span>」になります。保存したら PDF を開いて、ページの数と写真を確かめてください。
    </div>
  )
}

/** 保存するファイルの名前と、保存する場所（または、ページの数と大きさ） */
function FileBox({ fileName, note }: { fileName: string; note: string }) {
  return (
    <div className="pdf-file">
      {Icon.pdf}
      <div>
        <b className="fn">{fileName}</b>
        <small>
          <Keep text={note} />
        </small>
      </div>
    </div>
  )
}

/**
 * 自分のドライブにも置いたこと（置いている途中・置いた）の1行。置かない・置けなかったときは出さない。
 * 狭い画面では言葉の切れ目で折り返す（1字だけ次の行に残らないように）
 */
function DriveLine({ state }: { state: DrivePdfState }) {
  if (!state) return null
  return (
    <p className={`pdf-drive ${state}`} role="status">
      <i aria-hidden="true">{state === 'done' && Icon.check}</i>
      <span>
        <span>ドライブの「卒業制作報告書」</span>
        <span>フォルダにも</span>
        <span>{state === 'done' ? '置きました' : '置いています…'}</span>
      </span>
    </p>
  )
}

/** できたページの小さな絵（できていないページは空の枠、いま作っているページは枠を光らせる） */
/** labels：ページを選んで作ったときの、各ページの名前（「本文 3」。なければ 1, 2, 3…） */
function Thumbs({ urls, total, labels }: { urls: string[]; total: number; labels?: string[] }) {
  return (
    <div className="pdf-thumbs" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <figure key={i}>
          {urls[i] ? <img src={urls[i]} alt="" /> : <span className={`tile${i === urls.length ? ' now' : ''}`} />}
          {labels?.[i] ?? i + 1}
        </figure>
      ))}
    </div>
  )
}

type Phase =
  | { kind: 'start' }
  | { kind: 'build'; total: number }
  // partial：ページを選んで作った確かめ用の PDF（すべてのページのときは null）。colored：直したところに色を付けた確かめ用の PDF の、比べる元の日（付けないときは null）
  | { kind: 'done'; pdf: BuiltPdf; saved: '' | 'shared' | 'fallback'; partial: ChosenPages | null; colored: string | null }
  | { kind: 'error'; message: string }

interface Props {
  editor: ReportEditor
  snap: EditorSnapshot
  config: YearConfig
  onClose: () => void
  /** 「PDF を保存する（作る）」を押したとき（押した処理の中で呼ぶ。ドライブの許可が切れそうなら延ばしておく。app/usePdfCopy.ts） */
  onStart?: () => void
  /** PDF ができたとき（作り直さずに、同じ PDF の控えを先生のドライブのフォルダに送る。app/usePdfCopy.ts。自分のドライブにも置く。app/useDrivePdf.ts） */
  onBuilt?: (pdf: BuiltPdf, errors: PdfErrors) => void
  /** 確かめ用の PDF（ページを選んだ・色を付けた）ができたとき（先生のフォルダには原稿の写しだけを送る：usePdfCopy の onChecked） */
  onChecked?: () => void
  /** 自分のドライブの「卒業制作報告書」フォルダにも置いている途中・置いた（できた窓に1行で出す。置かないときは null） */
  drivePdf?: DrivePdfState
  /** ページを読み込み直す（書いたものを保存してから。PDF を作る部品を読み込めなかったとき。App.tsx の reloadTool） */
  onReload?: () => void
  /** 最終提出の許可（先生の許可を使うコース。drive/checkStatus.ts の finalGateOf。なければ今のまま） */
  finalGate?: FinalGate
  /**
   * 前に「すべてのページ」で作った PDF のときの文（新しい順。app/usePdfTexts.ts の load）。直したところに色を付ける PDF の比べる元。
   * コースのスイッチ（直したところの色）が入っているときだけ使う。お試し・原稿の写しでは渡さない
   */
  loadPdfTexts?: (studentId: string) => Promise<PdfText[]>
}

/**
 * 最終提出の許可の知らせ（先生の許可を使うコースだけ。mockups/v108 ②）。
 * 許可の前は赤（この PDF は点検用）、許可のあとは緑（提出用）。許可のあとに書き換えたら一言添える（許可は残る）
 */
function FinalNote({ gate }: { gate: FinalGate }) {
  if (gate.kind === 'off') return null
  if (gate.kind === 'before')
    return (
      <div className="pdf-perm wait" role="note">
        <span className="mark">{CHECK_MARK_TEXT}</span>
        <b>最終提出の許可は、まだ出ていません</b>
        <p>
          <Keep text="この PDF は点検用です。各ページの右上に「点検用」の印が入ります。途中の点検には、このまま使えます。教務課へは、先生の許可のあとに作る PDF を出します。" />
        </p>
      </div>
    )
  return (
    <>
      <div className="pdf-perm ok" role="note">
        <span className="okmark">{Icon.check}</span>
        <b>最終提出の許可が出ています{gate.by ? `（${gate.by}）` : ''}</b>
        <p>
          <Keep text="印のない、提出用の PDF を作ります。教務課の提出フォームから、この PDF を出してください。" />
        </p>
      </div>
      {gate.editedAfter && <p className="pdf-edited">許可のあとに書き換えました（{gate.editedAfter}）。先生の点検表にも、書き換えたことが出ます。</p>}
    </>
  )
}

/**
 * PDF を作る部品（あとから読み込む部品）を読み込めなかったか（新しい版を公開した直後・通信が切れたときに起きる）。
 * このときは「メモリが足りない」ではなく、読み込み直してもらう（学生の試し 2026-10-29）
 */
const LOAD_FAILED = /dynamically imported module|Importing a module script failed|error loading dynamically imported|Failed to fetch/i

/** 直すところの一覧で、はじめに見せる数（多いときは「ほか◯件」で開く） */
const FIXES_SHOWN = 5

/**
 * 残っている直すところの一覧（右の欄の「直すところ」と同じ指摘。エラーを先に、要確認はその後に「（要確認）」を付けて）。
 * 押すと、その場所へ移る。前は、要確認が「警告が10件あります」とだけ出て、何の指摘かが分からなかった（多いときは5件と「ほか◯件」）
 */
function FixList({ fixes, editor, onClose }: { fixes: ReportFinding[]; editor: ReportEditor; onClose: () => void }) {
  const [all, setAll] = useState(false)
  const sorted = [...fixes.filter((f) => f.severity === 'error'), ...fixes.filter((f) => f.severity !== 'error')]
  const shown = all ? sorted : sorted.slice(0, FIXES_SHOWN)
  return (
    <ul className="error-list fix-list">
      {shown.map((f, i) => {
        const warning = f.severity !== 'error'
        const detail = warning ? (f.detail ? `要確認。${f.detail}` : '要確認') : f.detail
        return (
          <li key={i} className={warning ? 'warning' : undefined}>
            <button
              className="link"
              onClick={() => {
                onClose()
                void editor.goToFinding(f)
              }}
            >
              {AREA_LABELS[f.area]}：{f.title}
            </button>
            {detail && <span className="detail">（{detail}）</span>}
          </li>
        )
      })}
      {!all && sorted.length > FIXES_SHOWN && (
        <li className="more">
          <button className="link" onClick={() => setAll(true)}>
            ほか{sorted.length - FIXES_SHOWN}件
          </button>
        </li>
      )}
    </ul>
  )
}

/** まだのところの一覧（右の欄の「まだのところ」の、まだの行。例：「本文のページ：3 / 4ページ あと1」）。押すと、その場所へ移る */
function NotYetList({ rows, editor, onClose }: { rows: ProgressRow[]; editor: ReportEditor; onClose: () => void }) {
  return (
    <ul className="error-list notyet-list">
      {rows.map((row) => {
        const text = `${row.label}：${row.value}${row.strong ?? ''}${row.after ?? ''}`
        const target = row.target
        return (
          <li key={row.id}>
            {target ? (
              <button
                className="link"
                onClick={() => {
                  onClose()
                  goToTarget(editor, target)
                }}
              >
                {text}
              </button>
            ) : (
              text
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function ExportDialog({ editor, snap, config, onClose, onStart, onBuilt, onChecked, drivePdf = null, onReload, finalGate = { kind: 'off' }, loadPdfTexts }: Props) {
  // 残っている直すところ（書いた文の間違い。要確認も含む）と、まだのところ（まだの行。抄録の「先生の許可のあと」は数えない）。右の欄と同じ分け方
  const { rows, fixes } = checkSummary(snap, config)
  const notYet = rows.filter((r) => r.state === 'todo')
  const left = fixes.length > 0 || notYet.length > 0
  // 残っているエラー（要確認は除く）。PDF の控えと一緒に送り、先生の点検表の「知らせ」に「エラー 3件」と出す（依頼者の選択 2026-12-07 案1）
  const errors = pdfErrorsOfFixes(fixes)
  const abstractWaiting = snap.report.abstract.started === false
  // まだ何も書いていない章（PDF に入れない。editor.pdfPages）。窓に名前を出す（提出のときに、章を書き忘れたまま気づかないことがないように）
  const notStarted = snap.report.body.flatMap((c, i) => (chapterNotStarted(c) ? [`${chapterLabel(i)}${c.title}`] : []))
  const [phase, setPhase] = useState<Phase>({ kind: 'start' })
  /** できたページの小さな絵（URL） */
  const [thumbs, setThumbs] = useState<string[]>([])
  /** 「うまくいかないとき：印刷の画面から保存」を開いた */
  const [printOpen, setPrintOpen] = useState(false)
  const mode = saveMode()
  const abort = useRef<AbortController | null>(null)
  /** 使い終えたら解放する URL（小さな絵・PDF） */
  const urls = useRef<string[]>([])
  const pdfUrls = useRef<string[]>([])
  /** 保存の画面が開くのを待っている（パソコン・Android。「保存の画面を開いています…」） */
  const [waiting, setWaiting] = useState(false)
  /** 待つのをやめる（時計と、フォーカス・画面の切り替えの見張りを外す） */
  const stopWatch = useRef<(() => void) | null>(null)
  // 最終提出の許可の前は、ファイル名に「_点検用」を付ける（印のない提出用と見分けられるように。依頼者の選択 2026-11-04）
  const pdfTitle = finalGate.kind === 'before' ? `${editor.pdfTitle}_点検用` : editor.pdfTitle

  // ---- PDF にするページ（依頼者の選択 2026-12-15 mockups/v143 案D：すべて・いま開いているページだけ・ページを指定。pdf/pageChoice.ts） ----
  const [choice, setChoice] = useState<'all' | 'here' | 'some' | 'changed'>('all')
  const [pagesText, setPagesText] = useState('')
  const pagesInput = useRef<HTMLInputElement>(null)
  // 紙面のページの種類と、PDF に入らないページ（写真のない作品写真・書き始める前の抄録）。窓を開いている間は変わらない
  const pageSet = useMemo(() => {
    const pages = editor.pageElements()
    const { report, layout } = editor.getSnapshot()
    const kinds = layout?.kinds ?? []
    const skippedEls = new Set(skippedPages(pages, report, layout))
    const skipped = new Set(pages.flatMap((p, i) => (skippedEls.has(p) || p.classList.contains('print-skip') ? [i] : [])))
    return { kinds, skipped }
  }, [editor])
  // いま開いているページ（PDF に入らないページを開いているときは出さない）
  const here = useMemo(() => {
    const kind = pageSet.kinds[snap.page]
    return kind && kind !== 'unknown' && !pageSet.skipped.has(snap.page) ? describePages([snap.page], pageSet.kinds) : null
  }, [pageSet, snap.page])
  const some = parsePageChoice(pagesText, pageSet.kinds, pageSet.skipped)

  // ---- 直したところに色を付ける（コースのスイッチが入っているときだけ。依頼者の選択 2026-12-15 mockups/v144 ② イ。pdf/changeMarks.ts） ----
  const marksAllowed = !!loadPdfTexts && usesChangeMarks(config, snap.report.basicInfo.courseId)
  const [color, setColor] = useState(false)
  /** 比べる元にできる、前に作った PDF（読んでいる間は null） */
  const [sources, setSources] = useState<PdfText[] | null>(null)
  const [fromAt, setFromAt] = useState('')
  useEffect(() => {
    if (!marksAllowed || !loadPdfTexts) return
    let live = true
    loadPdfTexts(snap.report.basicInfo.studentId).then(
      (list) => {
        if (!live) return
        setSources(list)
        setFromAt(list[0]?.at ?? '')
      },
      () => live && setSources([]),
    )
    return () => {
      live = false
    }
    // 窓を開いたときに1回
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marksAllowed])
  /** 比べる元（色を付けないときは null） */
  const source = color ? (sources?.find((s) => s.at === fromAt) ?? null) : null
  // 画面の紙面で、色の付くページと、直したところの数（窓の「→ …」と「直したページだけ」に）
  const screenMarks = useMemo(() => {
    if (!source) return null
    const pages = editor.pageElements()
    const plan = planMarks(pages, findChanges(source, snap.report))
    const indices = markedPages(pages, plan).filter((i) => !pageSet.skipped.has(i))
    return { count: indices.length ? plan.count : 0, pages: indices.length ? describePages(indices, pageSet.kinds) : null }
  }, [source, editor, snap.report, pageSet])

  /** ページを選んで作る確かめ用の PDF のページ（すべてのページのときは null） */
  const partial = choice === 'here' ? here : choice === 'some' && some.ok ? some.pages : choice === 'changed' ? (screenMarks?.pages ?? null) : null
  // 色を付けるときは、直したところがあること
  const canStart = (choice === 'all' || partial !== null) && (!color || (!!screenMarks && screenMarks.count > 0))
  /** 比べる元の日（色を付けないときは null） */
  const colored = source ? dayLabel(source.at) : null
  // 色を付けた PDF は「_直したところ_12月10日から」（ページを選んだときは、その前にページの名前。直したページだけのときは付けない）
  const baseName = colored ? `${editor.pdfTitle}${partial && choice !== 'changed' ? `_${partial.tag}` : ''}_直したところ_${colored}から` : partial ? `${editor.pdfTitle}_${partial.tag}` : pdfTitle
  const fileName = `${baseName}.pdf`
  /** できたページの小さな絵の名前（ページを選んで作ったとき：「本文 3」「目次」） */
  const thumbLabels = (chosen: ChosenPages | null) => chosen?.indices.map((i) => describePages([i], pageSet.kinds).label.replace(/ページ$/, ''))

  /** PDF に入れるページ（写真のない作品写真のページは入れない。pdf/exportPages.ts） */
  const pagesToExport = () => {
    const pages = editor.pageElements()
    const { report, layout } = editor.getSnapshot()
    const skipped = new Set(skippedPages(pages, report, layout))
    return pages.filter((p) => !skipped.has(p))
  }

  const releaseUrls = () => {
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current = []
    // PDF は、保存や開くのが終わるまで少し待ってから解放する（すぐ解放すると、保存が途中で止まることがある）
    const done = pdfUrls.current
    pdfUrls.current = []
    if (done.length) window.setTimeout(() => done.forEach((url) => URL.revokeObjectURL(url)), 60_000)
  }
  /** 保存の画面を待つのをやめる */
  const endWatch = () => {
    stopWatch.current?.()
    stopWatch.current = null
  }
  // 窓を閉じたら、作っている途中なら止め、保存の画面を待つのもやめ、絵と PDF の URL を解放する
  useEffect(
    () => () => {
      abort.current?.abort()
      endWatch()
      releaseUrls()
    },
    [],
  )

  /**
   * パソコン・Android：「ダウンロード」に保存する。ブラウザが保存の画面を開くまで（数秒かかることがある）「保存の画面を開いています…」と出し、
   * 保存の画面が開いたら（窓のフォーカスが外れた・画面が隠れた）か、SAVE_WAIT_MS たったら「保存しました」にする。
   * 「保存されていないときは、もう一度保存」で保存し直したときも、同じように待つ
   */
  const save = (pdf: BuiltPdf) => {
    endWatch()
    downloadPdf(pdf)
    setWaiting(true)
    const opened = () => {
      endWatch()
      setWaiting(false)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') opened()
    }
    const timer = window.setTimeout(opened, SAVE_WAIT_MS)
    window.addEventListener('blur', opened)
    document.addEventListener('visibilitychange', onVisibility)
    stopWatch.current = () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', opened)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }

  /** 印刷の画面から保存する（作れなかったとき・うまくいかないとき） */
  const print = () => {
    const title = document.title
    // 許可の前は「_点検用」の名前（印は、印刷の前に紙面の部品が入れる：reportEditor の beforePrint）
    document.title = pdfTitle
    // 写真のない作品写真のページは印刷しない（印刷が終わったら戻す）
    const kept = new Set(pagesToExport())
    const skipped = editor.pageElements().filter((p) => !kept.has(p) && !p.classList.contains('print-skip'))
    for (const p of skipped) p.classList.add('print-skip')
    window.addEventListener(
      'afterprint',
      () => {
        document.title = title
        for (const p of skipped) p.classList.remove('print-skip')
      },
      { once: true },
    )
    onClose()
    // ダイアログが閉じてから印刷画面を開く
    setTimeout(() => window.print(), 50)
  }

  /**
   * PDF を作る。できたら、パソコン・Android はそのまま保存する。chosen：ページを選んで作る（確かめ用。控え・自分のドライブには置かない）。
   * from：直したところに色を付ける比べる元（確かめ用。控え・自分のドライブには置かず、作ったときの文も覚えない）。name：ファイルの名前（.pdf の前）
   */
  const build = async (chosen: ChosenPages | null, from: PdfText | null, name: string) => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    endWatch()
    setWaiting(false)
    releaseUrls()
    setThumbs([])
    // まだ何も書いていない章は入れない（画面に出さない所で組み直す。その間は「ページを組んでいます…」：total 0）
    setPhase({ kind: 'build', total: 0 })
    let release = () => {}
    try {
      // ページを選んだときは、画面の紙面のそのページ（番号は画面と同じ。まだ何も書いていない章も組み直さない）
      const exported = chosen ? { pages: editor.pageElements().filter((_, i) => chosen.indices.includes(i)), release: () => {} } : await editor.pdfPages()
      const pages = exported.pages
      // 直したところの色：組んだ紙面の全部のページで位置を決めて（段落がページをまたぐため）、撮るページの複製にだけ付ける
      const trial = !!chosen || !!from
      const plan = from ? planMarks(chosen ? editor.pageElements() : pages, findChanges(from, editor.getSnapshot().report)) : null
      // 許可の前は、全ページの右上に「点検用」の印を置いてから撮る（撮り終えたら外す）。確かめ用の PDF は「確かめ用」の印だけ（色を付けたときは、比べる元の日も）
      const unmark = trial ? addCheckMarks(pages, from ? `${TRIAL_MARK_TEXT}　${dayLabel(from.at)}からの直し` : TRIAL_MARK_TEXT) : finalGate.kind === 'before' ? addCheckMarks(pages) : () => {}
      release = () => {
        unmark()
        exported.release()
      }
      if (controller.signal.aborted) return
      setPhase({ kind: 'build', total: pages.filter((p) => !p.classList.contains('print-skip')).length })
      const pdf = await buildPdf(pages, {
        title: name,
        // 許可のあとの提出用の PDF は、ファイルの情報に許可を残す（日付・先生）
        subject: finalGate.kind === 'granted' && !trial ? `最終提出の許可：${finalGate.by || 'あり'}` : undefined,
        signal: controller.signal,
        decorate: plan ? (clone, page) => drawMarks(clone, plan.pages.get(page)) : undefined,
        onPage: async ({ canvas }) => {
          const url = await thumbnail(canvas)
          // 絵を縮めている間に「やめる」・窓を閉じたときは、すぐ解放する（次に作るときの絵に混ざらないように）
          if (controller.signal.aborted) {
            if (url) URL.revokeObjectURL(url)
            return
          }
          urls.current.push(url)
          setThumbs((t) => [...t, url])
        },
      })
      pdfUrls.current.push(pdf.url)
      if (controller.signal.aborted) return
      setPhase({ kind: 'done', pdf, saved: '', partial: chosen, colored: from ? dayLabel(from.at) : null })
      if (mode === 'download') save(pdf)
      // 保存を始めてから、先生のフォルダへの控えを送り、自分のドライブにも置く（後ろで。保存・共有を待たせない）。確かめ用の PDF は送らず、
      // 原稿の写しだけを送る（点検表の「原稿」で、いまの原稿が見えるように：依頼者の選択 2026-12-17）
      if (!trial) onBuilt?.(pdf, errors)
      else onChecked?.()
    } catch (e) {
      // 「やめる」で止めたときは、最初の画面に戻っている
      if (controller.signal.aborted) return
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      release()
    }
  }

  /** 「PDF を保存する（作る）」・「もう一度作る」を押したとき */
  const start = () => {
    if (!canStart) return
    if (!partial && !source) onStart?.()
    void build(partial, source, baseName)
  }

  /** 「やめる」：ページとページの間で止めて、最初の画面に戻る */
  const cancel = () => {
    abort.current?.abort()
    releaseUrls()
    setThumbs([])
    setPhase({ kind: 'start' })
  }

  /** iPhone・iPad の「保存する」：共有の画面を開く（押した直後に開く。やめたときは、もう一度押せる） */
  const share = async (pdf: BuiltPdf) => {
    const result = await sharePdf(pdf)
    if (result !== 'cancelled') setPhase((p) => ({ kind: 'done', pdf, saved: result, partial: p.kind === 'done' ? p.partial : null, colored: p.kind === 'done' ? p.colored : null }))
  }

  // 段階（作っている・できた・作れなかった）ごとに窓を作り直す（key）：開いた窓の最初のボタンに移り、Tab で外に出ないように
  // ---- 作っている ----
  if (phase.kind === 'build') {
    return (
      <Modal key="build" title="PDF を作っています" onClose={onClose} className="pdf-modal">
        <p className="lead">この画面のまま、お待ちください。</p>
        {/* 開いたら、ここに移る（下の「やめる」に移ると、ページの多い原稿では窓が下までスクロールして、進み具合が見えなかった：学生の試し 6回目 2026-10-30） */}
        <div className="pdf-progress" tabIndex={-1} data-autofocus role="progressbar" aria-valuemin={0} aria-valuemax={phase.total} aria-valuenow={thumbs.length} aria-label="できたページの数">
          <div className="bar">
            <i style={{ width: `${(thumbs.length / Math.max(1, phase.total)) * 100}%` }} />
          </div>
          {phase.total > 0 ? (
            <span>
              <b>{thumbs.length}</b> / {phase.total}ページ
            </span>
          ) : (
            <span>ページを組んでいます…</span>
          )}
        </div>
        <Thumbs urls={thumbs} total={phase.total} labels={thumbLabels(partial)} />
        <p className="pdf-small">写真が多いと、少し時間がかかります（20ページで10秒〜1分ほど）。</p>
        <div className="row-buttons">
          <span className="spacer" />
          <button onClick={cancel}>やめる</button>
        </div>
      </Modal>
    )
  }

  // ---- できた ----
  if (phase.kind === 'done') {
    const { pdf, saved, partial: made, colored: madeColored } = phase
    const trialMade = !!made || !!madeColored
    const size = `${pdf.pageCount}ページ・${sizeText(pdf.blob.size)}`
    // 直すところ・まだのところが残ったまま保存した：提出用ではないことを知らせる（前は何も言わず、提出用と見分けられなかった：
    // 学生の試し 2026-10-29。依頼者の選択 mockups/v74 ① 案A。透かしは付けない）
    // 直すところ・まだのところの両方を言う（前は直すところだけ：学生の試し 3回目 2026-10-29）
    const leftNote = [fixes.length > 0 ? `直すところが${countOf(fixes.length)}` : '', notYet.length > 0 ? `まだのところが${countOf(notYet.length)}` : ''].filter(Boolean).join('・')
    // 保存したあとにだけ出す（iPhone は「保存する」を押す前から、パソコンは「保存の画面を開いています…」の間から出ていた）
    // ページを選んで作った確かめ用の PDF には出さない（代わりに「確かめ用の PDF です」：madeNote）
    const leftWarn = !trialMade && leftNote && (mode === 'share' ? saved === 'shared' || saved === 'fallback' : !waiting) ? (
      <p className="pdf-left-warn" role="note">
        <b>{leftNote}残ったまま保存しました。</b>
        提出するときは、直してから、もう一度保存します。
      </p>
    ) : null
    const madeNote = madeColored ? (
      <p className="note pdf-partial-note">
        <b>
          <Keep text={`${madeColored}からの直したところに、色を付けた確かめ用の PDF です。`} />
        </b>
        提出するときは、色を付けずに「すべてのページ」で作ります。
      </p>
    ) : made ? (
      <p className="note pdf-partial-note">
        <b>
          <Keep text={`${made.label}だけの、確かめ用の PDF です。`} />
        </b>
        提出するときは、「すべてのページ」で作ります。
      </p>
    ) : null
    if (mode === 'share') {
      return (
        <Modal key="done" title="PDF ができました" onClose={onClose} className="pdf-modal">
          {leftWarn}
          <FileBox fileName={pdf.fileName} note={size} />
          <Thumbs urls={thumbs} total={pdf.pageCount} labels={thumbLabels(made)} />
          {madeNote}
          <p className="lead">
            <Keep
              text={
                saved === 'shared'
                  ? '保存しました。ほかの場所にも保存するときは、もう一度「保存する」を押します。'
                  : saved === 'fallback'
                    ? '保存の画面を開けなかったため、ダウンロードしました。「PDF を開く」からも保存できます。'
                    : '「保存する」を押して、「"ファイル"に保存」を選んでください。'
              }
            />
          </p>
          {!trialMade && <DriveLine state={drivePdf} />}
          {/* 保存したあとは「閉じる」を濃くする（濃いボタンが「もう一度保存する」のままで、まだ保存していないように見えた：学生の試し 2026-10-29） */}
          <button className={saved ? 'pdf-save' : 'primary pdf-save'} data-autofocus={saved ? undefined : true} onClick={() => void share(pdf)}>
            {Icon.share}
            {saved ? 'もう一度保存する' : '保存する'}
          </button>
          <div className="row-buttons">
            <button className="link pdf-fallback" onClick={() => window.open(pdf.url, '_blank')}>
              PDF を開く
            </button>
            <span className="spacer" />
            <button className={saved ? 'primary' : undefined} onClick={onClose}>
              閉じる
            </button>
          </div>
        </Modal>
      )
    }
    // 保存の画面を待っている間も、同じ窓のまま（ボタンは押せる。「保存しました」に変わっても、いま選んでいるボタンから動かない）
    const title = waiting ? '保存の画面を開いています…' : '保存しました'
    return (
      <Modal
        key="done"
        title={title}
        heading={
          <>
            {waiting ? <Spinner className="pdf-wait" /> : <span className="pdf-ok">{Icon.check}</span>}
            {title}
          </>
        }
        onClose={onClose}
        className="pdf-modal"
      >
        {leftWarn}
        <FileBox fileName={pdf.fileName} note={`${size}　「ダウンロード」のフォルダ`} />
        <Thumbs urls={thumbs} total={pdf.pageCount} labels={thumbLabels(made)} />
        {madeNote}
        <p className="lead">{waiting ? '数秒かかることがあります' : '開いて、ページの数と写真を確かめてください。'}</p>
        {!waiting && !trialMade && <DriveLine state={drivePdf} />}
        <div className="row-buttons">
          <button className="link pdf-fallback" onClick={() => save(pdf)}>
            保存されていないときは、もう一度保存
          </button>
          <span className="spacer" />
          <button onClick={onClose}>閉じる</button>
          <button className="primary pdf-open" data-autofocus onClick={() => window.open(pdf.url, '_blank')}>
            {Icon.open}PDF を開く
          </button>
        </div>
      </Modal>
    )
  }

  // ---- 作れなかった：部品を読み込めなかったときは、読み込み直してもらう ----
  if (phase.kind === 'error' && onReload && LOAD_FAILED.test(phase.message)) {
    // 通信が切れている：読み込み直すとツールの画面ごと消えるので、つながってから作り直してもらう（学生の試し 6回目 2026-10-30）
    const offline = !navigator.onLine
    return (
      <Modal key="error" title="PDF を作れませんでした" heading={<><span className="pdf-ng">{Icon.warn}</span>PDF を作れませんでした</>} onClose={onClose} className="pdf-modal">
        <p className="lead">
          {offline
            ? '通信が切れているため、PDF を作る部品を読み込めませんでした。インターネットにつながってから、もう一度作ってください。書いた原稿は消えません。'
            : 'PDF を作る部品を読み込めませんでした（新しい版が出た直後や、通信が切れたときに起きます）。ページを読み込み直してから、もう一度作ってください。書いた原稿は消えません。'}
        </p>
        <p className="pdf-small">くわしいこと：{phase.message}</p>
        <div className="row-buttons">
          <span className="spacer" />
          <button className={offline ? 'primary' : undefined} onClick={start}>
            もう一度作る
          </button>
          {!offline && (
            <button className="primary pdf-reload" onClick={onReload}>
              ページを読み込み直す
            </button>
          )}
        </div>
      </Modal>
    )
  }

  // ---- 作れなかった：印刷の画面から保存する ----
  if (phase.kind === 'error') {
    return (
      <Modal key="error" title="PDF を作れませんでした" heading={<><span className="pdf-ng">{Icon.warn}</span>PDF を作れませんでした</>} onClose={onClose} className="pdf-modal">
        <p className="lead">この端末では、ツールの中で PDF を作れませんでした（メモリが足りないなど）。印刷の画面から保存してください。</p>
        <PrintGuide fileName={fileName} />
        <p className="pdf-small">くわしいこと：{phase.message}</p>
        <div className="row-buttons">
          <span className="spacer" />
          <button onClick={start}>もう一度作る</button>
          <button className="primary pdf-print" onClick={print}>
            印刷の画面を開く
          </button>
        </div>
      </Modal>
    )
  }

  // ---- 書き出す前（直すところ・まだのところが残っていれば、その一覧も） ----
  return (
    <Modal key="start" title="PDFを書き出す" onClose={onClose}>
      {left ? (
        <>
          <p className="lead">{exportNote({ fix: fixes.length, notYet: notYet.length, pending: false, abstractWaiting: false })}。</p>
          <div className="pdf-left">
            {fixes.length > 0 && (
              <>
                <b className="pdf-left-h">直すところ</b>
                <FixList fixes={fixes} editor={editor} onClose={onClose} />
              </>
            )}
            {notYet.length > 0 && (
              <>
                <b className="pdf-left-h">まだのところ</b>
                <NotYetList rows={notYet} editor={editor} onClose={onClose} />
              </>
            )}
          </div>
          <p className="lead pdf-anyway">提出の前に直しましょう。このまま書き出すこともできます（途中で先生に見せるときなど）。</p>
        </>
      ) : (
        <p className="lead">直すところ・まだのところはありません。</p>
      )}
      {abstractWaiting && (
        <p className="note">抄録はまだ書いていないため、このPDFには抄録のページは入りません（先生の許可が出たら、抄録のページの「先生の許可が出た」を押して書き始めます）。</p>
      )}
      {notStarted.length > 0 && (
        <p className="note pdf-not-started">
          {/* 目次には灰色で載る（依頼者の選択 2026-11-04 案3。layout/document.ts の tocHtml） */}
          まだ何も書いていない章（<Keep text={notStarted.join('・')} />）は、このPDFには入りません（目次には灰色で出ます）。
        </p>
      )}
      <FinalNote gate={finalGate} />
      <fieldset className="pdf-pages">
        <legend>PDF にするページ</legend>
        <label className="pdf-page-opt">
          <input type="radio" name="pdf-pages" value="all" checked={choice === 'all'} onChange={() => setChoice('all')} />
          <span>
            <b>すべてのページ</b>
            <small>提出するとき・先生に見せるとき</small>
          </span>
        </label>
        {here && (
          <label className="pdf-page-opt">
            <input type="radio" name="pdf-pages" value="here" checked={choice === 'here'} onChange={() => setChoice('here')} />
            <span>
              <b>
                いま開いているページだけ<span className="nb">（{here.label}）</span>
              </b>
            </span>
          </label>
        )}
        <div className="pdf-page-opt some">
          <input
            type="radio"
            id="pdf-pages-some"
            name="pdf-pages"
            value="some"
            checked={choice === 'some'}
            onChange={() => {
              setChoice('some')
              // 選んだら、番号を入れる欄へ
              window.setTimeout(() => pagesInput.current?.focus(), 0)
            }}
          />
          <span>
            <label htmlFor="pdf-pages-some">
              <b>ページを指定</b>
            </label>
            {choice === 'some' && (
              <>
                <input
                  ref={pagesInput}
                  className="pdf-pages-input"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  aria-label="PDF にするページ（番号）"
                  placeholder="例：1, 3, 5-7"
                  value={pagesText}
                  onChange={(e) => setPagesText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      start()
                    }
                  }}
                />
                <small>
                  紙面の下のページ番号で入れます<span className="nb">（例：1, 3, 5-7）</span>。
                  <br />
                  表紙・抄録・目次・作品写真は、<span className="nb">その言葉で入れます</span>
                </small>
                <span className={`pdf-pages-got${some.ok ? '' : ' ng'}`} aria-live="polite">
                  {some.ok ? `→ ${chosenText(some.pages)}` : some.error}
                </span>
              </>
            )}
          </span>
        </div>
        {/* 直したページだけ（色を付けるとき。依頼者の選択 2026-12-15 mockups/v144） */}
        {color && screenMarks?.pages && (
          <label className="pdf-page-opt">
            <input type="radio" name="pdf-pages" value="changed" checked={choice === 'changed'} onChange={() => setChoice('changed')} />
            <span>
              <b>
                直したページだけ<span className="nb">（{shortPages(screenMarks.pages.tag)}）</span>
              </b>
              <small>
                <span className="nb">色の付くページだけ。</span>
                <span className="nb">印刷する紙が少なくて済みます</span>
              </small>
            </span>
          </label>
        )}
      </fieldset>
      {marksAllowed && (
        <div className={`pdf-marks${color ? ' on' : ''}`}>
          <label className="pdf-marks-check">
            <input
              type="checkbox"
              checked={color}
              disabled={!sources?.length}
              onChange={(e) => {
                setColor(e.target.checked)
                if (!e.target.checked && choice === 'changed') setChoice('all')
              }}
            />
            <b>
              直したところに<span className="red">色</span>を付ける
            </b>
          </label>
          <div className="in">
            {sources === null ? (
              <small>前に作った PDF を探しています…</small>
            ) : sources.length === 0 ? (
              <small>
                <span className="nb">「すべてのページ」で PDF を作ると、</span>
                <span className="nb">次から、その PDF と比べて</span>
                <span className="nb">色を付けられます</span>
              </small>
            ) : (
              <small>
                <span className="nb">先生に見せるときに。</span>
                <span className="nb">色が付くのはこの PDF だけで、</span>
                <span className="nb">原稿には付きません</span>
              </small>
            )}
            {color && sources && sources.length > 0 && (
              <>
                <label className="pdf-marks-from">
                  <span>比べる元（前に作った PDF）：</span>
                  <select value={fromAt} onChange={(e) => setFromAt(e.target.value)}>
                    {sources.map((s) => (
                      <option key={s.at} value={s.at}>
                        {dateTimeLabel(s.at)}
                        {s.pages ? `（${s.pages}ページ）` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <span className={`pdf-pages-got${screenMarks?.count ? '' : ' ng'}`} aria-live="polite">
                  {screenMarks?.count && screenMarks.pages ? (
                    <>
                      → <span className="nb">{screenMarks.pages.label}に、</span>
                      <span className="nb">直したところが {screenMarks.count}か所</span>
                    </>
                  ) : (
                    <>
                      <span className="nb">{fromAt ? dateTimeLabel(fromAt) : ''} のあと、</span>
                      <span className="nb">直したところはありません</span>
                    </>
                  )}
                </span>
              </>
            )}
          </div>
        </div>
      )}
      <FileBox
        fileName={fileName}
        note={partial || source ? `確かめ用です。${mode === 'share' ? 'できたら「保存する」を押します' : '「ダウンロード」のフォルダに保存します'}` : mode === 'share' ? 'できたら「保存する」を押し、「"ファイル"に保存」を選びます' : '「ダウンロード」のフォルダに保存します'}
      />
      {printOpen && (
        <div className="pdf-print-box">
          <PrintGuide fileName={fileName} />
          <button className="pdf-print" onClick={print}>
            印刷の画面を開く
          </button>
        </div>
      )}
      <div className="row-buttons">
        <button className="link pdf-fallback" aria-expanded={printOpen} onClick={() => setPrintOpen(!printOpen)}>
          うまくいかないとき：印刷の画面から保存
        </button>
        <span className="spacer" />
        {/* 残っているときは「直しに戻る」を濃くし、保存は「このまま〜」と薄く（依頼者の選択 mockups/v74 ① 案A） */}
        {left ? (
          <>
            <button className="pdf-start" onClick={start} disabled={!canStart}>
              {mode === 'share' ? 'このまま PDF を作る' : 'このまま保存する'}
            </button>
            <button className="primary pdf-back" onClick={onClose}>
              直しに戻る
            </button>
          </>
        ) : (
          <>
            <button onClick={onClose}>やめる</button>
            <button className="primary pdf-start" onClick={start} disabled={!canStart}>
              {mode === 'share' ? 'PDF を作る' : 'PDF を保存する'}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
