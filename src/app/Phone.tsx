import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { YearConfig } from '../config'
import type { EditorSnapshot, ReportEditor } from '../editor/reportEditor'
import { findEditable, type EditableKind } from '../editor/reportOps'
import { setWritingZoomOn, writingZoomOn } from '../editor/pinchZoom'
import { BAND_SIDE_QUERY, forTouch, paragraphHint, photoToolsAtSide } from './bandText'
import { Icon } from './icons'
import { useAsk, type Ask } from './ask'
import { SelectionTools } from './Palette'
import { TableSizeSheet } from './TableSize'
import { ON_MAC } from '../editor/selectionBar'
import { useBackToClose } from './useBackToClose'
import { ShapeFace, TableShapeSheet } from './tableShape'
import { SHAPE_TEXTS } from './tableShapeTexts'
import { BackupLabel } from './dialogs'
import { Spinner } from './Busy'
import { CheckBody, CopyNote, CourseNotice, DeadlineChip, DriveStoppedNote, ExportNote, FeedbackLink, HelpButton, PageThumbs, SaveChip, SourceNotice, Tally } from './SidePanel'
import { checkSummary } from './checkSummary'
import { keepFocus, PAGE_CONTEXT, pageName, swallowSecondClick, touchPrimary, useBandSide, useTouchLandscape } from './uiShared'
import { DriveChip, DriveMenu, type DriveControls } from './DriveUi'
import type { SaveState } from './useAutosave'
import { useDialogFocus } from './useDialogFocus'
import { UndoBar } from './UndoBar'
import { useUndoNotice } from './useUndoNotice'
import { WordImportLink } from './WordImport'
import { abstractCharCount, type ReportFinding } from '../checker/reportChecks'

/**
 * 書いている間の道具の、いまは押せないボタン（戻す・やり直す）。disabled にすると、押したときにボタンが受け取らず、
 * 書く欄からカーソルが外れて書き終わりになっていた（はじめて使う学生の試し 2026-10-21）。押せる形のまま薄くし、押しても何もしない
 */
const offWhen = (off: boolean) => ({ 'aria-disabled': off || undefined, className: off ? 'off' : undefined })

/**
 * スマホ版の画面（mockups/v7 案2 から）。
 * 上：細い帯（名前・保存・戻す・やり直す・メニュー）／中：紙面（左右・上下にはらってめくる。上下は拡大していないとき。2本の指で広げる・縮める）／
 * 下：タブ（ページ一覧・追加・チェック・PDF・使い方）
 * 紙面の欄をタップすると、紙面を拡大して、紙面の上でそのまま書き、キーボードのすぐ上に細い道具を出す（DirectBar。2026-10-20 から。app/phoneDirect.ts）。
 * 予備の ?direct=0 の端末では、前のとおり、画面の下から大きな文字の書く欄が出る（EditSheet）。「完了」は、どちらも1ページ全体の表示に戻す
 */

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const PhoneIcon = {
  menu: svg(<path d="M4 7h16M4 12h16M4 17h16" />),
  pages: svg(<path d="M4 4h7v9H4zM13 4h7v9h-7zM4 15h7v5H4zM13 15h7v5h-7z" />),
  plus: svg(<path d="M12 5v14M5 12h14" />),
  check: svg(<path d="M5 12.5l4.5 4.5L19 7.5" />),
}

const KIND_LABELS: Record<EditableKind, string> = {
  field: '表紙の項目',
  abstractParagraph: '段落',
  chapter: '大見出し',
  subheading: '中見出し',
  paragraph: '段落',
  figureCaption: '図のタイトル',
  tableCaption: '表のタイトル',
  tableCell: '表のセル',
}

/** 表紙の項目の名前 */
const FIELD_LABELS: Record<string, string> = { 'basic:studentId': '学籍番号', 'basic:name': '氏名', 'basic:subtitleInput': 'サブタイトル' }

type SheetKind = 'pages' | 'add' | 'check' | 'menu' | null

/**
 * 画面の下から出る欄（ページ一覧・追加・チェック・メニュー）。
 * 窓と同じく、開くと中に移り、Tab で外に出ず、Esc で閉じ、閉じると開く前の場所（下のタブなど）に戻る
 */
function Sheet({ title, extra, onClose, children }: { title: string; extra?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useDialogFocus(ref, onClose)
  useBackToClose(onClose)
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="grab" />
        <header className="sheet-head">
          <h2>{title}</h2>
          {extra}
          {/* close：開いたときは「×」ではなく、中の最初の操作できるものに移る（useDialogFocus） */}
          <button className="sheet-close close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </>
  )
}

/**
 * スマホの「表を削除」は、確かめてから消す（「完了」のすぐ下にあり、押すと確かめずに表が消えていた：学生の試し 3回目 2026-10-29。
 * 依頼者の選択 mockups/v76 ① 案B）
 */
const TABLE_REMOVE_CONFIRM = 'この表を削除しますか？\n表の中の字と画像も、いっしょに消えます。\n（画面の上の「戻す」で戻せます）'

/** 確かめてから表を消す。「やめる」なら、書いていた所で書き続ける（確かめの窓を出すと、書く欄が閉じるため） */
async function removeTableAsked(editor: ReportEditor, ask: Ask, tableId: string): Promise<void> {
  const id = editor.getSnapshot().editingId
  const caret = editor.writingCaret ?? 0
  if (await ask.confirm(TABLE_REMOVE_CONFIRM, { ok: '削除する', danger: true })) return editor.removeTable(tableId)
  if (id && !editor.getSnapshot().editingId && findEditable(editor.getSnapshot().report, id)) editor.openEditor(id, caret)
}

/**
 * 下から出る書く欄。入力欄そのもの（.overlay-editor）は、編集の中核が host の中に入れる。
 * 段落・見出し・表（表のセル・タイトルを書いているときの「この表を削除」）を削除すると、書く欄が閉じて中の「戻す」も見えなくなるので、
 * 画面の下に「戻す」の知らせが出る（UndoBar）。
 * キーボードを閉じているときは、下のタブ（ページ一覧・追加など）の上に出す（タブを隠さない。index.css の「はじめて使う学生の試し（2回目）」）
 */
