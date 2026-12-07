import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { findCourse, renderSubtitle, type YearConfig } from '../config'
import type { EditorSnapshot, ReportEditor } from '../editor/reportEditor'
import { deviceName } from '../drive/device'
import type { OutlineItem, WordImportResult } from '../import/types'
import type { LostChapter } from '../import/wordImport'
import { chapterLabel, minorHeadingLabel, subheadingLabel } from '../layout/bodyHtml'
import { bodyFromTemplate, courseTemplate } from '../model/template'
import type { Report } from '../model/types'
import { tidyName } from '../model/personName'
import { BusyLabel, SlowNote } from './Busy'
import { checkSummary } from './checkSummary'
import { countOf } from '../checker/progress'
import { useBusy, useSlow } from './useBusy'
import { Modal } from './dialogs'
import { Icon } from './icons'
import { importedPrints, type WordTodo } from './useWordTodo'
import { Keep } from './keepPhrases'
import { useAsk } from './ask'

/**
 * 今年度だけ：Word のひな形（04_本文.docx・01_表紙.docx）で書き始めた分を、ツールに写す「Wordから読み込む」の画面（mockups/v24）。
 * ① 入り口の小さなリンク（右の欄・スマホのメニュー。はじめての案内の段は StartGuide）
 * ② ファイルを選ぶ窓と、写す前に中身を確かめる窓（案A：読み取った中身を一覧で見せる）
 * ③ 写したあとの「つぎにすること」（案B：右の欄・スマホのチェックの欄の上に、閉じるまで残す）
 * Word の読み取りそのものは import/wordImport.ts。読み込みは学生のブラウザの中だけで行う（どこにも送らない）
 */

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

/** Word の書類（書類に W） */
export function WordIcon() {
  return svg(
    <>
      <path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4" />
      <path d="M8.6 11.2l1.3 5.6 1.6-4.2 1.6 4.2 1.3-5.6" />
    </>,
  )
}
const keepIcon = svg(<path d="M5 4.5h14v15H5zM9 4.5v5h6v-5M8.5 14h7M8.5 17h5" />)
const checkIcon = svg(<path d="M5 12.5l4.5 4.5L19 7.5" />)

/**
 * ファイル名（BIZ UDPゴシックは小さい字で「_」が見えないことがあるため、英数字の書体で出す）。
 * 短い名前（ひな形の「04_本文.docx」など）は、途中で折り返さない（「04_／本文.docx」と切れていた：学生の試し 2026-10-29）。長い名前は、狭い画面ではみ出さないよう折り返す
 */
const FileName = ({ name }: { name: string }) => <span className={name.length <= 20 ? 'fn nb' : 'fn'}>{name}</span>

/** 文の中のファイル名（例「本文に選んだ「01_表紙.docx」は…」の 01_表紙.docx）も、英数字の書体で出す */
function WithFileNames({ text }: { text: string }) {
  const parts = text.split(/([^\s「」『』（）()、。：:]+\.docx)/i)
  return <>{parts.map((part, i) => (i % 2 === 1 ? <FileName key={i} name={part} /> : part))}</>
}

// ---- ① 入り口：スマホのメニューの小さなリンク（PC は右の欄の「≡ メニュー」の項目。app/SideMenu.tsx） ----

export function WordImportLink({ onClick }: { onClick: () => void }) {
  return (
    <button className="word-link" onClick={onClick}>
      <WordIcon />
      Word で書いた分を読み込む（今年度だけ）
    </button>
  )
}

// ---- ② ファイルを選ぶ・中身を確かめる ----

/**
 * Word を読み取る部品（import/wordImport.ts）。使うときに初めて読み込む（今年度だけの機能で、ふだんは使わないため、最初に開くときの読み込みを増やさない）。
 * 読み込めなければ（ツールを新しくした直後に、古いページのまま使っているなど）、学生に分かる言葉の例外にする
 */
async function loadWordReader(): Promise<typeof import('../import/wordImport')> {
  try {
    return await import('../import/wordImport')
  } catch {
    throw new ReaderLoadError()
  }
}

/** 読み取る部品を読み込めなかった（message は学生に分かる言葉） */
class ReaderLoadError extends Error {
  message = 'Word を読み取る部品を読み込めませんでした。インターネットにつながっているかを確かめ、ページを読み込み直してから、もう一度試してください。'
}

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * 選んだファイルが、名前から見て明らかに読めない形なら、その理由（学生に分かる言葉で）。そうでなければ null。
 * 名前に .docx がなくても読み取りに回す（クラウドから選ぶと、名前に拡張子が付かないことがある。中身は読み取る側が確かめる）
 */
function fileProblem(file: File): string | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.docx') || file.type === DOCX_TYPE) return null
  if (name.endsWith('.doc'))
    return '古い形（.doc）の Word は読めません。Word で開いて「名前を付けて保存」で「Word 文書（*.docx）」にしてから選んでください。'
  if (name.endsWith('.pages')) return 'Pages のファイルは読めません。Pages の「ファイル」→「書き出す」→「Word」で .docx にしてから選んでください。'
  if (/\.(pdf|jpe?g|png|heic|gif|odt|rtf|txt|xlsx?|pptx?)$/.test(name))
    return 'Word のファイル（.docx）ではないため読めません。04_本文.docx（表紙は 01_表紙.docx）を選んでください。'
  return null
}

/** 読み取れなかったときの知らせ。読み取る側が学生向けに書いた理由（WordImportError）は、そのまま出す */
function readErrorText(e: unknown): string {
  if (e instanceof ReaderLoadError || (e instanceof Error && e.name === 'WordImportError')) return e.message
  const detail = e instanceof Error ? e.message.trim() : ''
  return `読み取れませんでした。ファイルが壊れていないか、学科のひな形で書いた Word（.docx）のファイルかを確かめてください。${detail ? `（くわしく：${detail}）` : ''}`
}

/**
 * OneDrive・Google ドライブ・iCloud Drive の中から選ぶときの説明（端末によって、ファイルを選ぶ画面が違う）。
 * パソコンは、ブラウザの Word（OneDrive）で書いたときの落とし方も書く（届いた声 1207-001：OneDrive のファイルに書いていて、ダウンロードの空のひな形を選んでいた）
 */