function EditSheet({ editor, snap, hostRef }: { editor: ReportEditor; snap: EditorSnapshot; hostRef: React.RefObject<HTMLDivElement | null> }) {
  const ask = useAsk()
  const id = snap.editingId
  const editable = id ? findEditable(snap.report, id) : undefined
  const hint = id && editable && !editable.text.trim() ? paragraphHint(snap.report, id) : undefined
  const issues = id ? snap.findings.filter((f) => f.blockId === id) : []
  const removable = snap.editingKind === 'paragraph' || snap.editingKind === 'abstractParagraph' || snap.editingKind === 'subheading' || snap.editingKind === 'chapter'
  // 表のセル・タイトルを書いているときの表
  const tableId = id && (snap.editingKind === 'tableCell' || snap.editingKind === 'tableCaption') ? editor.tableIdOf(id) : null
  const tableBlock = tableId ? snap.report.body.flatMap((c) => c.blocks).find((b) => b.id === tableId) : undefined
  const table = tableBlock?.type === 'table' ? tableBlock : undefined
  // 「表を入れる」で出す、表の大きさを選ぶ欄（mockups/v35 ②）
  const [tableSheet, setTableSheet] = useState(false)
  // 「表の形」で出す、表の形を整える欄（mockups/v45 案A）
  const [shapeSheet, setShapeSheet] = useState(false)
  // 書く欄の「戻す」「やり直す」：戻した（やり直した）あとも、書いていた欄が残っていれば、書く欄を開いたままにする
  // （閉じると、続けて「やり直す」を押せないため。mockups/v35 ④）
  const undoRedo = (run: () => void) => {
    run()
    const still = id ? findEditable(editor.getSnapshot().report, id) : undefined
    if (id && still) editor.openWhenReady(id, still.text.length)
  }
  return (
    <>
    {/* 紙面で直接書く間は出さない（予備の ?direct=0 の端末で、下の欄で書くときだけ出す） */}
    <section className={`edit-sheet${snap.editingId && snap.sheet ? ' open' : ''}`} aria-label="書く欄">
      <header className="es-head">
        <span className="where">
          {pageName(snap)} ・ <b>{(id && FIELD_LABELS[id]) ?? (snap.editingKind ? KIND_LABELS[snap.editingKind] : '')}</b>を書いています
        </span>
        <button className="done" onMouseDown={keepFocus} onClick={() => editor.finishEditing()}>
          完了
        </button>
      </header>
      {/* 空の段落を書き始めるとき：ひな形の「ここに何を書くか」（紙面では小さくて読めないため。mockups/v32 ④ 案A） */}
      {hint && (
        <p className="es-hint">
          <b>ここに書くこと：</b>
          {hint}
        </p>
      )}
      <div className="es-host" ref={hostRef} />
      <div className="es-meta">
        <span>{editable ? `${editable.text.length}字` : ''}</span>
        {issues.length > 0 && <span className="ng">{issues[0].title}{issues.length > 1 ? ` ほか${issues.length - 1}件` : ''}</span>}
      </div>
      <div className="es-tools">
        {snap.editingKind === 'paragraph' && (
          <button onMouseDown={keepFocus} onClick={() => void editor.addFigure()}>
            {Icon.figure}図を入れる
          </button>
        )}
        {/* 表を入れる：大きさ（列・行）を選ぶ小さな欄を出す。素材表もその欄の中（mockups/v35 ②） */}
        {snap.editingKind === 'paragraph' && (
          <button className={tableSheet ? 'on' : undefined} onMouseDown={keepFocus} onClick={() => setTableSheet(true)}>
            {Icon.table}表を入れる
          </button>
        )}
        {tableId && (
          <>
            {/* 画像は、書いているマス1つに入れるので、表全体を変える道具より前に置く（依頼者の判断） */}
            {snap.editingKind === 'tableCell' && (
              <button onMouseDown={keepFocus} onClick={() => (editor.currentCellHasImage(tableId) ? editor.removeCellImage(tableId) : void editor.setCellImage(tableId))}>
                {Icon.image}
                {editor.currentCellHasImage(tableId) ? '画像を外す' : '画像'}
              </button>
            )}
            <button onMouseDown={keepFocus} onClick={() => editor.addTableRow(tableId)}>
              {Icon.rowAdd}行
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.addTableColumn(tableId)}>
              {Icon.colAdd}列
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.removeTableRow(tableId)}>
              {Icon.rowRemove}行を消す
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.removeTableColumn(tableId)}>
              {Icon.colRemove}列を消す
            </button>
            {/* 表の形（列の幅・項目の列・行の高さ）：押すと下から欄が出て、絵を見て選ぶ（mockups/v45 案A）。自分で決めるのときは「同じ幅に戻す」も（列の幅は、紙面の丸いつまみで変える） */}
            {table && (
              <button className={`shape-btn${shapeSheet ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={shapeSheet} onMouseDown={keepFocus} onClick={() => setShapeSheet(true)}>
                <ShapeFace />
              </button>
            )}
            {table?.widths === 'custom' && (
              <button onMouseDown={keepFocus} onClick={() => editor.resetTableColWidths(tableId)}>
                {Icon.evenColumns}
                {SHAPE_TEXTS.even}
              </button>
            )}
            {/* 表ごと消す（画面の下に「表を削除しました［戻す］」）。前は、閉じてから表のタイトル（ページ全体の表示では高さ 7px ほど）をタップするしかなかった */}
            <button
              className="danger"
              onMouseDown={keepFocus}
              onClick={() => void removeTableAsked(editor, ask, tableId)}
            >
              {Icon.remove}この表を削除
            </button>
          </>
        )}
        {removable && (
          <button
            className="danger"
            onMouseDown={keepFocus}
            onClick={async () => {
              if (snap.editingKind === 'chapter' && editor.chapterWritten(id!) && !(await ask.confirm('大見出しを削除すると、その中の中見出し・段落・図表もすべて消えます。削除しますか？\n（画面の上の「戻す」で戻せます）', { ok: '削除する', danger: true }))) return
              editor.removeBlock(id!)
            }}
          >
            {Icon.remove}削除
          </button>
        )}
        {/* 「戻す」の横に「やり直す」（戻しすぎたときに進める。mockups/v35 ④）。折り返すときも2つ並べたまま */}
        <span className="es-undo">
          <button onMouseDown={keepFocus} {...offWhen(!snap.canUndo)} onClick={() => snap.canUndo && undoRedo(() => editor.undo())}>
            {Icon.undo}戻す
          </button>
          <button onMouseDown={keepFocus} {...offWhen(!snap.canRedo)} onClick={() => snap.canRedo && undoRedo(() => editor.redo())}>
            {Icon.redo}やり直す
          </button>
        </span>
      </div>
    </section>
    {shapeSheet && table && tableId && <TableShapeSheet editor={editor} table={table} tableId={tableId} onClose={() => setShapeSheet(false)} />}
    {/* 表の大きさを選ぶ欄（書く欄の外に置く。書く欄より上に重ねるため） */}
    {tableSheet && snap.editingKind === 'paragraph' && (
      <TableSizeSheet
        onInsert={(size) => {
          editor.addTable('blank', size)
          setTableSheet(false)
        }}
        onMaterial={() => {
          editor.addTable('material')
          setTableSheet(false)
        }}
        onClose={() => setTableSheet(false)}
      />
    )}
    </>
  )
}

/**
 * スマホで紙面に直接書く（app/phoneDirect.ts）：紙面に重ねた書く欄で書いている間、キーボードのすぐ上に出す細い道具。
 * 「戻す」「やり直す」は、まず書く欄の中で打った字を戻す（キーボードは出たまま）。戻す字がなければ、原稿を戻す。
 * 本文の段落なら「図を入れる」「表を入れる」。表のタイトル・セルなら、2段目に表の道具（行・列を足す・消す、セルの画像、表の形、表を削除）。
 * 2段目は、画面の幅に入る1段（横にずらさない。どれも 44px 以上。mockups/v45 案A）。表の形は、押すと下から出る欄で選ぶ（app/tableShape.tsx）
 * 「完了」は書き終えて、1ページ全体の表示に戻す
 */
/** 紙面で直接書くとき、字を大きくする方法を、はじめて書くとき1回だけ知らせる（字は 10px ほどで小さい：mockups/v48 A） */
const PINCH_TIP_KEY = 'sotsugyo-seisaku-report-pinch-tip'
const pinchTipDone = () => {
  try {
    return localStorage.getItem(PINCH_TIP_KEY) === 'done'
  } catch {
    return true
  }
}
const markPinchTip = () => {
  try {
    localStorage.setItem(PINCH_TIP_KEY, 'done')
  } catch {
    // 覚えられなくても動く
  }
}

/**
 * 「字を大きくするには／2本の指で広げます」（上の帯のすぐ下）。× で閉じる。書き終えたら、もう出さない（1回だけ）。
 * × を押しても書く欄からカーソルを外さない（キーボードを閉じない）。
 * hidden：はじめての案内・指差し確認が出ている間は出さない（前は、氏名を入れるときに案内の吹き出しの下に隠れたまま「見た」ことになり、
 * 本文を書くときにはもう出なかった。学生の試し 2026-10-24）。見えたときだけ「見た」にする
 */
function PinchTip({ hidden }: { hidden: boolean }) {
  const [shown, setShown] = useState(() => !pinchTipDone())
  const ref = useRef<HTMLDivElement>(null)
  const visible = shown && !hidden
  useEffect(() => {
    if (!visible) return
    // 2本の指で広げたら（言われたとおりにできたら）、すぐ閉じる（前は、その段落を書き終えるまで紙面の上の行を隠していた：スマホの試し 2026-10-25）
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length < 2) return
      markPinchTip()
      setShown(false)
    }
    window.addEventListener('touchmove', onTouch, { passive: true })
    // マウス：Ctrl＋ホイールで大きさを変えたら閉じる
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      markPinchTip()
      setShown(false)
    }
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchmove', onTouch)
      markPinchTip()
    }
  }, [visible])
  useLayoutEffect(() => {
    const el = ref.current
    const top = document.querySelector('.p-top')?.getBoundingClientRect().bottom ?? 48
    if (el) el.style.top = `${top + 8}px`
  })
  if (!visible) return null
  return (
    <div className="pinch-tip" ref={ref} role="note">
      <b>字を大きくするには</b>
      {/* マウスで使っている（パソコンの窓が狭い・ブラウザを拡大した）ときは、2本の指ではなく Ctrl＋ホイール（mockups/v73 ⑨） */}
      <span>{matchMedia('(any-pointer: coarse)').matches ? '2本の指で広げます（次からも、その大きさで書けます）' : ON_MAC ? 'トラックパッドを2本の指で広げます（次からも、その大きさで書けます）' : 'Ctrl を押しながらホイールを回します（次からも、その大きさで書けます）'}</span>
      <button
        type="button"
        aria-label="閉じる"
        onMouseDown={keepFocus}
        onClick={() => {
          markPinchTip()
          setShown(false)
        }}
      >
        ×
      </button>
    </div>
  )
}

/** 横向きで紙面に書くとき、縦向きの方が紙面を広く見られることを、はじめて1回だけ知らせる（mockups/v63 ② 案B） */
const LAND_TIP_KEY = 'sotsugyo-seisaku-report-land-tip'
const LAND_TIP_MS = 5000

/**
 * 「縦向きにすると、紙面を広く見ながら書けます」（画面の上。横向きで書いている間は上の帯を隠しているので、その所に出す）。
 * 5秒で消え、次からは出さない。字を大きくする案内（PinchTip）が出ている間は出さない（次に横向きで書いたときに出す）
 */
function LandTip({ hidden }: { hidden: boolean }) {
  const landscape = useTouchLandscape()
  const [done, setDone] = useState(() => {
    try {
      return localStorage.getItem(LAND_TIP_KEY) === 'done'
    } catch {
      return true
    }
  })
  const visible = landscape && !done && !hidden
  useEffect(() => {
    if (!visible) return
    try {
      localStorage.setItem(LAND_TIP_KEY, 'done')
    } catch {
      // 覚えられなくても動く（次も出る）
    }
    const timer = window.setTimeout(() => setDone(true), LAND_TIP_MS)
    // 打ち始めたら消す（iPhone SE の横向きで、書いている行に重なっていた：学生の試し 2026-10-29）
    // 変換しない字（英数字）は input が来ない書き方もあるので、beforeinput・keydown でも消す（学生の試し 3回目 2026-10-29）
    const typed = () => setDone(true)
    const kinds = ['input', 'beforeinput', 'keydown'] as const
    for (const k of kinds) document.addEventListener(k, typed, true)
    return () => {
      window.clearTimeout(timer)
      for (const k of kinds) document.removeEventListener(k, typed, true)
    }
  }, [visible])
  if (!visible) return null
  return (
    <div className="land-tip" role="status">
      縦向きにすると、紙面を広く見ながら書けます
    </div>
  )
}

/**
 * スマホで抄録を書いている間の字数（キーボードの上の道具のいちばん上。前は、チェックを開かないと字数が見えなかった：
 * 学生の試し 2026-10-29。依頼者の選択 mockups/v74 ④ 案A）
 */
function AbstractCount({ editor, snap }: { editor: ReportEditor; snap: EditorSnapshot }) {
  const n = abstractCharCount(snap.report)
  const lines = snap.layout?.abstractLines
  const { minChars, maxChars, minLines, capacity } = editor.abstractLimits
  // 行数も出す（字数が範囲に入っていても、行が多いと1ページに入らない。前は「範囲に入っています」のままだった：学生の試し 3回目 2026-10-29）。
  // 行数の上限はなく、1ページに入る行数まで（依頼者の判断 2026-10-31）
  const chars = `${minChars}〜${maxChars}字。`
  const rest =
    n < minChars ? <>{chars}あと<b>{minChars - n}</b>字</> : n > maxChars ? <>{chars}<b>{n - maxChars}</b>字多い</> : lines !== undefined && lines > capacity ? <>{`1ページに${capacity}行まで。`}<b>{lines - capacity}</b>行多い</> : lines !== undefined && lines < minLines ? <>{`${minLines}行以上。`}あと<b>{minLines - lines}</b>行以上</> : '範囲に入っています'
  return (
    <p className="db-count" aria-live="polite">
      抄録 <b>{n}字</b>
      {lines !== undefined && <>・<b>{lines}行</b></>}（{rest}）
    </p>
  )
}

/**
 * スマホで書いている間、本文の幅より大きく広げているときの「幅に合わせる」（上の帯のすぐ下の右。押すと本文の幅に戻し、次からもその大きさで書く）。
 * 2本の指で広げたままで、行の両端が画面の外に出て、戻し方が分からなかった（学生の試し 2026-10-29。依頼者の選択 mockups/v74 ③ 案A）
 */
function FitWidth({ editor }: { editor: ReportEditor }) {
  const ref = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const top = document.querySelector('.p-top')?.getBoundingClientRect().bottom ?? 48
    if (el) el.style.top = `${top + 8}px`
  })
  return (
    <button ref={ref} className="fit-width" onMouseDown={keepFocus} onClick={() => editor.fitWritingWidth()}>
      {Icon.fitWidth}
      幅に合わせる
    </button>
  )
}

function DirectBar({ editor, snap, guiding, issue }: { editor: ReportEditor; snap: EditorSnapshot; guiding: boolean; issue?: { title: string; more: number } | null }) {
  const ask = useAsk()
  const id = snap.editingId
  const editable = id ? findEditable(snap.report, id) : undefined
  // 空の段落を書き始めるとき：ひな形の「ここに何を書くか」（下の書く欄と同じ）
  const hint = id && editable && !editable.text.trim() ? paragraphHint(snap.report, id) : undefined
  const paragraph = snap.editingKind === 'paragraph'
  // 段落・見出しを書いているときは「削除」も出す（段落ごと消す。画面の下に「〜を削除しました［戻す］」。mockups/v48 E）
  const removable = snap.editingKind === 'paragraph' || snap.editingKind === 'abstractParagraph' || snap.editingKind === 'subheading' || snap.editingKind === 'chapter'
  // 表のセル・タイトルを書いているときの表
  const tableId = id && (snap.editingKind === 'tableCell' || snap.editingKind === 'tableCaption') ? editor.tableIdOf(id) : null
  const tableBlock = tableId ? snap.report.body.flatMap((c) => c.blocks).find((b) => b.id === tableId) : undefined
  const table = tableBlock?.type === 'table' ? tableBlock : undefined
  const cellImage = !!tableId && snap.editingKind === 'tableCell' && editor.currentCellHasImage(tableId)
  const [tableSheet, setTableSheet] = useState(false)
  const [shapeSheet, setShapeSheet] = useState(false)
  // 「＋追加」：本文の段落・見出しを書いているとき。押すと、道具の上に大見出し・中見出し・改ページ（ほかの欄に移ったら閉じる）
  const addable = paragraph || snap.editingKind === 'subheading' || snap.editingKind === 'chapter'
  const chapterJoined = snap.editingKind === 'chapter' && !!id && editor.chapterIsJoined(id)
  const minorHeading = snap.editingKind === 'subheading' && !!id && editor.subheadingIsMinor(id)
  const [addFor, setAddFor] = useState<string | null>(null)
  const addOpen = addable && !!id && addFor === id
  const setAddOpen = (open: boolean) => setAddFor(open ? id : null)
  // すばやく2回押した2回目は、閉じたこの段の下（紙面）に当てない（書き始めた見出しが閉じ、下の別の見出しが開いて、打った字がそこに入った：
  // 学生の試し 4回目 2026-10-30）
  const addThen = (run: () => void) => (e: React.MouseEvent) => {
    swallowSecondClick(e, 1000)
    setAddFor(null)
    run()
  }
  // 書く欄の中で戻せなければ、原稿を戻す（書く欄はいったん閉じ、欄が残っていれば、組み直してから開き直す。下の書く欄と同じ）
  const undoRedo = (typing: () => boolean, run: () => void) => {
    if (typing()) return
    run()
    const still = id ? findEditable(editor.getSnapshot().report, id) : undefined
    if (id && still) editor.openWhenReady(id, still.text.length)
  }
  return (
    <>
      <PinchTip hidden={guiding} />
      <LandTip hidden={guiding || !pinchTipDone()} />
      {snap.overZoomed && !guiding && <FitWidth editor={editor} />}
      <div className="direct-bar" role="toolbar" aria-label="書く道具">
        {snap.editingKind === 'abstractParagraph' && <AbstractCount editor={editor} snap={snap} />}
        {/* 書いている段落の直すところ（mockups/v88）。紙面の赤い線の理由と直し方を、書いているその場で見せる */}
        {issue && (
          <p className="db-issue" role="status">
            <i className="x" aria-hidden="true">×</i>
            <span>
              <b>直すところ：</b>
              {issue.title}
              {issue.more > 0 && `（ほかに${issue.more}か所）`}
            </span>
          </p>
        )}
        {hint && (
          <p className="db-hint">
            <b>ここに書くこと：</b>
            {hint}
          </p>
        )}
        {/* 大見出しの入る場所（その章のいちばん後ろ）を書いておく（打って作る「Ⅱ．〇〇」はその場で分かれ、入る場所が違うため。依頼者の選択 2026-10-24 mockups/v53 ⑤ 案B） */}
        {addOpen && <p className="db-hint db-add-note">大見出しは、この章のいちばん後ろに新しい章を足します（中見出し・小見出しは書いている所の後ろ）</p>}
        {addOpen && (
          <div className="db-row db-add" role="group" aria-label="書いている所の後ろに見出しを入れる">
            {/* 大きい順（大見出し → 中見出し → 小見出し）。下のタブの「追加」と同じ並び */}
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.addChapter())}>
              {Icon.heading1}
              <span>大見出し</span>
            </button>
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.addSubheading())}>
              {Icon.heading2}
              <span>中見出し</span>
            </button>
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.addSubheading(3))}>
              {Icon.heading3}
              <span>小見出し</span>
            </button>
          </div>
        )}
        <div className="db-row">
          {/* 「やり直す」は画面の上の帯だけにした（見出し・改ページを「＋追加」に入れず、じかに押せるようにするため：依頼者の選択 2026-11-03、mockups/v96 案2） */}
          <button onMouseDown={keepFocus} {...offWhen(!snap.typingUndo && !snap.canUndo)} onClick={() => (snap.typingUndo || snap.canUndo) && undoRedo(() => editor.undoTyping(), () => editor.undo())}>
            {Icon.undo}
            <span>戻す</span>
          </button>
          {/* 「図を入れる」「表を入れる」は、道具を1列に並べるため「図」「表」に短くした（依頼者の選択 2026-10-22 案X） */}
          {paragraph && (
            <button onMouseDown={keepFocus} onClick={() => void editor.addFigure()} aria-label="図を入れる">
              {Icon.figure}
              <span>図</span>
            </button>
          )}
          {paragraph && (
            <button className={tableSheet ? 'on' : undefined} onMouseDown={keepFocus} onClick={() => setTableSheet(true)} aria-label="表を入れる">
              {Icon.table}
              <span>表</span>
            </button>
          )}
          {/* 書いている段落・見出しの後ろに見出しを入れる：押すと、上に 大見出し・中見出し・小見出し（mockups/v96 案2）。改ページは、じかに押す */}
          {addable && (
            <button className={addOpen ? 'on' : undefined} onMouseDown={keepFocus} onClick={() => setAddOpen(!addOpen)} aria-expanded={addOpen} aria-label="見出し（大見出し・中見出し・小見出し）">
              {Icon.headings}
              <span>見出し</span>
            </button>
          )}
          {addable && (
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.addPageBreak())} aria-label="改ページ">
              {Icon.pageBreak}
              <span>改ページ</span>
            </button>
          )}
          {/* 大見出し：次のページから始める ⇄ 前のページに詰める（コースで大見出しを詰めるときだけ。2番目からの大見出し。依頼者 2026-12-10 mockups/v140） */}
          {snap.editingKind === 'chapter' && id && editor.canJoinChapter(id) && (
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.setChapterJoined(id, !chapterJoined))}>
              {chapterJoined ? Icon.pageBreak : Icon.moveUp}
              <span>{chapterJoined ? '次のページへ' : '前に詰める'}</span>
            </button>
          )}
          {/* 中見出し ⇄ 小見出し（消して入れ直さずに段を変える。届いた声 1217-001。mockups/v145 案A） */}
          {snap.editingKind === 'subheading' && id && (
            <button onMouseDown={keepFocus} onClick={addThen(() => editor.setSubheadingLevel(id, !minorHeading))}>
              {minorHeading ? Icon.heading2 : Icon.heading3}
              <span>{minorHeading ? '中見出しに' : '小見出しに'}</span>
            </button>
          )}
          {removable && id && (
            <button
              className="danger"
              onMouseDown={keepFocus}
              onClick={async () => {
                if (snap.editingKind === 'chapter' && editor.chapterWritten(id!) && !(await ask.confirm('大見出しを削除すると、その中の中見出し・段落・図表もすべて消えます。削除しますか？\n（画面の上の「戻す」で戻せます）', { ok: '削除する', danger: true }))) return
                editor.removeBlock(id)
              }}
            >
              {Icon.remove}
              <span>削除</span>
            </button>
          )}
          {/* 表のマス：次のマスへ（スマホには Tab がないため。mockups/v74 ⑤） */}
          {snap.editingKind === 'tableCell' && editor.hasNextCell() && (
            <button className="db-next" onMouseDown={keepFocus} onClick={() => editor.nextCell()}>
              {Icon.nextCell}
              <span>次のマス</span>
            </button>
          )}
          <button className="db-done" onMouseDown={keepFocus} onClick={() => editor.finishEditing()}>
            完了
          </button>
        </div>
        {/* 表のセル・タイトルを書いているとき：表の道具（画面の幅に入る1段。名前は「画像を／外す」のほかは1行） */}
        {tableId && (
          <div className="db-row db-table" aria-label="表の道具">
            {/* 画像は、書いているマス1つに入れるので、表全体を変える道具（行・列・表の形・削除）より前に置く（依頼者の判断） */}
            {snap.editingKind === 'tableCell' && (
              <button onMouseDown={keepFocus} onClick={() => (cellImage ? editor.removeCellImage(tableId) : void editor.setCellImage(tableId))}>
                {Icon.image}
                <span>
                  {cellImage ? (
                    <>
                      <span className="ph">画像を</span>
                      <wbr />
                      <span className="ph">外す</span>
                    </>
                  ) : (
                    '画像'
                  )}
                </span>
              </button>
            )}
            <button onMouseDown={keepFocus} onClick={() => editor.addTableRow(tableId)}>
              {Icon.rowAdd}
              <span>行を足す</span>
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.addTableColumn(tableId)}>
              {Icon.colAdd}
              <span>列を足す</span>
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.removeTableRow(tableId)}>
              {Icon.rowRemove}
              <span>行を消す</span>
            </button>
            <button onMouseDown={keepFocus} onClick={() => editor.removeTableColumn(tableId)}>
              {Icon.colRemove}
              <span>列を消す</span>
            </button>
            {/* 表の形（列の幅・項目の列・行の高さ）：押すと下から欄が出て、絵を見て選ぶ（mockups/v45 案A） */}
            {table && (
              <button className={`shape-btn${shapeSheet ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={shapeSheet} onMouseDown={keepFocus} onClick={() => setShapeSheet(true)}>
                <ShapeFace />
              </button>
            )}
            <button
              className="danger"
              onMouseDown={keepFocus}
              onClick={() => void removeTableAsked(editor, ask, tableId)}
            >
              {Icon.remove}
              <span>表を削除</span>
            </button>
          </div>
        )}
        {/* 列の幅が「自分で決める」の表：前は3段目に「丸を左右に動かす」「同じ幅に戻す」を出していたが、小さいスマホ（360×740）で紙面が 200px ほどしか
            見えなくなったため、やめた（mockups/v48 C）。使い方の一言は、丸を一度動かすまで表の上に出し（editor/columnHandles.ts）、「同じ幅に戻す」は「表の形」の欄の中 */}
      </div>
      {shapeSheet && table && tableId && <TableShapeSheet editor={editor} table={table} tableId={tableId} onClose={() => setShapeSheet(false)} />}
      {tableSheet && paragraph && (
        <TableSizeSheet
          onInsert={(size) => {
            editor.addTable('blank', size)
            setTableSheet(false)
          }}
          onMaterial={() => {
            editor.addTable('material')
            setTableSheet(false)
          }}
          onClose={() => setTableSheet(false)}
        />
      )}
    </>
  )
}