function CloudHint() {
  const device = deviceName()
  if (/^(iPhone|iPad)/.test(device))
    return (
      <p>
        <b>OneDrive・Google ドライブ・iCloud Drive にあるとき</b>：「ファイルを選ぶ」で開く画面の下の「ブラウズ」から、その場所を選びます（OneDrive・Google ドライブは、アプリを入れていると出ます）。
      </p>
    )
  if (/^Android/.test(device))
    return (
      <p>
        <b>Google ドライブ・OneDrive にあるとき</b>：「ファイルを選ぶ」で開く画面の左上の「≡」（メニュー）から、Google ドライブや OneDrive を選びます（OneDrive は、アプリを入れていると出ます）。
      </p>
    )
  if (/^Mac/.test(device))
    return (
      <p>
        <b>OneDrive・Google ドライブ・iCloud Drive にあるとき</b>：「ファイルを選ぶ」で開く画面の左の欄から、その場所を選びます。ブラウザでしか開けない場所にあるときは、先にパソコンへダウンロードしてください。OneDrive をブラウザで開いて書いたときは、Word の「ファイル」→「コピーの作成」→「コピーのダウンロード」で落とせます。
      </p>
    )
  return (
    <p>
      <b>OneDrive・Google ドライブにあるとき</b>：「ファイルを選ぶ」で開く画面で、OneDrive などのフォルダを選びます。ブラウザでしか開けない場所にあるときは、先にパソコンへダウンロードしてください。OneDrive をブラウザで開いて書いたときは、Word の「ファイル」→「コピーの作成」→「コピーのダウンロード」で落とせます。
    </p>
  )
}

type Slot = 'body' | 'cover' | 'toc'

const SLOT_TEXT: Record<Slot, { title: string; tag: string; example: string; note?: string }> = {
  body: { title: '本文の Word', tag: '必ず', example: '04_本文.docx' },
  cover: { title: '表紙の Word', tag: '書いていれば', example: '01_表紙.docx', note: '（学籍番号・氏名・サブタイトルを写します）' },
  // 目次にだけ書いた見出しも入れる（依頼者 2026-11-03 の会議のあと。import/wordToc.ts）
  toc: { title: '目次の Word', tag: '書いていれば', example: '03_目次.docx', note: '（本文にまだない見出しを入れます）' },
}

/**
 * ファイルを選ぶ1行（本文・表紙）。rejected：選んだが読めない形だったファイルの名前（✓ を付けずに、その名前と理由を出す。
 * 前は、読める .docx を選んだあとに PDF を選び直すと、前の .docx の名前に ✓ が付いたまま理由が出て、「中身を確かめる」で前のファイルを読んでいた）
 */
function FileRow({
  slot,
  file,
  rejected,
  error,
  disabled,
  onPick,
  onClear,
}: {
  slot: Slot
  file?: File
  rejected?: string
  error?: string
  disabled: boolean
  onPick: (file: File) => void
  onClear: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const text = SLOT_TEXT[slot]
  return (
    <div className={`word-file${slot === 'body' ? ' req' : ''}${file ? ' picked' : ''}`}>
      <span className="ic">
        <WordIcon />
      </span>
      <div className="txt">
        <b>
          {text.title}
          <em className={slot === 'body' ? 'must' : ''}>{text.tag}</em>
        </b>
        {file ? (
          <small className="chosen">
            <i>{checkIcon}</i>選んだファイル：<FileName name={file.name} />
          </small>
        ) : rejected ? (
          <small className="chosen rejected">
            選んだファイル：<FileName name={rejected} />
          </small>
        ) : (
          <small>
            例：<FileName name={text.example} />
            {text.note}
          </small>
        )}
        {error && (
          <small className="err" role="alert">
            <WithFileNames text={error} />
          </small>
        )}
      </div>
      <div className="acts">
        {/* キーボードでも選べるよう、ふつうのボタンからファイルを選ぶ画面を開く */}
        <button className={slot === 'body' && !file ? 'primary' : ''} disabled={disabled} onClick={() => input.current?.click()}>
          {file || rejected ? '選び直す' : 'ファイルを選ぶ'}
        </button>
        {slot !== 'body' && file && (
          <button className="link" disabled={disabled} onClick={onClear}>
            外す
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={`.docx,${DOCX_TYPE}`}
        hidden
        aria-label={`${text.title}を選ぶ`}
        onChange={(e) => {
          const picked = e.target.files?.[0]
          // 選んだファイルを空に戻す（同じファイルを選び直せるように）
          e.target.value = ''
          if (picked) onPick(picked)
        }}
      />
    </div>
  )
}

interface DialogProps {
  config: YearConfig
  /** 今の原稿（コースと、読み込むと消える、ツールで書いた本文を知るため） */
  report: Report
  /**
   * 「読み込む」：控えを残して原稿に写す（終わったら呼んだ側が窓を閉じる。失敗したら投げる）。
   * courseId：表紙の Word のコースに変えるとき（確認の窓で学生が選んだとき）、そのコース。result は、そのコースで読み取ったもの
   */
  onImport: (result: WordImportResult, courseId?: string, fileName?: string) => Promise<void>
  onClose: () => void
  /** ログインしたアカウントの学籍番号（学生のとき）。表紙の Word の学籍番号と違えば、確認の窓で赤く出す */
  accountStudentId?: string | null
}

/** 読み取った中身と、読み込むと消える、ツールで書いた本文 */
interface ReadResult {
  result: WordImportResult
  lost: LostChapter[]
}

/**
 * 表紙の Word のコースが、原稿のコースと違うときに、どちらにするか（mismatch のときは、選ぶまで「読み込む」を押せない）。
 * word：Word のコースにする（本文は、そのコースで読み取り直したものを写す）／ keep：今のコースのまま
 */
type CourseChoice = 'word' | 'keep' | null

/** 「Wordから読み込む」の窓。ファイルを選ぶ → 読み取る → 中身を確かめる → 読み込む */
export function WordImportDialog({ config, report, onImport, onClose, accountStudentId }: DialogProps) {
  const courseId = report.basicInfo.courseId
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({})
  /** 選んだが、読めない形だったファイルの名前（その行に、✓ を付けずに出す） */
  const [rejected, setRejected] = useState<Partial<Record<Slot, string>>>({})
  const [rowErrors, setRowErrors] = useState<Partial<Record<Slot, string>>>({})
  /** 今のコースで読み取った中身（keep）と、表紙の Word のコースで読み取り直した中身（word） */
  const [reads, setReads] = useState<{ keep?: ReadResult; word?: ReadResult }>({})
  const [choice, setChoice] = useState<CourseChoice>(null)
  const [busy, setBusy] = useState<'reading' | 'importing' | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** 読み取りの途中で「やめる」（Esc・×）を押したら、その読み取りの結果は使わない */
  const run = useRef(0)
  /** 読み取るのが2秒を過ぎた（写真の多い Word では十数秒かかることがある、と出す） */
  const readingSlow = useSlow(busy === 'reading')

  const pick = (slot: Slot, file: File) => {
    const problem = fileProblem(file)
    setRowErrors((r) => ({ ...r, [slot]: problem ?? undefined }))
    setError(null)
    // 読めない形なら、前に選んだファイルも外す（前のファイルの名前に ✓ を付けたまま、前のファイルを読まないように）
    setRejected((r) => ({ ...r, [slot]: problem ? file.name : undefined }))
    setFiles((f) => ({ ...f, [slot]: problem ? undefined : file }))
  }

  /** 読み取る（forCourse：そのコースのひな形・サブタイトルの形で読む） */
  const readAs = async (forCourse: string): Promise<ReadResult | null> => {
    if (!files.body) return null
    const { readWordFiles, lostByImport, keepWrittenChapters, importPrints } = await loadWordReader()
    const r = keepWrittenChapters(report, await readWordFiles({ body: files.body, cover: files.cover, toc: files.toc }, { config, courseId: forCourse }))
    // ひな形に入っている文（「使用した素材を表1にまとめる。」など）も、ツールで書いた分に数えない
    // （何も書いていないのに「ツールで書いた1段落は消えます」と出ていた：学生の試し 2026-11-01 録画2）
    const template = importPrints(bodyFromTemplate(courseTemplate(config, report.basicInfo.courseId)))
    return { result: r, lost: lostByImport(report, r.body, new Set([...importedPrints(), ...template])) }
  }

  const read = async () => {
    if (!files.body) return
    const id = ++run.current
    setBusy('reading')
    setError(null)
    try {
      const keep = await readAs(courseId)
      if (id === run.current && keep) {
        setChoice(null)
        setReads({ keep })
      }
    } catch (e) {
      if (id === run.current) setError(readErrorText(e))
    } finally {
      if (id === run.current) setBusy(null)
    }
  }

  /** コースを選んだ：Word のコースにするなら、そのコースで読み取り直す（まだなら） */
  const chooseCourse = async (next: Exclude<CourseChoice, null>) => {
    setChoice(next)
    setError(null)
    const wordCourse = reads.keep?.result.coverCourseId
    if (next !== 'word' || reads.word || !wordCourse) return
    const id = ++run.current
    setBusy('reading')
    try {
      const word = await readAs(wordCourse)
      if (id === run.current && word) setReads((r) => ({ ...r, word }))
    } catch (e) {
      if (id === run.current) {
        setChoice(null)
        setError(readErrorText(e))
      }
    } finally {
      if (id === run.current) setBusy(null)
    }
  }

  const close = () => {
    // 写している途中は閉じない（途中で閉じると、原稿が半分だけ写ったように見えるため）
    if (busy === 'importing') return
    run.current++
    onClose()
  }

  if (reads.keep) {
    const wordCourse = reads.keep.result.coverCourseId
    const mismatch = !!wordCourse && wordCourse !== courseId
    const shown = choice === 'word' && reads.word ? reads.word : reads.keep
    const result = shown.result
    return (
      <Modal key="confirm" title="Word の中身を確かめてください" className="word-modal" busy={busy === 'importing'} onClose={close}>
        <WordConfirm
          config={config}
          courseId={choice === 'word' && wordCourse ? wordCourse : courseId}
          currentCourseId={courseId}
          wordCourseId={mismatch ? wordCourse : undefined}
          accountStudentId={accountStudentId}
          current={report.basicInfo}
          choice={choice}
          onChoice={(c) => void chooseCourse(c)}
          files={files}
          result={result}
          lost={shown.lost}
          busy={busy === 'importing'}
          rereading={busy === 'reading'}
          error={error}
          onBack={() => {
            run.current++
            setBusy(null)
            setReads({})
            setChoice(null)
            setError(null)
          }}
          onCancel={close}
          onImport={async () => {
            setBusy('importing')
            setError(null)
            try {
              await onImport(result, mismatch && choice === 'word' ? wordCourse : undefined, files.body?.name)
            } catch (e) {
              // 原稿を入れ替える前に止まったので、原稿はそのまま。この端末の空き容量が足りないときなどに起きる
              setError(`読み込めませんでした（原稿はそのままです）。もう一度「読み込む」を押してください。直らないときは、この端末の空き容量を確かめてください。（くわしく：${e instanceof Error ? e.message : String(e)}）`)
              setBusy(null)
            }
          }}
        />
      </Modal>
    )
  }

  return (
    <Modal key="pick" title="Word から読み込む（今年度だけ）" className="word-mid" onClose={close}>
      <p className="lead">
        学科のひな形（Word）に書いた分を、このツールに写します。見出し・段落・図・表と、表紙の学籍番号・氏名・サブタイトルを写します（Word の文字の大きさや配置は写さず、ツールの決まった形で組み直します）。
      </p>
      <div className="word-files">
        {(['body', 'cover', 'toc'] as const).map((slot) => (
          <FileRow
            key={slot}
            slot={slot}
            file={files[slot]}
            rejected={rejected[slot]}
            error={rowErrors[slot]}
            disabled={!!busy}
            onPick={(file) => pick(slot, file)}
            onClear={() => setFiles((f) => ({ ...f, [slot]: undefined }))}
          />
        ))}
      </div>
      <div className="word-hint">
        <CloudHint />
        <p>Google ドキュメントに変えたものではなく、Word（.docx）のファイルを選びます。ファイルは、この端末のブラウザの中だけで読み取ります（どこにも送りません）。</p>
      </div>
      {/* 読み取っている間と、読み取れなかったときの知らせ（読み上げにも伝わるよう、いつも置いておく枠の中に出す）。
          回る印は、押した「中身を確かめる」のボタンに出す。2秒を過ぎたら、写真の多い Word では十数秒かかることを足す */}
      <div className="word-status" role="status">
        {busy === 'reading' && <p className="busy plain">{readingSlow ? '写真が多いと、十数秒かかることがあります' : '写真が多いと、少し時間がかかります'}</p>}
      </div>
      {error && (
        <p className="word-error" role="alert">
          <WithFileNames text={error} />
        </p>
      )}
      <div className="row-buttons">
        <span className="spacer" />
        <button onClick={close}>やめる</button>
        <button className="primary word-read" disabled={!files.body || !!busy} onClick={() => void read()}>
          <BusyLabel busy={busy === 'reading'} text="読み取っています…">
            中身を確かめる
          </BusyLabel>
        </button>
      </div>
    </Modal>
  )
}

/** 一覧の1行の、段落・図・表の数（例「段落 2・図1」） */
function countText(item: OutlineItem, untitled: Set<string>): string {
  const parts = [item.paragraphs > 0 ? `段落 ${item.paragraphs}` : '', ...item.figures.map((l) => (untitled.has(l) ? `${l}（タイトルなし）` : l)), ...item.tables]
  return parts.filter(Boolean).join('・')
}

/** 読み込むと消える、ツールで書いた分（例「3段落・図1枚」） */
function lostCounts(l: LostChapter): string {
  return [l.paragraphs > 0 ? `${l.paragraphs}段落` : '', l.figures > 0 ? `図${l.figures}枚` : '', l.tables > 0 ? `表${countOf(l.tables, '個')}` : ''].filter(Boolean).join('・')
}

/**
 * 本文の組み立ての一覧（大見出し・中見出しと、それぞれの段落・図・表の数）。
 * lost：読み込むと消える、ツールで書いた本文。Word でまだ書いていない章でも、ツールで書いていれば、ひな形に戻って消えることを出す
 */
function Outline({ outline, untitled, lost }: { outline: OutlineItem[]; untitled: Set<string>; lost: LostChapter[] }) {
  // 番号（Ⅰ．ⅰ．（1））は、ツールで組んだときと同じに振る（中見出しは章ごとに、小見出しは中見出しごとに振り直す）
  const labels: string[] = []
  let chapter = -1
  let sub = -1
  let minor = -1
  for (const item of outline) {
    if (item.level === 1) {
      chapter += 1
      sub = -1
      minor = -1
      labels.push(chapterLabel(chapter))
    } else if (item.level === 3) {
      minor += 1
      labels.push(minorHeadingLabel(minor))
    } else {
      sub += 1
      minor = -1
      labels.push(subheadingLabel(sub))
    }
  }
  return (
    <ol className="word-outline">
      {outline.map((item, i) => {
        const counts = countText(item, untitled)
        // Word で見出しの名前を書いていない（「Ⅰ．」だけ）ときは、名前がないことが分かるように出す
        const title = item.title.trim()
        const gone = item.fromTemplate ? lost.find((l) => l.title.trim() === title) : undefined
        // Word の章に入れ替わる章でも、ツールで書いた分が消えるなら、その章の行に赤い札を出す
        // （前は、いちばん下の囲みにしか書いていなかった。学生の試し 2026-10-24。mockups/v53 ⑧）
        const replaced = !item.fromTemplate && item.level === 1 ? lost.find((l) => l.title.trim() === title) : undefined
        return (
          <li key={i} className={`${item.level === 1 ? 'ch' : item.level === 3 ? 'sh minor' : 'sh'}${item.fromTemplate && !item.keptFromTool ? ' tpl' : ''}${gone ? ' lost' : ''}${item.problem ? ' problem' : ''}`}>
            <span className="ttl">
              {labels[i]}
              {title || <span className="noname">{item.level === 1 ? '（名前のない大見出し）' : item.level === 3 ? '（名前のない小見出し）' : '（名前のない中見出し）'}</span>}
            </span>
            {item.fromToc ? (
              <span className="cnt">目次から入れる</span>
            ) : item.fromTemplate ? (
              <span className="cnt">
                {item.keptFromTool ? (
                  'ツールで書いたまま残す'
                ) : gone ? (
                  <>
                    ツールで書いた<span className="nb">{lostCounts(gone)}</span>は消えます
                  </>
                ) : (
                  'ツールのひな形で続ける'
                )}
              </span>
            ) : (
              (counts || item.problem) && (
                <span className="cnt">
                  {item.problem && <i className="word-dia" role="img" aria-label="読み取れなかった所があります" />}
                  {counts}
                </span>
              )
            )}
            {/* 数は折り返さない（「図2枚・表｜1つ」と切れていた：PC の試し 2026-10-24） */}
            {replaced && (
              <span className="gone">
                Word の中身に入れ替わり、ツールで書いた<span className="nb">{lostCounts(replaced)}</span>は消えます
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * 表紙の Word のコースが、原稿のコースと違うときの、どちらにするかの選択（赤で知らせる。選ぶまで「読み込む」は押せない）。
 * 前は、表紙の Word に「映画・舞台衣装デザイナー」とあっても、ツールで間違えて選んだコースのまま読み込み、表紙と抄録（指導教員）が
 * 違うコースで PDF になっていた
 */
function CourseChoiceBox({ wordName, currentName, choice, disabled, onChoice }: { wordName: string; currentName: string; choice: CourseChoice; disabled: boolean; onChoice: (c: Exclude<CourseChoice, null>) => void }) {
  const id = useId()
  return (
    <div className="word-course" role="radiogroup" aria-labelledby={id}>
      <b id={id}>表紙の Word のコースが、いまのツールのコースと違います</b>
      <p>
        Word：「{wordName}」コース　／　いまのツール：{currentName ? `「${currentName}」コース` : 'コースをまだ選んでいません'}。表紙と抄録（指導教員）は、ツールのコースで出ます。どちらにしますか？
      </p>
      <label>
        <input type="radio" name={`${id}-course`} checked={choice === 'word'} disabled={disabled} onChange={() => onChoice('word')} />
        Word のコース（{wordName}）にする
      </label>
      <label>
        <input type="radio" name={`${id}-course`} checked={choice === 'keep'} disabled={disabled} onChange={() => onChoice('keep')} />
        {currentName ? `いまのコース（${currentName}）のまま` : 'コースは、あとで表紙で選ぶ'}
      </label>
    </div>
  )
}

/** 写す前の確認（案A：読み取った中身を一覧で見せる） */
function WordConfirm({
  config,
  courseId,
  currentCourseId,
  wordCourseId,
  accountStudentId,
  current,
  choice,
  onChoice,
  files,
  result,
  lost,
  busy,
  rereading,
  error,
  onBack,
  onCancel,
  onImport,
}: {
  config: YearConfig
  /** 読み込んだあとのコース（Word のコースを選んだら、そのコース） */
  courseId: string
  /** いまの原稿のコース */
  currentCourseId: string
  /** 表紙の Word のコース（いまの原稿のコースと違うときだけ） */
  wordCourseId?: string
  /** ログインしたアカウントの学籍番号（学生のとき） */
  accountStudentId?: string | null
  /** いまの原稿の表紙（Word の値で替わる項目を、赤で知らせる） */
  current?: Pick<Report['basicInfo'], 'studentId' | 'name' | 'subtitleInput'>
  choice: CourseChoice
  onChoice: (c: Exclude<CourseChoice, null>) => void
  files: Partial<Record<Slot, File>>
  result: WordImportResult
  /** 読み込むと消える、ツールで書いた本文 */
  lost: LostChapter[]
  busy: boolean
  /** Word のコースで読み取り直している */
  rereading: boolean
  error: string | null
  onBack: () => void
  onCancel: () => void
  onImport: () => void
}) {
  const rereadSlow = useSlow(rereading)
  // 図の小さな画像（窓を閉じたら捨てる）
  const urls = useMemo(() => new Map(result.images.map((img) => [img.id, URL.createObjectURL(img.blob)])), [result])
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls])

  const { counts, cover, problems } = result
  const untitled = new Set(result.figures.filter((f) => !f.caption.trim()).map((f) => f.label))
  const fromTemplate = result.outline.some((o) => o.fromTemplate && !o.keptFromTool)
  const fromToc = result.outline.some((o) => o.fromToc)
  // 本文から写せるものが何もない（表紙の Word を本文に選んだなど）：写すと本文がひな形だけになるので、読み込ませない
  const nothing = !result.outline.some((o) => !o.fromTemplate) && counts.paragraphs === 0 && counts.figures === 0 && counts.tables === 0
  const course = findCourse(config, courseId)
  const currentName = findCourse(config, currentCourseId)?.name ?? ''
  const wordName = wordCourseId ? (findCourse(config, wordCourseId)?.name ?? '') : ''
  // コースが違うのに、まだどちらにするかを選んでいない（選ぶまで「読み込む」は押せない）
  const unchosen = !!wordCourseId && choice === null
  // 表紙に出るサブタイトル。Word のサブタイトルがコースの決まった形と合わなければ、決まった形の前後が付いて Word と違う文になるので、赤で知らせる
  const printedSubtitle = cover.subtitleInput === undefined ? undefined : course ? renderSubtitle(course, cover.subtitleInput) : cover.subtitleInput
  const subtitleOff = !!result.subtitleOffForm && !!printedSubtitle
  const idOff = !!accountStudentId && !!cover.studentId?.trim() && cover.studentId.trim().normalize('NFKC').toUpperCase() !== accountStudentId
  // 表紙を読んだか（表紙の Word を選んだか、本文の Word の前に書いた表紙から読めた：依頼者の選択 2026-10-27）
  const coverFromWord = !!files.cover || Object.values(result.cover).some((v) => !!v?.trim())
  // いまの表紙と違う値（読み込むと替わる。前は、ほかの項目と同じ見た目で並ぶだけで、替わることが目立たなかった：学生の試し 2026-10-29。mockups/v73 ⑧）
  const was = (now: string | undefined, word: string | undefined, same: (a: string, b: string) => boolean) => (now?.trim() && word?.trim() && !same(now.trim(), word.trim()) ? now.trim() : undefined)
  const changed: Record<string, string | undefined> = {
    学籍番号: was(current?.studentId, cover.studentId, (a, b) => a.normalize('NFKC').toUpperCase() === b.normalize('NFKC').toUpperCase()),
    氏名: was(current?.name, cover.name, (a, b) => tidyName(a) === tidyName(b)),
    サブタイトル: was(current?.subtitleInput, cover.subtitleInput, (a, b) => a === b),
  }
  const coverRows: [string, string | undefined, string?][] = [
    // コース：Word と違えば、選ぶまで赤く出す。Word にコースがなければ、いまのツールのコースのまま
    [
      'コース',
      wordCourseId ? (choice === 'keep' ? currentName : wordName) : course?.name,
      unchosen ? 'ng' : !result.coverCourseId && course ? 'keep' : undefined,
    ],
    // 学籍番号：ログインしたアカウントと違えば赤く出す（前は読み込んだあと、次に開いたときに初めて知らせていた。PC の試し 2026-10-24）
    ['学籍番号', cover.studentId, idOff ? 'ng' : undefined],
    ['氏名', cover.name],
    ['サブタイトル', printedSubtitle, subtitleOff ? 'ng' : undefined],
  ]
  return (
    <>
      {/* 開いたときは、ここから読み上げる（「読み込む」に移すと、中身を聞かずに押してしまうため） */}
      <div className="word-picked" tabIndex={-1} data-autofocus>
        <span>
          <WordIcon />
          本文：<b><FileName name={files.body?.name ?? ''} /></b>
        </span>
        {files.cover && (
          <span>
            <WordIcon />
            表紙：<b><FileName name={files.cover.name} /></b>
          </span>
        )}
        {files.toc && (
          <span>
            <WordIcon />
            目次：<b><FileName name={files.toc.name} /></b>
          </span>
        )}
        <button className="link" disabled={busy} onClick={onBack}>
          選び直す
        </button>
      </div>
      {nothing ? (
        <div className="word-warn">
          <b>本文の Word から、写せるものが見つかりませんでした</b>
          {result.skippedPlaceholders > 0 ? (
            // 書く前のひな形のまま（「〇〇〇〇」の行だけ）：書いた Word は、OneDrive などにある別のファイルだった（届いた声 1207-001：ダウンロードのフォルダの空のひな形を選んでいた）
            <>選んだ Word は、まだ書いていないひな形のままです（「〇〇〇〇」の行だけでした）。書いた Word が OneDrive など別の場所にないか確かめて、「選び直す」から選んでください。</>
          ) : (
            <>
              見出し（「Ⅰ．」「ⅰ．」）や段落が読み取れませんでした。本文の Word（例：<FileName name="04_本文.docx" />）を選んでいるかを確かめて、「選び直す」から選び直してください。
            </>
          )}
        </div>
      ) : (
        problems.length > 0 && (
          <div className="word-warn">
            <b>うまく読み取れなかったところが {countOf(problems.length)}あります</b>
            このまま読み込めます。読み込んだあと、ツールで直してください。
            <ul>
              {problems.map((p, i) => (
                <li key={i}>
                  <i className="word-dia" aria-hidden="true" />
                  <div>
                    <b><WithFileNames text={p.message} /></b>
                    {p.detail && <span><WithFileNames text={p.detail} /></span>}
                    {p.where && <span className="where">場所：{p.where}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )
      )}
      {wordCourseId && <CourseChoiceBox wordName={wordName} currentName={currentName} choice={choice} disabled={busy || rereading} onChoice={onChoice} />}
      <div className="word-count" role="group" aria-label="読み取った数">
        <span>
          大見出し<b>{counts.chapters}</b>
        </span>
        <span>
          中見出し<b>{counts.subheadings}</b>
        </span>
        <span>
          段落<b>{counts.paragraphs}</b>
        </span>
        <span>
          図<b>{counts.figures}</b>
        </span>
        <span>
          表<b>{counts.tables}</b>
        </span>
      </div>
      <div className="word-cols">
        <section>
          <h3>本文の組み立て</h3>
          <Outline outline={result.outline} untitled={untitled} lost={lost} />
          {fromTemplate && <p className="word-skip">「ツールのひな形で続ける」の章は、Word でまだ書いていない章です。ツールのひな形（書くことの説明）が入るので、続きはツールで書きます。</p>}
          {/* 目次にだけ書いた見出し（import/wordToc.ts）。読み取れなかった所ではないので、上の黄色の囲みには出さない */}
          {fromToc && <p className="word-skip">「目次から入れる」の見出しは、Word の目次にだけ書いてあった見出しです。見出しと空の段落が入るので、続きはツールで書きます。</p>}
          {result.skippedPlaceholders > 0 && <p className="word-skip">ひな形のままの行（「〇〇〇〇」「～～～～」だけの行）{result.skippedPlaceholders}行は写しません。</p>}
        </section>
        <section>
          <h3>表紙</h3>
          {coverFromWord ? (
            <>
              <dl className="word-cover">
                {coverRows.map(([label, value, mark]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    {value?.trim() ? (
                      <dd className={mark}>
                        {value}
                        {mark === 'ng' && label === 'コース' && <small>（いまのツールと違います）</small>}
                        {mark === 'ng' && label === '学籍番号' && <small>（ログインしたアカウントは {accountStudentId}。読み込んだあと、直してください）</small>}
                        {mark === 'keep' && <small>（Word に見つからないため、いまのまま）</small>}
                        {changed[label] && <small className="was">（今は「{changed[label]}」。読み込むと替わります）</small>}
                      </dd>
                    ) : (
                      <dd className="miss">（読み取れませんでした）</dd>
                    )}
                  </div>
                ))}
              </dl>
              {/* Word のサブタイトルが、コースの決まった形と合わない：表紙にどう出るかを知らせ、読み込んだあとで直すように伝える */}
              {subtitleOff && course && (
                <p className="word-sub-off">
                  Word のサブタイトル「{result.subtitleOffForm}」は、このコースの決まった形（{renderSubtitle(course, '〇〇')}）と違うため、表紙には「{printedSubtitle}」と出ます。読み込んだあと、表紙のサブタイトルを確かめて直してください。
                </p>
              )}
            </>
          ) : (
            <p className="word-none">表紙の Word は選んでいません。表紙は、今のツールの表紙のままです。</p>
          )}
          <h3>図・表</h3>
          {result.figures.length === 0 && result.tables.length === 0 && <p className="word-none">図・表はありません。</p>}
          {result.figures.length > 0 && (
            <div className="word-figs">
              {result.figures.map((f) => {
                const url = f.imageId ? urls.get(f.imageId) : undefined
                const noTitle = !f.caption.trim()
                return (
                  <figure key={f.label} className={noTitle || !f.imageId ? 'problem' : ''}>
                    {url ? <img src={url} alt="" /> : <span className="noimg">{f.imageId ? '' : '画像なし'}</span>}
                    <figcaption>
                      <Keep text={`${f.label}　${noTitle ? '（タイトルなし）' : f.caption}`} />
                    </figcaption>
                  </figure>
                )
              })}
            </div>
          )}
          {result.tables.map((t) => (
            <div key={t.label} className="word-tbl">
              {Icon.table}
              {t.label}　{t.caption.trim() || '（タイトルなし）'}
              <small>{t.rows}行</small>
            </div>
          ))}
        </section>
      </div>
      <div className="word-keep">
        {keepIcon}
        <div>
          <b>
            <Keep text="いまのツールの原稿は「自動の控え」に残します" />
          </b>
          {/* ツールで書いた本文が消えるときは、どの章の何段落かを先に知らせる（同じ Word を読み込み直したときなど） */}
          {lost.length > 0 && (
            <strong className="word-lost">
              {lost.map((l) => `${l.heading}（ツールで書いた${lostCounts(l)}）`).join('、')}は消えます。ツールで書いた分を続けるなら、読み込まずに「やめる」を押します。
            </strong>
          )}
          <Keep
            text={
              coverFromWord
                ? `本文は Word の中身に入れ替わり、表紙の学籍番号・氏名・サブタイトル${wordCourseId && choice === 'word' ? '・コース' : ''}も Word のものになります（抄録・作品写真・引用・参考文献はそのまま）。`
                : '本文は Word の中身に入れ替わります（表紙・抄録・作品写真・引用・参考文献はそのまま）。'
            }
          />
          <Keep text="元に戻したいときは「読み込む前の原稿に戻す」か「バックアップ・作り直す」から戻せます。" />
        </div>
      </div>
      {error && (
        <p className="word-error" role="alert">
          <WithFileNames text={error} />
        </p>
      )}
      <div className="word-status" role="status">
        {rereading && <p className="busy">Word のコースで読み取り直しています…{rereadSlow ? '（数秒かかることがあります）' : ''}</p>}
        {unchosen && !nothing && <p className="word-choose">表紙の Word のコースか、いまのコースかを選ぶと、「読み込む」を押せます。</p>}
      </div>
      <div className="row-buttons">
        <span className="spacer" />
        <button disabled={busy} onClick={onCancel}>
          やめる
        </button>
        <button className="primary word-import" disabled={busy || nothing || unchosen || rereading} onClick={onImport}>
          <BusyLabel busy={busy} text="読み込んでいます…">
            読み込む
          </BusyLabel>
        </button>
        {/* 読み込む（図の画像をこの端末に保存して、紙面を組み直す）のが2秒を過ぎたら。図が多いと十数秒かかることがある。
            段の中に置く（段のうしろに置くと、段が窓のいちばん後ろでなくなり、スマホで窓の下に止まらなかった：スマホの試し 2026-10-25） */}
        <SlowNote busy={busy} text={result.images.length > 3 ? '図が多いと、十数秒かかることがあります' : '数秒かかることがあります'} className="row-note" />
      </div>
    </>
  )
}

// ---- ③ 写したあと：「つぎにすること」 ----

interface TodoProps {
  editor: ReportEditor
  snap: EditorSnapshot
  config: YearConfig
  todo: WordTodo
  onUpdate: (todo: WordTodo) => void
  onClose: () => void
  /** 「読み込む前の原稿に戻す」（控えを探して、確かめて、戻し終えるまで。その間、ボタンに「戻しています…」） */
  onRestore: () => Promise<void> | void
  /** 紙面へ移る前に呼ぶ（スマホ：チェックの欄を閉じる） */
  onPick?: () => void
}

/**
 * 写したあとの「つぎにすること」（案B）。右の欄（スマホはチェックの欄）の上に、閉じる（×）まで残す。
 * 済んだものに ✓：エラーが0になった・読み取れなかったところを「直した」・本文を見て図と改ページの位置を「確かめた」・表紙を見て「確かめた」を押した（表紙のページを開いただけでは済みにしない）。
 * 済んだ項目は1行にたたむ。図の位置は改ページの位置と一緒に確かめる（前は図を1枚ずつ「図1へ」で見て、図24枚では24回押した：学生の試し 2026-10-29。依頼者の選択 mockups/v74 ⑧ 案A）
 */
export function WordTodoCard({ editor, snap, config, todo, onUpdate, onClose, onRestore, onPick }: TodoProps) {
  // 下の「直すところ」のエラーの数（スマホの下のタブの上の帯の数と同じ）。前はすべてのエラー（本文のページ・抄録・作品写真など、
  // 「進み具合」の側に出るものも）を数え、「あと6件（下の一覧）」なのに「直すところ 0」と食い違っていた（学生の試し 2026-10-24）
  const errors = checkSummary(snap, config).errors
  const hasFigures = snap.report.body.some((c) => c.blocks.some((b) => b.type === 'figureRow'))
  // 表紙の空いている項目（空のまま「確かめた」で済みにならないように：学生の試し 2026-10-29）
  const info = snap.report.basicInfo
  const coverMissing = (
    [
      ['学籍番号', info.studentId],
      ['氏名', info.name],
      ['サブタイトル', info.subtitleInput],
    ] as const
  )
    .filter(([, v]) => !v.trim())
    .map(([label]) => label)
  // 「表紙の〜を読み取れませんでした」は、表紙を入れたら出さない（入れたあとも残り、「直した」を押すまで ✓ にならなかった：学生の試し 3回目 2026-10-29）
  const problems = (todo.problems ?? []).filter((p) => !(coverMissing.length === 0 && p.where === '表紙' && /^表紙の.*を読み取れませんでした$/.test(p.message)))
  const problemsDone = !!todo.problemsChecked
  const coverDone = todo.coverChecked && coverMissing.length === 0
  const steps = [errors === 0, ...(problems.length > 0 ? [problemsDone] : []), todo.pagesChecked, coverDone]
  const allDone = steps.every(Boolean)
  // 項目の説明は、次にする1つ（と、押して確かめている途中の項目）だけに出す。済んだ・まだ先の項目は名前だけの1行
  // （一覧が右の欄の半分を占め、セルフチェックが1〜2行しか見えなかった：学生の試し 3回目 2026-10-29。依頼者の選択 mockups/v76 ② 案A）
  const nextStep = steps.findIndex((done) => !done)
  const pagesAt = problems.length > 0 ? 2 : 1
  const say = (at: number, doing = false) => nextStep === at || doing
  // 確かめている途中の項目：ほかの項目を確かめ始めたら、そちらだけ（済んでいれば、もう一方も）
  // （表紙を確かめ終えても、本文はまだ見ていなければ「本文へ」のまま：学生の試し 5回目 2026-10-30）
  const pagesDoing = todo.pagesSeen && (todo.doing === undefined || todo.doing === 'pages')
  const coverDoing = todo.coverSeen && (todo.doing === undefined || todo.doing === 'cover')
  const ask = useAsk()
  // まだ済んでいない項目があるときは、確かめてから閉じる（閉じると「読み込む前の原稿に戻す」も消え、もう出ない。
  // 前は × ですぐ閉じた：学生の試し 2026-10-29）
  const closeTodo = async () => {
    const left = steps.filter((done) => !done).length
    if (left > 0 && !(await ask.confirm(`まだ確かめていない項目が${left}つあります。閉じると、この一覧と「読み込む前の原稿に戻す」は出なくなります。閉じますか？`, { title: '「つぎにすること」を閉じますか？', ok: '閉じる' }))) return
    onClose()
  }
  const when = new Date(todo.at).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const [restoring, restore] = useBusy<'restore'>()

  // 「表紙へ」：表紙のページへ移るだけ（済みにはしない）。表紙を見て、合っていたら「確かめた」を押して済みにする
  const goCover = () => {
    onPick?.()
    onUpdate({ ...todo, coverSeen: true, doing: 'cover' })
    void editor.goToPage(0, 'fade')
  }
  const confirmCover = () => onUpdate({ ...todo, coverSeen: true, coverChecked: true })
  // 「本文へ」：本文の最初のページへ移る。最後のページまで見て、図と改ページの位置がよければ「確かめた」を押して済みにする
  const goPages = () => {
    onPick?.()
    onUpdate({ ...todo, pagesSeen: true, doing: 'pages' })
    const first = snap.layout?.kinds.indexOf('body') ?? -1
    if (first >= 0) void editor.goToPage(first, 'fade')
  }
  const confirmPages = () => onUpdate({ ...todo, pagesSeen: true, pagesChecked: true })
  const box = (done: boolean) => (
    <i className="box" role="img" aria-label={done ? '済み' : 'まだ'}>
      {done && checkIcon}
    </i>
  )

  return (
    <section className="word-todo" aria-label="Word から写したあとに、つぎにすること">
      <div className="hd">
        {/* 写した日時は、マウスを乗せたときだけ（一覧を短くするため：mockups/v76 ② 案A） */}
        <b title={`${when} に写しました`}>
          <WordIcon />
          Word から写しました
        </b>
        {/* close：スマホのチェックの欄を開いたとき、ここに移らないように（useDialogFocus） */}
        <button className="x close" aria-label="「つぎにすること」を閉じる" title="閉じる（もう出しません）" onClick={() => void closeTodo()}>
          ×
        </button>
      </div>
      <p>
        {allDone ? (
          'すべて済みました。× で閉じてください。'
        ) : (
          <>
            のこり <b>{steps.filter((done) => !done).length}つ</b>。済んだら、移しかえは終わりです
          </>
        )}
      </p>
      <ul>
        <li className={errors === 0 ? 'done' : ''}>
          {box(errors === 0)}
          <div>
            <b>セルフチェックのエラーを直す</b>
            {/* 下の「直すところ」には要確認（黄）も並ぶので、赤いエラーの数だと分かるように（「あと1件」と「直すところ 3」が食い違って見えた：学生の試し 2026-10-29） */}
            {errors > 0 && (
              <small>
                あと <em>{errors}件</em>（下の「直すところ」の赤いエラー）
              </small>
            )}
          </div>
          <span />
        </li>
        {problems.length > 0 && (
          <li className={problemsDone ? 'done' : ''}>
            {box(problemsDone)}
            <div>
              <b>読み取れなかったところを直す</b>
              {!problemsDone && (
                <details className="todo-problems">
                  <summary>{countOf(problems.length)}（押して見る）</summary>
                  <ul>
                    {problems.map((p, i) => (
                      <li key={i}>
                        <WithFileNames text={p.message} />
                        {p.where && <span className="where">場所：{p.where}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            {problemsDone ? (
              <span />
            ) : (
              <button className="go problems-ok" onClick={() => onUpdate({ ...todo, problemsChecked: true })}>
                直した
              </button>
            )}
          </li>
        )}
        <li className={todo.pagesChecked ? 'done' : ''}>
          {box(todo.pagesChecked)}
          <div>
            <b>{hasFigures ? '図と改ページの位置を確かめる' : '改ページの位置を確かめる'}</b>
            {!todo.pagesChecked && say(pagesAt, pagesDoing) && (
              <small>
                {pagesDoing
                  ? `最後のページまで見て、${hasFigures ? '図と改ページ' : '改ページ'}の位置がよければ「確かめた」を押します`
                  : hasFigures
                    ? '図の大きさが Word と変わるため、図や改ページの位置がずれることがあります。全ページを見て、必要なら直す'
                    : '文字の組み方が Word と変わるため、改ページの位置がずれることがあります。全ページを見て、必要なら改ページを入れる・消す'}
              </small>
            )}
          </div>
          {todo.pagesChecked ? (
            <span />
          ) : pagesDoing ? (
            <button className="go pages-ok" onClick={confirmPages}>
              確かめた
            </button>
          ) : (
            <button className="go" onClick={goPages}>
              本文へ
            </button>
          )}
        </li>
        <li className={coverDone ? 'done' : ''}>
          {box(coverDone)}
          <div>
            <b>表紙を確かめる</b>
            {!coverDone && say(pagesAt + 1, coverDoing) && (
              <small>
                {coverMissing.length > 0 && coverDoing
                  ? `${coverMissing.join('・')}が空です。表紙に入れてから「確かめた」を押します`
                  : coverDoing
                    ? 'コース・学籍番号・氏名・サブタイトルが合っていたら「確かめた」を押します'
                    : 'コース・学籍番号・氏名・サブタイトルが合っているか'}
              </small>
            )}
          </div>
          {coverDone ? (
            <span />
          ) : coverDoing && coverMissing.length === 0 ? (
            <button className="go cover-ok" onClick={confirmCover}>
              確かめた
            </button>
          ) : (
            <button className="go" onClick={goCover}>
              表紙へ
            </button>
          )}
        </li>
      </ul>
      <button className="undo" disabled={!!restoring} onClick={() => void restore('restore', onRestore, { paintFirst: false })}>
        <BusyLabel busy={!!restoring} text="戻しています…">
          {Icon.undo}読み込む前の原稿に戻す
        </BusyLabel>
      </button>
    </section>
  )
}