/** 「追加」の欄：本文のページなら段落・見出し・図・表を足す */
function AddTools({ editor, snap, onDone, direct }: { editor: ReportEditor; snap: EditorSnapshot; onDone: () => void; direct?: boolean }) {
  // 開いた直後で、まだ紙面が出ていない：どのページかが分からないので「本文のページで足せます」とは言わない（本文のページを開いていた学生が迷っていた）
  if (!snap.layout) return <p className="sheet-hint">紙面を準備しています。準備ができたら、ここから段落や見出しを足せます。</p>
  const kind = snap.layout.kinds[snap.page] ?? 'unknown'
  if (kind !== 'body') {
    return (
      <p className="sheet-hint">
        {kind === 'cover' || kind === 'abstract' || kind === 'photos' ? `${PAGE_CONTEXT[kind].name}：${forTouch(PAGE_CONTEXT[kind].hint.replace(/\n/g, ''))}。` : ''}
        段落や図は、本文のページで足せます。
      </p>
    )
  }
  const tool = (label: string, icon: ReactNode, run: () => void) => (
    <button
      className="tb"
      onClick={(e) => {
        // すばやく2回押した2回目は、閉じたこの欄の下の紙面に当てない（書き始めた見出しが閉じ、下の別の見出しが開いて、打った字がそこに入った：
        // 学生の試し 4回目 2026-10-30）
        swallowSecondClick(e, 1000)
        // 紙面で直接書く：足した見出しは、紙面の上ですぐ書き始める。先にこの欄を閉じ終えてから足す
        // （閉じるときにフォーカスが下の「追加」に戻り、書き始めた見出しが閉じてしまうため）
        if (direct) flushSync(onDone)
        else onDone()
        run()
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
  return (
    <>
      <p className="sheet-hint">{pageName(snap)}の、最後に触ったところの後ろに入ります（大見出しは、その章のいちばん後ろに新しい章を足します）。段落は、{direct ? '' : '書く欄で'}改行すると分かれます。</p>
      <div className="add-grid">
        {/* 大きい順（大見出し → 中見出し）に並べる（依頼者の判断 2026-10-21） */}
        {tool('大見出し', Icon.heading1, () => editor.addChapter())}
        {tool('中見出し', Icon.heading2, () => editor.addSubheading())}
        {tool('小見出し', Icon.heading3, () => editor.addSubheading(3))}
        {tool('改ページ', Icon.pageBreak, () => editor.addPageBreak())}
      </div>
      {/* 図・表は、入れたい所を押してから入れる（書く欄を閉じたあとも入れられる形は、仕組みが複雑で分かりにくくなるのでやめた：依頼者の判断 2026-10-30）。
          ブラウザを拡大したパソコンには画面のキーボードがないので「キーボードの上」とは言わない（学生の試し 6回目 2026-10-30） */}
      <p className="sheet-hint">
        図・表は、文中の入れたい位置を{touchPrimary() ? 'タップ' : 'クリック'}して、{direct ? (touchPrimary() ? 'キーボードの上' : '書いている間に出る道具') : '書く欄'}の{direct ? '「図」「表」' : '「図を入れる」「表を入れる」'}で入れます（素材表も{direct ? '「表」' : '「表を入れる」'}から）。
      </p>
      {/* 引用・参考文献は、使い方の「引用・参考文献」から入れる（mockups/v35 ①。入れた後は、そのページをタップして直す） */}
    </>
  )
}

/*
 * スマホで、直すところ（× エラー）に気づけるようにする（mockups/v88 案1。依頼者 2026-11-02：スマホで書く学生は、下の「チェック」の
 * 小さな赤い数と紙面の赤い線に気づきにくい。説明の日に休んだ・手引きを読み込んでいない学生ほど、エラーが多いのに気づかない）。
 * 画面に同時に出す知らせは1つだけ（赤い数・帯・数秒の知らせを重ねると、どれを見ればよいか迷う：依頼者 2026-11-02）：
 * 書いている間は、キーボードの上の道具に、その段落の直すところを1行（useWritingIssue）。書いていない間は、下のタブの上の帯（useErrorStrip）
 */

/** タブの上の帯を出すか（エラーがあるあいだ）。書いている間は出し入れしない（帯の分だけ紙面の枠が変わり、紙面が組み直されるため） */
function useErrorStrip(snap: EditorSnapshot, errors: number): boolean {
  const [strip, setStrip] = useState(false)
  const want = !snap.pageChecksPending && errors > 0
  if (!snap.editingId && want !== strip) setStrip(want)
  return strip
}

/** 打つ手を止めてから、書いている段落の直すところを出すまで（ms。打っている途中に出たり消えたりしないように） */
const WRITING_ISSUE_MS = 1200

/** 書いている段落の直すところ（× エラー）。カーソルのある所の指摘を先に。パソコンの右の欄で、書いている所の指摘が光るのと同じ役目 */
function useWritingIssue(snap: EditorSnapshot, fixes: ReportFinding[]): { title: string; more: number } | null {
  // 打つ手が止まった原稿（止まってから WRITING_ISSUE_MS たったときの原稿）。1字ごとには state を変えない（打つたびに組み直すと、
  // CPU の遅いスマホで1字ごとの手間が増えた：自動テスト phone の速さの確かめ 2026-11-02）
  const [quietReport, setQuietReport] = useState<EditorSnapshot['report'] | null>(null)
  useEffect(() => {
    const report = snap.report
    const timer = window.setTimeout(() => setQuietReport(report), WRITING_ISSUE_MS)
    return () => window.clearTimeout(timer)
  }, [snap.report])
  if (!snap.editingId || quietReport !== snap.report) return null
  const here = fixes.filter((f) => f.severity === 'error' && f.blockId === snap.editingId)
  if (!here.length) return null
  const caret = snap.caret
  const at = here.find((f) => caret !== null && f.start !== undefined && f.end !== undefined && caret >= f.start && caret <= f.end) ?? here[0]
  return { title: at.title, more: here.length - 1 }
}

/** 削除の知らせと、その下の道具・帯との間（画面の px） */
const UNDO_GAP = 8

/**
 * 削除の「戻す」の知らせの位置（UndoBar の place）。画面の下の道具（ページ送り・「ページ全体に戻す」・選んでいる物の道具）と、
 * 紙面の下の帯に重ねず、そのいちばん上のものの上に出す（前は知らせがページ送りに重なり、出ている間、ページを送れなかった）。
 * 横向きで帯が紙面の右にあるときは、帯には重ねず、帯の左に出す
 */
function placeUndo(area: HTMLElement): void {
  area.style.bottom = ''
  area.style.right = ''
  const band = document.querySelector<HTMLElement>('.page-band')
  // 横向きの作品写真のページの右の列（帯と作品写真の道具。mockups/v33 案A）にも重ねず、列の左に出す
  const column = document.querySelector<HTMLElement>('.page-side') ?? (band && matchMedia(BAND_SIDE_QUERY).matches ? band : null)
  const side = !!column
  if (column) area.style.right = `${Math.max(12, innerWidth - column.getBoundingClientRect().left + UNDO_GAP)}px`
  const a = area.getBoundingClientRect()
  // 書く欄（.edit-sheet.open）を開いている間に出す知らせ（表の行・列を消せないわけ）は、書く欄の上に出す（キーボードに隠れないように）。
  // 紙面で直接書くときの、キーボードの上の道具（.direct-bar）の上にも
  const below = [...document.querySelectorAll<HTMLElement>(`.pager, .unzoom, .sel-bar > *, .edit-sheet.open, .direct-bar${side ? '' : ', .page-band'}`)]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.height > 0 && r.left < a.right && r.right > a.left)
  if (!below.length) return
  // CSS で決めた位置（下のタブのすぐ上）から、いちばん上の道具・帯の上まで上げる
  const lift = a.bottom - (Math.min(...below.map((r) => r.top)) - UNDO_GAP)
  if (lift > 0) area.style.bottom = `${parseFloat(getComputedStyle(area).bottom) + lift}px`
}

interface Props {
  editor: ReportEditor
  snap: EditorSnapshot
  config: YearConfig
  saveState: SaveState
  /** ドライブに保存しているとき（ログイン必須） */
  drive?: DriveControls
  /** 管理ページでドライブ保存を止めている */
  driveStopped?: boolean
  onBackup: () => void
  onExport: () => void
  /** 「PDFを書き出す」を押して、紙面を確かめている途中 */
  exporting?: boolean
  /** 「？ 使い方」：画面いっぱいの使い方の欄を開く（メニューから。mockups/v27 案A） */
  onHelp: () => void
  sheetHostRef: React.RefObject<HTMLDivElement | null>
  /** 今年度だけ：メニューの「Word で書いた分を読み込む」の小さなリンク（mockups/v24 ① 案C）。渡したときだけ出す */
  onWordImport?: () => void
  /** 「ページを読み込み直す」（メニューの中） */
  onReload?: () => void
  /** 今年度だけ：Word から写したあとの「つぎにすること」（mockups/v24 ④）。チェックの欄のいちばん上に出す。onPick：紙面へ移る前に欄を閉じる */
  wordTodo?: (onPick: () => void) => ReactNode
  /** 増えたら、チェックの欄を開く（Word から写し終えたとき） */
  checkRequest?: number
  /** 紙面に直接書く（スマホのふつう。予備の ?direct=0 の端末では false：下から出る書く欄。app/phoneDirect.ts） */
  direct?: boolean
  /** はじめての案内・指差し確認が出ている（その間は「字を大きくするには」を出さない） */
  guiding?: boolean
  /** 「困ったこと・おかしいことを知らせる」（メニューの中。mockups/v85） */
  onFeedback?: () => void
  /** 送った声の「直しました」の知らせ（メニューのいちばん上。PC は右の欄の上） */
  feedbackDone?: ReactNode
  /** 点検の予定と記録（先生の点検表の自分の行。メニューの中、コースからのお知らせの下） */
  checkCard?: ReactNode
  /** 原稿の写し（先生が見るだけで開いた。?copy=1）：PDF のボタン・保存の印を出さず、写しであることを書く */
  copy?: boolean
}

/** スマホ版の、紙面のまわりの部品（紙面そのものは App の .stage） */
export function PhoneChrome({ editor, snap, config, saveState, drive, driveStopped, onBackup, onExport, exporting, onHelp, sheetHostRef, onWordImport, onReload, wordTodo, checkRequest, direct, guiding = false, onFeedback, feedbackDone, checkCard, copy = false }: Props) {
  const [sheet, setSheet] = useState<SheetKind>(null)
  const close = () => setSheet(null)
  // checkRequest が増えたら、チェックの欄を開く（描く途中で合わせる。React の「前の値と比べて state を変える」書き方）
  const [handledRequest, setHandledRequest] = useState(checkRequest)
  if (checkRequest !== handledRequest) {
    setHandledRequest(checkRequest)
    setSheet('check')
  }
  // 下の「チェック」の赤い数は、直すところのエラーの数だけ（まだのところは数えない。mockups/v35 ① 案A）
  const { errors, fixes } = checkSummary(snap, config)
  // 赤いエラーがなく、黄色の要確認だけがあるときは、黄色の小さな点（数は出さない。黄色の要確認だけのときは何も出ず、気づかなかった：
  // 学生の試し 3回目 2026-10-29。依頼者の選択 mockups/v76 ③ 案A）
  const warnOnly = errors === 0 && fixes.some((f) => f.severity === 'warning')
  const kind = snap.layout?.kinds[snap.page]
  // 横向きの作品写真のページでは、作品写真の道具は紙面の右の列に出す（mockups/v33 案A。PageBand.tsx）
  const bandSide = useBandSide()
  const showSelection = !snap.editingId && (snap.selection || kind === 'photos') && !photoToolsAtSide(snap, bandSide)
  // 削除したあとの「戻す」の知らせ（mockups/v32 ② 案A）。削除した直後の原稿のまま（ほかを変えていない・書き始めていない）ときだけ出る
  // （ほかを変えたあとの「戻す」は、削除ではなく、その変更を戻してしまうため）
  const undo = useUndoNotice(snap)
  const errorStrip = useErrorStrip(snap, errors)
  const writingIssue = useWritingIssue(snap, fixes)
  return (
    <>
      <header className="p-top">
        <span className="mark">卒</span>
        <div className="p-title">
          <div className="title">{config.reportName}</div>
          <div className="sub">{pageName(snap)}</div>
        </div>
        {copy ? null : drive ? <DriveChip drive={drive} compact /> : <SaveChip state={saveState} compact />}
        {/* ≡ の左に「戻す」「やり直す」（mockups/v39 案A）。段落などをタップしていなくても戻せる（パソコンの左の道具と同じ動き）。
            書く欄を開いている間は出さない（書く欄の中に同じものがあり、2か所に出さない） */}
        {!snap.editingId && (
          <span className="p-undo">
            <button aria-label="元に戻す" disabled={!snap.canUndo} onClick={() => editor.undo()}>
              {Icon.undo}
              <span>戻す</span>
            </button>
            <button aria-label="やり直す" disabled={!snap.canRedo} onClick={() => editor.redo()}>
              {Icon.redo}
              <span>やり直す</span>
            </button>
          </span>
        )}
        <button className="icon-btn" aria-label="メニュー（手順書・バックアップ・作り直す・使い方など）" onClick={() => setSheet('menu')}>
          {PhoneIcon.menu}
        </button>
      </header>

      {/* 拡大中もページ送りを出し、右に「全体」（ページ全体に戻す）を付ける。前は拡大中は「ページ全体に戻す」だけで、送れないことに気づきにくかった
          （依頼者 2026-11-03、mockups/v98 ② 案A）。書いている間は出さない（下に書く道具が出る） */}
      {snap.layout && !(snap.zoomed && snap.editingId) && (
        <div className="pager">
          <button aria-label="前のページ" disabled={snap.page <= 0} onClick={() => editor.prevPage()}>
            {Icon.prev}
          </button>
          <span className="lbl">
            {pageName(snap)}　<b>{snap.page + 1}</b> / {snap.pageCount}
          </span>
          <button aria-label="次のページ" disabled={snap.page >= snap.pageCount - 1} onClick={() => editor.nextPage()}>
            {Icon.next}
          </button>
          {snap.zoomed && (
            <>
              <span className="sep" aria-hidden="true" />
              <button className="unzoom" aria-label="ページ全体に戻す" onClick={() => editor.setZoom(false)}>
                {Icon.fit}全体
              </button>
            </>
          )}
        </div>
      )}

      {showSelection && (
        <div className="sel-bar">
          <SelectionTools editor={editor} snap={snap} phone />
        </div>
      )}
      {/* 知らせは、ページ送り・選んでいる物の道具・紙面の下の帯の上に出す（どれにも重ねない） */}
      <UndoBar editor={editor} notice={undo.notice} onClose={undo.close} place={placeUndo} />

      {/* 直すところ（× エラー）の帯（mockups/v88）。書いている間も場所を取ったまま隠す（紙面の大きさを変えない）。
          押すと開くのは下の「チェック」と同じ欄なので、「チェックで見る」と書いて、チェックが何かも伝える */}
      {errorStrip && (
        <button className="err-strip" style={snap.editingId ? { visibility: 'hidden' } : undefined} onClick={() => setSheet('check')}>
          <i className="x" aria-hidden="true">×</i>
          <b>直すところが {errors}か所</b>
          <span className="go">チェックで見る ›</span>
        </button>
      )}

      <nav className="p-nav">
        <button onClick={() => setSheet('pages')}>
          {PhoneIcon.pages}ページ一覧
        </button>
        <button className="add" onClick={() => setSheet('add')}>
          <span className="plus">{PhoneIcon.plus}</span>追加
        </button>
        {/* 赤い数は出さない（直すところは、タブの上の帯で知らせる。mockups/v88 案1）。黄色の要確認だけのときの点は、今までどおり
            （帯は × エラーだけ）。紙面を組み終えるまでは出さない（ページ数などのチェックが加わって、数が変わるため） */}
        <button className="nav-check" onClick={() => setSheet('check')}>
          {PhoneIcon.check}チェック
          {!snap.pageChecksPending && warnOnly && <i className="badge warn-dot" role="img" aria-label="要確認があります" />}
        </button>
        <button className="nav-pdf" onClick={onExport} disabled={exporting || copy}>
          {exporting ? <Spinner /> : Icon.pdf}
          {exporting ? '確認中…' : 'PDF'}
        </button>
        {/* 使い方に直行（前はメニューの中だけ：依頼者の選択 2026-10-22 案A）。メニューの中の「使い方」も残す */}
        <button className="nav-help" onClick={onHelp}>
          {Icon.help}使い方
        </button>
      </nav>

      <EditSheet editor={editor} snap={snap} hostRef={sheetHostRef} />
      {snap.editingId && snap.onPaper && <DirectBar editor={editor} snap={snap} guiding={guiding} issue={writingIssue} />}

      {sheet === 'pages' && (
        <Sheet title="ページ一覧" extra={<span className="pcount"><b>{snap.page + 1}</b> / {snap.pageCount}</span>} onClose={close}>
          <PageThumbs editor={editor} snap={snap} config={config} onPick={close} />
        </Sheet>
      )}
      {sheet === 'add' && (
        <Sheet title="追加" onClose={close}>
          <AddTools editor={editor} snap={snap} onDone={close} direct={direct} />
        </Sheet>
      )}
      {sheet === 'check' && (
        <Sheet title="セルフチェック" extra={<Tally snap={snap} config={config} />} onClose={close}>
          {wordTodo?.(close)}
          <CheckBody editor={editor} snap={snap} config={config} onPick={close} />
          {copy ? (
            <CopyNote />
          ) : (
            <>
              <button
                className="export"
                onClick={() => {
                  close()
                  onExport()
                }}
              >
                {Icon.pdf}PDFを書き出す
              </button>
              {/* PDF のボタンの下のひとこと（右の欄と同じ。mockups/v35 ① 案A） */}
              <ExportNote snap={snap} config={config} />
            </>
          )}
        </Sheet>
      )}
      {sheet === 'menu' && (
        <Sheet title={config.reportName} extra={<span className="brand-sub">{config.fiscalYear}年度</span>} onClose={close}>
          <div className="meta">
            {copy ? null : drive ? <DriveChip drive={drive} /> : <SaveChip state={saveState} />}
            <DeadlineChip deadline={config.deadline} />
          </div>
          {drive && <DriveMenu drive={drive} inline onDone={close} />}
          {driveStopped && <DriveStoppedNote />}
          {drive?.staff && <p className="staff-note">教職員のアカウントで試しています（学籍番号は自動で入りません）</p>}
          {feedbackDone}
          <CourseNotice config={config} courseId={snap.report.basicInfo.courseId} />
          {checkCard}
          <div className="links">
            {config.handbookUrl && (
              <a className="link-btn" href={config.handbookUrl} target="_blank" rel="noreferrer">
                {Icon.handbook}手順書
              </a>
            )}
            <button
              className="link-btn backup-btn"
              onClick={() => {
                close()
                onBackup()
              }}
            >
              {Icon.backup}
              <BackupLabel />
            </button>
            <HelpButton
              onClick={() => {
                close()
                onHelp()
              }}
            />
          </div>
          {/* 使い方を AI に聞く（年度の設定に場所があるときだけ。mockups/v86：スマホはメニューの中） */}
          {config.aiHelpUrl && (
            <div className="links">
              <a className="link-btn ai-btn" href={config.aiHelpUrl} target="_blank" rel="noreferrer">
                {Icon.ai}使い方を AI に聞く{Icon.open}
              </a>
            </div>
          )}
          <WritingZoomToggle />
          {onWordImport && (
            <WordImportLink
              onClick={() => {
                close()
                onWordImport()
              }}
            />
          )}
          {onFeedback && (
            <FeedbackLink
              inMenu
              onClick={() => {
                close()
                onFeedback()
              }}
            />
          )}
          {/* 新しい版にする（紙面を下に引っぱると、ページをめくるため。依頼者の選択 2026-10-23） */}
          {onReload && (
            <button
              className="word-link reload-link"
              onClick={() => {
                close()
                onReload()
              }}
            >
              {Icon.reload}
              ページを読み込み直す
            </button>
          )}
          <SourceNotice />
        </Sheet>
      )}
    </>
  )
}

/**
 * メニューの「書くときに拡大する」（依頼者の選択 2026-10-22「両方」）。
 * 外すと、段落を押してもページ全体のまま書く。書いている間に指でページ全体まで縮めたときも、ここが外れる
 */
function WritingZoomToggle() {
  const [on, setOn] = useState(writingZoomOn)
  return (
    <label className="zoom-toggle">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setWritingZoomOn(e.target.checked)
          setOn(e.target.checked)
        }}
      />
      <span>
        書くときに拡大する
        <small>外すと、ページ全体のまま書きます</small>
      </span>
    </label>
  )
}
