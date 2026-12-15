import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../app/icons'
import { DEFAULT_WORD_CHECKS } from '../checker/textRules'
import type { Course, WordCheck, YearConfig } from '../config'
import { LIMITS, tooLong, validateConfig, type ConfigProblem } from '../config/validate'
import { HelpView } from '../help/HelpView'
import { TEACHER_TOPICS } from '../help/helpTopics'
import { ADMIN_GUIDE_URL, HOME_ENTRY_ADMIN_URL, TEACHER_GUIDE_URL, TEACHER_HELP_IMAGES } from '../help/links'
import { halfDigits } from '../layout/document'
import { isDefaultTemplate, standardTemplate } from '../model/template'
import { AdminIcon } from './adminIcons'
import { AdminNewVersion } from './AdminNewVersion'
import { courseChanged, courseName, fieldChanged, listChanges, mergeEdits, sameConfig, shortChanges, describeChanges, type Change, type ChangeSection } from './changes'
import { useConfirm } from './confirm'
import { Modal } from './Modal'
import { CheckSection } from './CheckSection'
import { rememberCheckCourse } from './checkView'
import { CourseSection } from './CourseSection'
import { DetailsSection } from './DetailsSection'
import { HistorySection } from './HistorySection'
import { MembersSection } from './Members'
import { newYearSteps, type NewYearStep } from './newYearSteps'
import { Preview } from './Preview'
import { ProfileDialog } from './ProfileDialog'
import { checkSheetUrls, isMockServer, roleOf, server, startParams, type AdminState, type HistoryRow, type Member, type PermissionSet, type Profile, type SheetSettingSet, type TemplateSet, type YearRow } from './server'
import { TemplateEditor } from './TemplateEditor'
import { STANDARD_COURSE, TemplateOverlay } from './TemplateOverlay'
import { TrialSection } from './TrialSection'
import { FeedbackSection } from './FeedbackSection'
import { TEMPLATE_RECEIVED } from './templateText'
import { ProblemsContext } from './problemsContext'
import { ProblemLine } from './ui'
import { useFormWidth } from './useFormWidth'
import { useLeaveGuard } from './useLeaveGuard'
import { usePhone } from './usePhone'
import { usePhoneList } from './usePhoneList'
import { useOpenCourse } from './useOpenCourse'
import { useDone, useSlow } from './useWait'
import { DoneNote, PageLoading, SlowNote, Waiting } from './Wait'
import { WordsSection } from './WordsSection'
import { isUnappliedWords, UNAPPLIED_WORDS_TEXT, wordSummary } from './wordsText'
import { YearSection } from './YearSection'
import { changeLine, deleteConfirmText, deletedMessage, deliveryNote, newYearNotice, publishButtonLabel, publishConfirmText, revertConfirmText, saveButtonLabel, saveConfirmText, savedMessage, templateFootNote, type NoticeItem } from './yearText'

/**
 * 管理ページ（mockups/v43 案B 左の見出し）。左に区切りの一覧（年度の設定・コース・書き方のチェック・先生の登録・変更履歴・詳細設定）、
 * 右には選んだ区切りだけを出す。表紙と抄録の見本は、要る区切り（年度の設定・コース・詳細設定）だけ、いちばん右に出す。
 * 直して保存していない間は、画面の下に帯（変更の数と保存のボタン）を出し、直した欄に「変更あり」を付ける。
 * まだ公開していない（準備中の）年度は、「年度の設定」に新年度の手順（題目 → 締切 → コース → 確かめる → 公開）を出す。
 * 「先生」として登録された人には、コースと書き方のチェックだけの画面（TeacherView）を出す。先生は担当のコースだけ（はじめに「氏名と担当コース」を登録する：ProfileDialog.tsx）。
 * いちばん上の「点検表」は、点検表の中身を見て「済み」や許可を入れる画面（CheckSection.tsx。?view=check のリンクで直接入れる）。
 * コースごとの「下書きのひな形」は、コースの「ひな形を作る画面を開く」で、学生と同じ紙面で作る（mockups/v44 案A。TemplateOverlay.tsx）。前の窓（mockups/v8 案1）は「前の作り方で直す」から
 */

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** 画面の上の知らせ。items があれば箇条書きにする（text は太字の1行目、detail はその下の文） */
type Notice = { kind: 'ok' | 'ng'; text: string; detail?: string; items?: NoticeItem[] }

/**
 * サーバーを待っている操作。押したボタンに、回る印と「保存しています…」などをすぐ出し、終わるまで押せなくする
 * （ほかのサーバーの操作と、保存・公開などの間は入力欄も）。長く待つと「数秒〜十数秒かかることがあります」を足し、
 * 終わったら「保存しました」などを数秒出す（useWait.ts）。年度の切り替えと「この内容を読み込む」は、読み込んである内容を出すだけなので待たない
 */
type Busy = 'save' | 'publish' | 'create' | 'delete'
const WAIT_TEXT: Record<Busy, string> = { save: '保存しています…', publish: '公開しています…', create: '作成しています…', delete: '削除しています…' }
const DONE_TEXT: Record<Busy, string> = { save: '保存しました', publish: '公開しました', create: '作成しました', delete: '削除しました' }

/** 左の見出しの区切り */
type Section = 'check' | 'year' | 'course' | 'words' | 'trial' | 'feedback' | 'members' | 'history' | 'details'
const SECTIONS: Section[] = ['year', 'course', 'words', 'trial', 'members', 'history', 'details', 'check']
const TEACHER_SECTIONS: Section[] = ['course', 'words', 'trial', 'check']
/** 表紙と抄録の見本を右に出す区切り（ほかは、区切りを画面の幅いっぱいに出す） */
const WITH_PREVIEW: Section[] = ['year', 'course', 'details']

/** 選んでいる区切り（このタブのあいだだけ覚える。読み込み直しても、同じ区切りから） */
const SECTION_KEY = 'sotsugyo-admin-section'
function loadSection(allowed: Section[]): Section {
  try {
    const s = sessionStorage.getItem(SECTION_KEY) as Section | null
    if (s && allowed.includes(s)) return s
  } catch {
    // 覚えておけなくても、はじめの区切りから
  }
  return allowed[0]
}
function saveSection(s: Section): void {
  try {
    sessionStorage.setItem(SECTION_KEY, s)
  } catch {
    // 覚えておけなくても、いまの区切りのまま
  }
}

/** 区切りごとの変更の数（左の見出しに出す） */
function countBySection(changes: Change[]): Partial<Record<ChangeSection, number>> {
  const out: Partial<Record<ChangeSection, number>> = {}
  for (const c of changes) out[c.section] = (out[c.section] ?? 0) + 1
  return out
}

/** 最後に開いた年度（このブラウザに、年度の数字だけを覚える。次に開いたとき、その年度から） */
const LAST_YEAR_KEY = 'sotsugyo-admin-year'
function lastYear(): number | null {
  try {
    const year = Number(localStorage.getItem(LAST_YEAR_KEY))
    return Number.isInteger(year) && year > 0 ? year : null
  } catch {
    return null
  }
}
function rememberYear(year: number): void {
  try {
    localStorage.setItem(LAST_YEAR_KEY, String(year))
  } catch {
    // 覚えられなくても、次は公開中の年度から開くだけ
  }
}

/** 今日の日付（YYYY-MM-DD。この端末の日付） */
function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 最後に保存した日（左の見出しの「変更履歴」の下に出す） */
function lastSaved(at: string | undefined): string {
  const t = at ? new Date(at) : null
  return t && !Number.isNaN(t.getTime()) ? `最後：${t.getMonth() + 1}月${t.getDate()}日` : 'まだありません'
}

/**
 * 画面の上の知らせ（緑・赤の枠）。箇条書きの知らせ（新年度を作ったあとの、前の年度のままの項目）は、
 * 1行に1つ、直す場所を小さな字で添える（mockups/v35-admin ③ 案A）
 */
function MessageBox({ message }: { message: Notice }) {
  if (!message.items?.length) return <div className={`message ${message.kind}`}>{message.text}</div>
  return (
    <div className={`message ${message.kind} list`}>
      <div className="h">{message.text}</div>
      {message.detail && <p>{message.detail}</p>}
      <ul>
        {message.items.map((item, i) => (
          <li key={i}>
            {item.text}
            {item.where && <small>場所：{item.where}</small>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 詳細設定の欄の誤りの名前（validate.ts の field） */
const DETAILS_FIELDS = ['standardTemplate', 'reportName', 'university', 'faculty', 'department', 'cover.heading', 'cover.titleLabel', 'abstract.heading', 'abstract.chars', 'abstract.lines', 'body.minPages', 'workPhotos.maxPages', 'studentIdPattern', 'margins']
// 「コース」は「コースごとの設定」に（何をする所か分かるように：依頼者の要望 2026-11-02）
const SECTION_TITLES = { year: '年度の設定', course: 'コースごとの設定', words: '書き方のチェック', details: '詳細設定' } as const

/** その誤り（field）を直す区切り（分からなければ null） */
function sectionOfField(field: string): keyof typeof SECTION_TITLES | null {
  if (['fiscalYear', 'commonTitle', 'deadline', 'handbookUrl', 'aiHelpUrl'].includes(field)) return 'year'
  if (field.startsWith('courses')) return 'course'
  if (field.startsWith('wordChecks')) return 'words'
  return DETAILS_FIELDS.includes(field) ? 'details' : null
}

/** 入力の誤り・確かめてほしいこと（区切りのいちばん上） */
function Problems({ problems }: { problems: ReturnType<typeof validateConfig> }) {
  if (!problems.length) return null
  return (
    <div className="problems" tabIndex={-1}>
      {problems.map((p, i) => (
        <ProblemLine key={i} problem={p} />
      ))}
    </div>
  )
}

/** 「変更を見る」から、その欄に入る（区切り・コースを開いたあと、描かれるのを待つ） */
function focusField(id: string | undefined) {
  if (!id) return
  let tries = 0
  const tick = () => {
    const el = document.getElementById(id)
    if (el) {
      el.scrollIntoView({ block: 'center' })
      el.focus({ preventScroll: true })
    } else if (++tries < 20) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** 「確かめた」にした確認（この端末に、年度ごとに覚える。確認の文が変わったら、覚えていないことになる：mockups/v49 H） */
const ACK_KEY = 'sotsugyo-admin-acked'
const ackKey = (p: ConfigProblem) => `${p.field}\u0001${p.message}`
function loadAcked(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(ACK_KEY) ?? '{}') as Record<string, string[]>
  } catch {
    return {}
  }
}

/** ソースコードの場所（AGPL-3.0。管理者・先生・登録されていない人のどの画面にも出す） */
function SourceLink() {
  if (!import.meta.env.VITE_SOURCE_URL) return null
  return (
    <p className="source">
      <a href={import.meta.env.VITE_SOURCE_URL} target="_blank" rel="noreferrer">
        このツールのソースコード（AGPL-3.0）
      </a>
    </p>
  )
}

/**
 * 「？ 使い方」のボタン（見出しの横。管理者と先生の画面に出す。mockups/v27 案A）。押すと、右の端に先生用の使い方の欄が出る。
 * 印刷用の手引き（先生用・管理者用の PDF）は、使い方の一覧のいちばん下から開く
 */
function HelpButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button className={`help-open${open ? ' on' : ''}`} aria-pressed={open} onClick={onClick}>
      {Icon.help}使い方
    </button>
  )
}

/**
 * 先生用の使い方の欄（右の端に重ねる）。画面の写真と印刷用の手引きは、学生用ツールといっしょに GitHub Pages で公開している
 * （管理ページは Apps Script に置くので、学生用ツールの URL から読む。src/help/links.ts。開発中だけは、開発サーバーの public/help/ から読む）
 */
function AdminHelp({ onClose, admin = false, links }: { onClose: () => void; admin?: boolean; links?: AdminState['links'] }) {
  return (
    <HelpView
      topics={TEACHER_TOPICS}
      who={admin ? 'admin' : 'teacher'}
      imageBase={import.meta.env.DEV || import.meta.env.MODE === 'e2e' ? '/help/' : TEACHER_HELP_IMAGES}
      guides={[
        { label: '先生用', href: TEACHER_GUIDE_URL },
        { label: '管理者用', href: ADMIN_GUIDE_URL },
      ]}
      variant="dock"
      onClose={onClose}
      aiUrl={links?.ai}
      materialsUrl={links?.materials}
    />
  )
}

/** 新年度の欄の年度が使えるか（西暦4桁・2000〜2100。サーバーの createYear と同じ。全角の数字も受け付ける） */
function newYearOk(text: string): boolean {
  const n = halfDigits(text)
  return /^\d{4}$/.test(n) && Number(n) >= 2000 && Number(n) <= 2100
}

/**
 * 「変更を見る」：まだ保存していない変更の一覧（保存の確認と同じ言葉）。
 * 短い項目は「変更前 → 変更後」も出す。押すと、その区切り（コース）を開いて、その欄に入る（mockups/v49 I）
 */
function ChangesDialog({ changes, onClose, onGo }: { changes: Change[]; onClose: () => void; onGo: (change: Change) => void }) {
  return (
    <Modal title="まだ保存していない変更" onClose={onClose} className="changes-modal">
      <ul className="change-list">
        {changes.map((c) => (
          <li key={c.label}>
            <button type="button" className="change-go" onClick={() => onGo(c)}>
              <span className="change-text">
                <b>{c.label}</b>
                {c.before !== undefined && (
                  <span className="change-values">
                    <span className="was">{c.before}</span>
                    <span className="arrow" aria-label="から">
                      →
                    </span>
                    <span className="now">{c.after}</span>
                  </span>
                )}
              </span>
              <span className="go">この欄へ ›</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="row-buttons">
        <span className="spacer" />
        <button className="btn" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  )
}

/**
 * 見出し（1段。mockups/v43 案B）：年度を選ぶ欄と状態の印、右に保存の状態と保存・公開のボタン。
 * 変更がないときは「変更はありません」と、静かな（押せない）保存のボタン。長く待つと「数秒〜十数秒かかることがあります」
 */
function HeaderBar({
  state,
  row,
  teacher,
  quiet = false,
  help,
  onHelp,
  onSelectYear,
  busy,
  slow,
  doneText,
  changes,
  onSave,
  onPublish,
}: {
  state: AdminState
  row: YearRow
  teacher: boolean
  /** 点検表の区切り：変更がなければ、保存の状態とボタンを出さない */
  quiet?: boolean
  help: boolean
  onHelp: () => void
  onSelectYear: (year: number) => void
  busy: Busy | null
  slow: boolean
  doneText: string | null
  changes: string[]
  onSave: () => void
  onPublish?: () => void
}) {
  const dirty = changes.length > 0
  const isPublished = row.status === '公開中'
  return (
    <header className="admin-header">
      <b className="title">卒業制作報告書 管理ページ</b>
      <HelpButton open={help} onClick={onHelp} />
      <select className="sel" aria-label="年度" value={row.year} disabled={!!busy} onChange={(e) => onSelectYear(Number(e.target.value))}>
        {state.years.map((y) => (
          <option key={y.year} value={y.year}>
            {y.year}年度（{y.status}）
          </option>
        ))}
      </select>
      <span className={`badge ${isPublished ? 'pub' : row.status === '準備中' ? 'draft' : 'old'}`}>{row.status}</span>
      <span className="spacer" />
      {/* 保存の状態とボタン（パソコンは見出しの中。スマホは画面の下：admin.css の save-group）。点検表の区切りでは、変更がなければ出さない（点検表は押すとすぐ書かれる：2026-11-09 の点検） */}
      {!(quiet && !dirty && !slow && !doneText) && (
      <span className="save-group">
        {slow ? <SlowNote show /> : doneText && !dirty ? <DoneNote text={doneText} /> : <span className={`save-state${dirty ? ' dirty' : ''}`}>{dirty ? `保存していない変更 ${changes.length}か所` : '変更はありません'}</span>}
        <button
          className={`btn ${dirty ? (isPublished || teacher || !onPublish ? 'primary' : '') : 'quiet'}${busy === 'save' ? ' busy' : ''}`}
          disabled={!!busy || !dirty}
          aria-busy={busy === 'save'}
          onClick={onSave}
        >
          {busy === 'save' ? <Waiting text={WAIT_TEXT.save} /> : saveButtonLabel(row.status)}
        </button>
      </span>
      )}
      {!isPublished && onPublish && (
        // 終了した年度は、目立たない白いボタン「この年度に戻す…」（前は、いちばん目立つ青いボタンだった：mockups/v71 ① 案A）
        <button id="publish-btn" className={`btn${row.status === '終了' ? '' : ' primary'}${busy === 'publish' ? ' busy' : ''}`} disabled={!!busy} aria-busy={busy === 'publish'} onClick={onPublish}>
          {busy === 'publish' ? <Waiting text={row.status === '終了' ? '戻しています…' : WAIT_TEXT.publish} /> : publishButtonLabel(row.status)}
        </button>
      )}
    </header>
  )
}

interface NavItem {
  key: Section
  icon: ReactNode
  title: string
  sub: ReactNode
  /** 保存していない変更の数 */
  count?: number
  /** この前に区切りの線を引く */
  sep?: boolean
}

/** 「点検表」（管理者・先生とも。いちばん上：依頼者の判断 2026-11-09） */
const CHECK_NAV: NavItem = { key: 'check', icon: AdminIcon.sheet, title: '点検表', sub: '点検の予定と記録' }
/** 「学生の画面を試す」（管理者・先生とも。依頼者の選択 2026-10-22 案1） */
const TRIAL_NAV: NavItem = { key: 'trial', icon: AdminIcon.trial, title: '学生の画面を試す', sub: '見本の原稿で' }
/** 「届いた声」（管理者・先生とも。学生の「困ったこと・おかしいことを知らせる」。mockups/v85） */
const FEEDBACK_NAV: NavItem = { key: 'feedback', icon: AdminIcon.feedback, title: '届いた声', sub: '学生の困りごと' }

/** お試しで学生のツールに渡す、公開中の年度の設定（学生が見ているもの。公開中の年度がなければ、開いている年度の保存した設定） */
const publishedConfig = (state: AdminState, row: YearRow): YearConfig => state.years.find((y) => y.status === '公開中')?.config ?? row.config

/** 左の見出しの絵の丸の色（区切りの中の絵と同じ色づかい：admin.css の .set-ic。mockups/v114 案C を広げた：依頼者の選択 2026-11-05） */
const NAV_TONE: Partial<Record<Section, string>> = { check: 't-sheet', year: 't-notice', course: 't-template', words: 't-table', trial: 't-subtitle', feedback: 't-stamp' }

/** 左の見出し（ボタンの一覧。選んでいる区切りに aria-current）。下に、ログイン中の人 */
function SideNav({
  items,
  active,
  onSelect,
  user,
  teacher,
  profile,
  onProfile,
}: {
  items: NavItem[]
  active: Section
  onSelect: (s: Section) => void
  user: string
  teacher: boolean
  /** 登録した氏名と担当コース（なければ null） */
  profile?: { name: string; course: string } | null
  /** 「氏名と担当コース」を開く */
  onProfile?: () => void
}) {
  return (
    <nav className="side-nav" aria-label="管理ページの区切り">
      <ul>
        {items.map((it) => (
          <li key={it.key} className={it.sep ? 'sep' : ''}>
            <button className={active === it.key ? 'on' : ''} aria-current={active === it.key ? 'page' : undefined} onClick={() => onSelect(it.key)}>
              <span className={`set-ic ${NAV_TONE[it.key] ?? 't-people'}`}>{it.icon}</span>
              <span className="nt">
                <b>
                  {it.title}
                  {!!it.count && (
                    <em className="cnt" title="保存していない変更の数">
                      <span className="sr-only">保存していない変更</span>
                      {it.count}
                    </em>
                  )}
                </b>
                <small>{it.sub}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {/* 先生ができることを一言（指導教員・コース名などは管理者が変える：mockups/v49 K） */}
      {teacher && (
        <p className="can-do">
          <b>先生ができること</b>
          <span>点検表・</span>
          <span>ひな形・お知らせ・</span>
          <span>書き方のチェック</span>
        </p>
      )}
      <div className="me">
        <span>ログイン中</span>
        {profile?.name && <b className="pname">{profile.name}</b>}
        {/* 長いアドレスは「@」の前で折り返す（途中の字で切らない） */}
        <span className="user">
          {user.includes('@') ? (
            <>
              {user.slice(0, user.indexOf('@'))}
              <wbr />
              {user.slice(user.indexOf('@'))}
            </>
          ) : (
            user
          )}
        </span>
        {teacher && <span>（先生）</span>}
        {profile?.course && <span>担当：{profile.course} コース</span>}
        {onProfile && (
          <button type="button" className="profile-link" onClick={onProfile}>
            氏名と担当コース
          </button>
        )}
        {/* ホーム画面に置く入口のページ（管理ページ用。点検表用は、点検表の「この画面のリンク」から：mockups/v133 案A） */}
        <a className="home-link" href={HOME_ENTRY_ADMIN_URL} target="_blank" rel="noreferrer">
          スマホのホーム画面に置く
        </a>
        {isMockServer && <span className="badge old">試験用サーバー</span>}
        <SourceLink />
      </div>
    </nav>
  )
}

/** 保存していない変更があるあいだ、画面の下にずっと出る帯（変更の数・一覧の短い文・「変更を見る」・保存のボタン） */
function DirtyBar({ changes, row, teacher, busy, onSave, onShow }: { changes: string[]; row: YearRow; teacher: boolean; busy: Busy | null; onSave: () => void; onShow: () => void }) {
  const n = changes.length
  const reach = row.status !== '準備中'
  const head = reach ? `まだ学生に届いていない変更が${n}か所あります` : `保存していない変更が${n}か所あります`
  const tail = reach ? '' : `学生に届くのは、${teacher ? '管理者がこの年度を公開して' : 'この年度を公開して'}からです。`
  return (
    <div className="dirty-bar" role="region" aria-label="保存していない変更">
      <span className="mk" aria-hidden="true">
        {n}
      </span>
      <div className="tx">
        <b>{head}</b>
        <span>
          {shortChanges(changes, 3)}
          {tail && `　${tail}`}
        </span>
      </div>
      <button className="btn big soft" onClick={onShow}>
        変更を見る
      </button>
      <button className={`btn big primary${busy === 'save' ? ' busy' : ''}`} disabled={!!busy} aria-busy={busy === 'save'} onClick={onSave}>
        {busy === 'save' ? <Waiting text={WAIT_TEXT.save} /> : saveButtonLabel(row.status)}
      </button>
    </div>
  )
}

/**
 * 区切りの中身と見本を並べる所。見本のある区切りは、中身と見本の境目をつかんで中身の幅を変えられる（useFormWidth.ts）。
 * 保存などでサーバーを待つ間は、中身を触れなくする（終わると、サーバーから返った内容に置き換わり、その間に書いた分が消えるため）
 */
/** 区切りの中身を、いちばん上から見せる（コースの画面に入った・一覧に戻ったとき。PC は中身の欄が、スマホはページがスクロールする） */
function showFromTop() {
  requestAnimationFrame(() => {
    document.querySelector('.content')?.scrollTo(0, 0)
    window.scrollTo(0, 0)
  })
}

function Work({
  content,
  stage,
  locked,
  formWidth,
  onBack,
  backLabel = '管理ページの一覧',
  listShown = false,
  previewLabel = '見本を見る（表紙・抄録・ひな形）',
}: {
  content: ReactNode
  stage: ReactNode | null
  locked: boolean
  formWidth: ReturnType<typeof useFormWidth>
  onBack?: () => void
  backLabel?: string
  /** スマホで区切りの一覧を出している（見本を閉じる） */
  listShown?: boolean
  /** スマホの見本のボタンの言葉 */
  previewLabel?: string
}) {
  // スマホ：見本は「見本を見る」で、画面いっぱいに開く（mockups/v68 案C）
  const [preview, setPreview] = useState(false)
  /** 見本を開く前に見ていた位置（閉じたら戻す。前はページのいちばん上に戻り、余白の欄などを探し直した：管理ページの試し 2026-10-27） */
  const scrollBack = useRef(0)
  // スマホ：コースの「ひな形を見る」からも見本を開く（ひな形を作る画面はパソコン用のため：依頼者の選択 2026-11-09）
  useEffect(() => {
    const open = () => {
      scrollBack.current = window.scrollY
      setPreview(true)
    }
    window.addEventListener('sotsugyo-admin-show-preview', open)
    return () => window.removeEventListener('sotsugyo-admin-show-preview', open)
  }, [])
  // スマホで区切りの一覧に戻ったら（端末の「戻る」も）、見本は閉じる（次に区切りを開いたとき、見本が全画面のまま出た：2026-11-09 の点検）
  useEffect(() => {
    if (listShown) setPreview(false)
  }, [listShown])
  return (
    <div className={`work${stage ? '' : ' wide'}${preview ? ' pv-open' : ''}`} style={stage ? formWidth.style : undefined}>
      <section className="content" inert={locked} aria-busy={locked}>
        {/* スマホ：区切りの一覧へ戻る・見本を見る（並ぶ位置は admin.css。見出しと説明の下に「見本を見る」） */}
        {onBack && (
          <button className="phone-back" onClick={onBack}>
            <span aria-hidden="true">‹</span>
            {backLabel}
          </button>
        )}
        {onBack && stage && (
          <button
            className="btn sub pv-show"
            onClick={() => {
              scrollBack.current = window.scrollY
              setPreview(true)
            }}
          >
            {AdminIcon.eye}
            {previewLabel}
          </button>
        )}
        {content}
      </section>
      {stage && (
        <>
          <section className="stage" tabIndex={-1}>
            {onBack && (
              <button
                className="pv-close"
                onClick={() => {
                  setPreview(false)
                  requestAnimationFrame(() => window.scrollTo(0, scrollBack.current))
                }}
              >
                <span aria-hidden="true">‹</span>見本を閉じる
              </button>
            )}
            {stage}
          </section>
          {/* 中身と見本の境目：つかんで動かすと中身の幅が変わる。ダブルクリックで元の幅。選んで ←・→ でも変わる */}
          <div className="form-resize" {...formWidth.handleProps} />
        </>
      )}
    </div>
  )
}

/** 表紙・抄録と本文のひな形の見本（見出しの行と、見開きで送る見本の絵：Preview.tsx） */
function CoverStage({ config, course }: { config: YearConfig; course: Course | undefined }) {
  return (
    <>
      <div className="caption">
        <b>見本</b>
        {/* コース名は途中で折り返さない（スマホで「映画・舞台／衣装デザイナー」と切れていた） */}
        <span>
          表紙・抄録と本文のひな形<span className="nb">（{course ? `${courseName(course)} コース` : 'コースなし'}）</span>
        </span>
        <span className="spacer" />
        <span className="legend">
          <span>
            <i className="y" />
            年度の設定から入る所
          </span>
          <span>
            <i className="g" />
            学生が書く所
          </span>
        </span>
      </div>
      <Preview config={config} courseId={course?.id ?? ''} template={course?.template?.length ? course.template : standardTemplate(config)} />
    </>
  )
}

/** 区切りを移ったあと・手順を押したあとに、その欄へ移る（描き終えてから。見えるところまで動かす） */
function useFocusLater(): (selector: string) => void {
  const pending = useRef<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const sel = pending.current
    if (!sel) return
    pending.current = null
    const el = document.querySelector<HTMLElement>(sel)
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
  }, [tick])
  return useCallback((selector: string) => {
    pending.current = selector
    setTick((t) => t + 1)
  }, [])
}

/** 年度のどこかにあるコース（担当コースの登録が、いまもあるコースを指しているか） */
const courseExists = (state: AdminState, id: string | undefined) => !!id && state.years.some((y) => y.config.courses.some((c) => c.id === id))
/** 登録した氏名と担当コース（左下に出す。コースの名前は、開いている年度のもの） */
function profileLine(state: AdminState, config: YearConfig): { name: string; course: string } | null {
  const me = state.me
  if (!me?.name) return null
  const c = config.courses.find((x) => x.id === me.courseId) ?? state.years.flatMap((y) => y.config.courses).find((x) => x.id === me.courseId)
  return { name: me.name, course: c ? courseName(c) : '' }
}

export function AdminApp() {
  const [state, setState] = useState<AdminState | null>(null)
  /** 点検表に直接入るリンク（?view=check）から開いた */
  const [startCheck, setStartCheck] = useState(false)
  /** 「氏名と担当コース」の窓を開いている（まだ登録していない先生には、閉じられない形で出す） */
  const [profileOpen, setProfileOpen] = useState(false)
  const [year, setYear] = useState<number | null>(null)
  const [draft, setDraft] = useState<YearConfig | null>(null)
  /** サーバーを待っている操作（なければ null） */
  const [busy, setBusy] = useState<Busy | null>(null)
  /** 長く待っている（「数秒〜十数秒かかることがあります」を出す） */
  const slow = useSlow(busy !== null)
  /** 終わったときの短い知らせ（「保存しました」など。数秒で消える） */
  const [doneText, showDone] = useDone()
  const [message, setMessage] = useState<Notice | null>(null)
  /** 「確かめた」にした確認（年度ごと） */
  const [acked, setAcked] = useState<Record<string, string[]>>(loadAcked)
  const [section, setSectionState] = useState<Section>(() => loadSection(SECTIONS))
  /** 区切りの中で、まだ反映していない入力（ほかの区切りに移る前に確かめる言葉。なければ null） */
  const pending = useRef<string | null>(null)
  const setPending = useCallback((m: string | null) => {
    pending.current = m
  }, [])
  /** 確認の窓（画面の中に出す：confirm.tsx） */
  const ask = useConfirm()
  /** 書き方のチェックで直している語を反映しないまま、保存・公開してよいか（直していなければ、確かめずに true） */
  const confirmUnappliedWords = useCallback(
    async (verb: '保存' | '公開') => !isUnappliedWords(pending.current) || ask(UNAPPLIED_WORDS_TEXT(verb), { title: '反映していない語があります', ok: `反映せずに${verb}する`, danger: true }),
    [ask],
  )
  /** ほかの区切り・年度に移ってよいか（まだ反映していない入力があれば確かめる） */
  const confirmLeave = useCallback(async () => {
    if (pending.current && !(await ask(pending.current, { ok: '移る', danger: true }))) return false
    pending.current = null
    return true
  }, [ask])
  /** 開いているコース（null：どれも閉じている。はじめは、この端末で最後に開いていたコース：useOpenCourse） */
  const [openCourseId, setOpenCourse] = useOpenCourse(draft?.courses.map((c) => c.id) ?? [])
  /** 見本に出すコース（なければ、開いているコースか、いちばん上のコース） */
  const [previewCourse, setPreviewCourse] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'newYear' | 'changes' | null>(null)
  const [editingTemplate, setEditingTemplate] = useState<number | null>(null)
  /** ひな形を作る画面（学生と同じ紙面。管理ページの上に重ねて開く：mockups/v44 案A）を開いているコース */
  const [templateScreen, setTemplateScreen] = useState<number | null>(null)
  /** 標準のひな形を直す画面を開いている（詳細設定から。管理者だけ：mockups/v116 案B） */
  const [standardScreen, setStandardScreen] = useState(false)
  /** ひな形を受け取ったときの短い知らせ（数秒で消える） */
  const [newYear, setNewYear] = useState('')
  /** 「？ 使い方」の欄を開いている */
  const [help, setHelp] = useState(false)
  /** 先生の登録（左の見出しに人数を出すため、はじめに読む） */
  const [members, setMembers] = useState<Member[] | null>(null)
  const [membersError, setMembersError] = useState('')
  /** 変更履歴（「変更履歴」の区切りを開いたときに読む。key：読んだ年度と、その年度を最後に保存した日時。rows：読めなかったら null） */
  const [historyData, setHistoryData] = useState<{ key: string; rows: HistoryRow[] | null } | null>(null)
  // 中身の幅（中身と見本の境目をつかんで変える）
  const formWidth = useFormWidth()
  // スマホ：はじめに区切りの一覧を出し、押すと中身。「‹ 管理ページの一覧」で一覧へ戻る（mockups/v68 案C）
  const phone = usePhone()
  const [phoneList, showSection, backToList] = usePhoneList()
  // 最初の読み込み（年度の設定の一覧）が長くかかっている
  const loadingSlow = useSlow(!state && !message)
  const focusLater = useFocusLater()

  const row: YearRow | undefined = state?.years.find((y) => y.year === year)
  const changes = useMemo(() => (row && draft ? listChanges(row.config, draft) : []), [row, draft])
  const labels = changes.map((c) => c.label)
  // 意味の同じ書き方の違い（空のお知らせとお知らせなし など）は、変更とみなさない
  const dirty = !!row && !!draft && !sameConfig(row.config, draft)
  // 最終締切が今日より前かは、終了した年度では確かめない（締切が過ぎているのが当たり前のため）
  const problems = useMemo(() => (draft ? validateConfig(draft, { today: row && row.status !== '終了' ? today() : undefined }) : []), [draft, row])
  const errors = problems.filter((p) => p.severity === 'error')

  const select = useCallback((s: AdminState, y: number) => {
    const target = s.years.find((r) => r.year === y) ?? s.years[0]
    setYear(target?.year ?? null)
    setDraft(target ? clone(target.config) : null)
    if (target) rememberYear(target.year)
  }, [])

  const phoneAtStart = useRef(phone)
  useEffect(() => {
    Promise.all([server.getState(), startParams().catch(() => ({}) as Record<string, string>)])
      .then(([s, params]) => {
        // 点検表に直接入るリンク（ブックマーク・スマホのホーム画面）：点検表の区切りを開く（管理者は、リンクのコースを）
        if (params.view === 'check') {
          if (params.course) rememberCheckCourse(params.course)
          saveSection('check')
          setSectionState('check')
          setStartCheck(true)
          if (phoneAtStart.current && roleOf(s) === 'admin') showSection()
        }
        setState(s)
        // 前に開いていた年度から（なければ公開中の年度）
        const last = lastYear()
        const start = s.years.find((y) => y.year === last) ?? s.years.find((y) => y.status === '公開中') ?? s.years[0]
        if (start) select(s, start.year)
        // 管理者なら、先生の登録の人数を読む（左の見出しに出す）
        if (roleOf(s) === 'admin') server.getMembers().then(setMembers, (e) => setMembersError(`先生の登録を読み込めませんでした：${String(e?.message ?? e)}`))
      })
      .catch((e) => setMessage({ kind: 'ng', text: `読み込めませんでした：${String(e?.message ?? e)}` }))
  }, [select, showSection])

  // 「変更履歴」の区切りを開いたら（年度を変えた・保存したときも）、その年度の記録を読む
  const historyKey = section === 'history' && row ? `${row.year}:${row.updatedAt}` : null
  const historyLoading = !!historyKey && historyData?.key !== historyKey
  const historySlow = useSlow(historyLoading)
  useEffect(() => {
    if (!historyKey) return
    let live = true
    server.getHistory(Number(historyKey.split(':')[0])).then(
      (rows) => live && setHistoryData({ key: historyKey, rows }),
      (e) => {
        if (!live) return
        setHistoryData({ key: historyKey, rows: null })
        setMessage({ kind: 'ng', text: `変更履歴を読み込めませんでした：${String(e?.message ?? e)}` })
      },
    )
    return () => {
      live = false
    }
  }, [historyKey])

  // 断られた・誤りの知らせが出たら、見える所まで動かす（下の方で保存を押すと、上に出た知らせが見えなかった。
  // スマホでは、上の見出しの裏に半分隠れた：管理ページの試し 2026-10-27）
  useEffect(() => {
    if (message?.kind !== 'ng') return
    const id = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('.admin .message.ng')
      if (!el) return
      const head = document.querySelector('.admin-header')
      const covered = head && getComputedStyle(head).position === 'sticky' ? head.getBoundingClientRect().bottom : 0
      const visibleTop = Math.max(covered, el.closest('.content')?.getBoundingClientRect().top ?? 0)
      const r = el.getBoundingClientRect()
      if (r.top >= visibleTop && r.bottom <= window.innerHeight) return
      el.style.scrollMarginTop = `${covered + 12}px`
      el.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(id)
  }, [message])

  /** 新しい版にするため、開き直している（タブを離れるときの確認を、もう一度出さない） */
  const [leaving, setLeaving] = useState(false)
  useLeaveGuard(dirty && !leaving)

  /**
   * 保存・公開が断られたとき：この画面を開いたあとに、別のタブ（またはほかの人）がこの年度を保存していたなら、
   * 最新の内容を読み込み、自分が変えた項目だけを入れ直して画面に出す（保存はしない。確かめてから、もう一度押してもらう）。
   * 同じ項目を両方で変えていたら、入れ直さずに読み込み直しを頼む。保存されていなかった（ほかの理由で断られた）なら null
   */
  const recoverConflict = async (base: YearRow, mine: YearConfig, verb: string, button: string): Promise<Notice | null> => {
    const latest = await server.getState()
    const fresh = latest.years.find((y) => y.year === base.year)
    if (!fresh || fresh.updatedAt === base.updatedAt) return null
    if (sameConfig(fresh.config, mine)) {
      // 自分の内容がもう保存されていた（公開の前の保存だけが済んだなど）：最新の状態にして、元のエラーを出す
      setState(latest)
      select(latest, base.year)
      return null
    }
    // 公開・終了になっていたなら、そう伝える（公開すると更新日時も変わる：Code.js の publishYear）
    const statusChanged = fresh.status !== base.status
    const by =
      String(fresh.updatedBy ?? '').toLowerCase() === String(latest.user ?? '').toLowerCase()
        ? `別のタブかウィンドウで、${statusChanged ? `この年度が「${fresh.status}」になっていた` : 'この年度の設定が保存されていた'}`
        : `ほかの人（${fresh.updatedBy}）が、${statusChanged ? `この年度を「${fresh.status}」にしていた` : 'この年度の設定を保存していた'}`
    const merged = mergeEdits(base.config, mine, fresh.config)
    if (merged.conflicts.length)
      return { kind: 'ng', text: `${verb}しませんでした。この画面を開いたあとに${by}ためです。同じ項目（${merged.conflicts.join('、')}）がそちらでも変わっているため、自動では入れ直せません。ページを読み込み直してから、もう一度変更してください` }
    const changed = describeChanges(base.config, mine)
    setState(latest)
    setYear(base.year)
    setDraft(merged.config)
    return {
      kind: 'ng',
      text: `${verb}しませんでした。この画面を開いたあとに${by}ためです。その内容を読み込み、${changed.length ? `あなたの変更（${shortChanges(changed, 5)}）を入れ直しました` : '最新の内容にしました'}。確かめてから、もう一度「${button}」を押してください`,
    }
  }

  /**
   * サーバーの操作。done は、できたときの知らせ（文・箇条書きの知らせ、またはサーバーから返った状態で決める文）。
   * recover を渡すと、別のタブ・ほかの人が先に保存していて断られたときに、自分の変更を入れ直す。できたら true を返す
   */
  const run = async (
    kind: Busy,
    done: string | Omit<Notice, 'kind'> | ((s: AdminState) => string),
    fn: () => Promise<AdminState>,
    options: { nextYear?: number; recover?: { verb: string; button: string } } = {},
  ): Promise<boolean> => {
    // 押したときの年度と内容（断られたときに、最新の内容と合わせるため）
    const base = row
    const mine = draft
    setBusy(kind)
    setMessage(null)
    try {
      const s = await fn()
      setState(s)
      select(s, options.nextYear ?? year!)
      const notice = typeof done === 'function' ? done(s) : done
      setMessage(typeof notice === 'string' ? { kind: 'ok', text: notice } : { kind: 'ok', ...notice })
      showDone(DONE_TEXT[kind])
      return true
    } catch (e) {
      const recovered = base && mine && options.recover ? await recoverConflict(base, mine, options.recover.verb, options.recover.button).catch(() => null) : null
      setMessage(recovered ?? { kind: 'ng', text: `できませんでした：${String((e as Error)?.message ?? e)}` })
      return false
    } finally {
      setBusy(null)
    }
  }

  /** 左の見出しの区切りを選ぶ（区切りの中で、まだ反映していない入力があれば確かめる）。keepMessage：いまの知らせを残す（作った年度の知らせなど） */
  const go = async (s: Section, keepMessage = false) => {
    if (s === section) return true
    if (!(await confirmLeave())) return false
    // 前の区切りの知らせは消す（「保存しました（学生に届くのは…）」が先生の登録に残るなど、その区切りに合わない知らせが残っていた）
    if (!keepMessage) setMessage(null)
    setSectionState(s)
    saveSection(s)
    return true
  }

  /** スマホ：一覧で区切りを押した：その区切りを開いて、中身を出す（保存していない入力の確かめで、やめたら一覧のまま） */
  const openSection = async (s: Section) => {
    if (await go(s)) showSection()
  }
  /** 年度を切り替える（保存していない変更・まだ反映していない入力があれば確かめる） */
  const switchYear = async (s: AdminState, y: number) => {
    if (dirty && !(await ask('保存していない変更があります。破棄して年度を切り替えますか？', { ok: '破棄して切り替える', danger: true }))) return
    if (!(await confirmLeave())) return
    // 前の年度の知らせは消す（「この時点の内容を読み込みました」が、ほかの年度に残っていた：先生の試し 2026-10-21）
    setMessage(null)
    select(s, y)
  }

  // 新しい版が公開されたら、画面の上に知らせる（依頼者の判断 2026-10-27。学生のツールと同じ形：AdminNewVersion.tsx）
  const versionBanner = <AdminNewVersion dirty={dirty} onLeave={() => setLeaving(true)} />

  // 最初の読み込み：画面の真ん中に、回る印と「読み込んでいます…」（長くかかるときは「数秒〜十数秒かかることがあります」も）
  if (!state) return message ? <div className="admin-loading">{message.text}</div> : <PageLoading slow={loadingSlow} />
  const role = roleOf(state)
  if (!role)
    return (
      <div className="admin-loading">
        <div>
          このページは、登録された管理者と先生だけが使えます。
          <br />
          ログイン中：{state.user || '（不明）'}
          <SourceLink />
        </div>
      </div>
    )
  if (!draft || !row) return <div className="admin-loading">年度設定がありません。</div>
  // 氏名と担当コース：まだ登録していない先生（担当のコースが、どの年度にもなくなった先生も）は、はじめに登録する（閉じられない）
  const profileRequired = role === 'teacher' && (!state.me?.name || !courseExists(state, state.me.courseId))
  const profileDialog =
    profileOpen || profileRequired ? (
      <ProfileDialog
        courses={row.config.courses.filter((c) => !c.hidden)}
        me={state.me ?? null}
        required={profileRequired}
        onClose={() => setProfileOpen(false)}
        onDone={(p: Profile) => {
          // 直したとき（はじめての登録でないとき）は、直接リンクの印を使い終わりにする（画面を作り直しても点検表に戻さない）。
          // はじめての登録は、リンクから開いた点検表のまま（スマホで一覧に戻っていた：2026-11-09 の点検）
          if (state.me?.courseId) setStartCheck(false)
          setState({ ...state, me: p })
          setProfileOpen(false)
          if (role === 'admin') server.getMembers().then(setMembers, () => undefined)
          const c = state.years.flatMap((y) => y.config.courses).find((x) => x.id === p.courseId)
          setMessage({ kind: 'ok', text: `氏名と担当コースを登録しました：${p.name}（${c ? courseName(c) : ''} コース）` })
        }}
      />
    ) : null
  if (role === 'teacher')
    return (
      <>
        {versionBanner}
        {profileDialog}
        <TeacherView
          key={state.me?.courseId ?? ''}
          startCheck={startCheck}
          onProfile={async () => {
            if (busy) return
            // 保存していない変更があれば、確かめの窓（どの区切り・スマホの一覧からでも見える）。破棄するときは、保存してある内容に戻してから開く
            if (dirty) {
              if (!(await ask('保存していない変更があります。破棄して「氏名と担当コース」を開きますか？（残すときは「やめる」を押して、先に保存してください）', { ok: '破棄して開く', danger: true }))) return
              select(state, row.year)
            }
            setProfileOpen(true)
          }}
          state={state}
          row={row}
          draft={draft}
          setDraft={setDraft}
          changes={changes}
          busy={busy}
          slow={slow}
          doneText={doneText}
          message={message}
          onMessage={setMessage}
          onSelectYear={(y) => switchYear(state, y)}
          confirmLeave={confirmLeave}
          onPending={setPending}
          confirmUnappliedWords={confirmUnappliedWords}
          onSave={(templates, words, notices, permissions, subtitles, frames, joins, marks, sheets) =>
            // ひな形・お知らせ・書き間違えやすい語・先生の許可を、まとめて1回で保存する（途中で失敗して一部だけ保存されないように）
            // 画面を開いたときの更新日時も送る（そのあとにほかの先生などが保存していたら、その変更を消さないよう保存しない）
            void run('save', savedMessage(row.status, 'teacher'), () => server.saveTeacherEdits(row.year, { templates, notices, ...(words ? { words } : {}), ...(Object.keys(permissions).length ? { permissions } : {}), ...(Object.keys(subtitles).length ? { subtitles } : {}), ...(Object.keys(frames).length ? { frames } : {}), ...(Object.keys(joins).length ? { joins } : {}), ...(Object.keys(marks).length ? { marks } : {}), ...(Object.keys(sheets).length ? { sheets } : {}) }, row.updatedAt), {
              recover: { verb: '保存', button: saveButtonLabel(row.status) },
            })
          }
        />
      </>
    )

  const set = (patch: Partial<YearConfig>) => setDraft({ ...draft, ...patch })
  const setCourse = (i: number, c: Course) => set({ courses: draft.courses.map((x, j) => (j === i ? c : x)) })
  const publishedIds = new Set(state.years.filter((y) => y.status !== '準備中').flatMap((y) => y.config.courses.map((c) => c.id)))
  const isPublished = row.status === '公開中'
  const saveLabel = saveButtonLabel(row.status)
  const changed = (path: string) => fieldChanged(row.config, draft, path)
  const counts = countBySection(changes)
  const openId = openCourseId
  const shownCourse = draft.courses.find((c) => c.id === (previewCourse ?? openId)) ?? draft.courses[0]
  /** コースの設定の画面に入る（null：コースの一覧に戻る）。入ったコースを見本にも出す */
  const enterCourse = (id: string | null) => {
    setOpenCourse(id)
    if (id) setPreviewCourse(id)
    showFromTop()
  }

  const save = async () => {
    // 公開中の年度と、終了した年度（その年度に書き始めた学生が今も読む）は、エラーがあると学生のツールで使えないので保存しない
    if (row.status !== '準備中' && errors.length)
      return setMessage({ kind: 'ng', text: isPublished ? '公開中の年度は、エラーを直してから保存してください' : '終了した年度も、この年度に書き始めた学生が使っているため、エラーを直してから保存してください' })
    if (!(await confirmUnappliedWords('保存'))) return
    const text = saveConfirmText(row.status, row.year, changes.map(changeLine))
    if (text && !(await ask(text, { title: `${saveLabel}しますか？`, ok: saveLabel, warnings: unackedWarnings() }))) return
    void run('save', savedMessage(row.status, 'admin'), () => server.saveYear(draft, row.updatedAt), { recover: { verb: '保存', button: saveLabel } })
  }
  const publish = async () => {
    if (errors.length) return setMessage({ kind: 'ng', text: 'エラーを直してから公開してください' })
    if (!(await confirmUnappliedWords('公開'))) return
    const current = state.years.find((y) => y.status === '公開中')
    // 新年度の準備で、まだのところがあれば、公開の確かめの前に並べる（前は確かめに出ず、前の年度の言葉が残ったまま公開できた：先生の試し 2026-10-21）
    const pending = (steps ?? []).filter((x) => !x.done)
    const before = pending.length ? `新年度の準備で、まだのところがあります。\n${pending.map((x) => `・${x.name}（${x.text}）`).join('\n')}\n\n` : ''
    // 終了した年度は「この年度に戻す」（新しい年度を間違えて公開したとき）。何が起きるかを書いて、赤いボタンで確かめる（mockups/v71 ① 案A）
    const reverting = row.status === '終了'
    const asked = reverting
      ? await ask(revertConfirmText(draft.fiscalYear, current?.year ?? null, dirty), { title: `${draft.fiscalYear}年度に戻しますか？`, ok: `${draft.fiscalYear}年度に戻す`, danger: true, warnings: unackedWarnings() })
      : await ask(before + publishConfirmText(draft, current?.year ?? null, dirty), { ok: '公開する', warnings: unackedWarnings() })
    if (!asked) return
    // 画面を開いたあとにほかの人が保存していたら、見ていない内容を公開しないよう、公開せずに知らせる
    void run(
      'publish',
      reverting
        ? `${draft.fiscalYear}年度に戻しました。まだ書き始めていない学生は、この年度の設定で書き始めます（学生がツールを開き直すと、1分ほどで届きます）`
        : `${draft.fiscalYear}年度を学生に公開しました。まだ書き始めていない学生は、この年度の設定で書き始めます（学生がツールを開き直すと、1分ほどで届きます）`,
      async () => {
        let updatedAt = row.updatedAt
        if (dirty) updatedAt = (await server.saveYear(draft, row.updatedAt)).years.find((y) => y.year === draft.fiscalYear)?.updatedAt ?? updatedAt
        return server.publishYear(draft.fiscalYear, updatedAt)
      },
      { recover: { verb: '公開', button: publishButtonLabel(row.status) } },
    )
  }

  // 削除できる年度（一度も公開していない「準備中」。サーバーの deleteYear と同じ決まりで、サーバーが deletable を付けて返す）。
  // ほかに年度がないときは出さない（消すと開く年度がなくなり、新年度も作れなくなるため）
  const otherYears = state.years.filter((y) => y.year !== row.year)
  const canDelete = row.deletable === true && otherYears.length > 0
  /** 準備中の年度を削除する（mockups/v35-admin ② 案A）。確かめてから消し、公開中の年度（なければいちばん新しい年度）を開く */
  const removeYear = async () => {
    // 年度を切り替えるときと同じく、保存していない変更は確かめる（削除すると、その変更も消えるため）
    if (dirty && !(await ask('保存していない変更があります。破棄して、この年度の削除に進みますか？', { ok: '破棄して進む', danger: true }))) return
    const next = otherYears.find((y) => y.status === '公開中') ?? otherYears[0]
    if (!(await ask(deleteConfirmText(row.year, next), { ok: '削除する', danger: true }))) return
    void run(
      'delete',
      (s) => deletedMessage(row.year, s.years.find((y) => y.year === next.year) ?? s.years[0]),
      () => server.deleteYear(row.year, row.updatedAt),
      { nextYear: next.year },
    )
  }
  const nextYearNumber = Math.max(...state.years.map((y) => y.year)) + 1
  /** この年度のすぐ後の年度（もう作ってあれば） */
  const laterYear = state.years.filter((y) => y.year > row.year).sort((p, q) => p.year - q.year)[0] ?? null
  const openNewYear = async () => {
    // 新年度は保存されている内容からコピーするので、保存していない変更は入らない（年度を切り替えるときと同じく確かめる）
    if (dirty && !(await ask('保存していない変更があります。新年度は保存されている内容からコピーして作るため、この変更は入りません。破棄して新年度を作成しますか？', { ok: '破棄して作成する', danger: true }))) return
    setNewYear(String(nextYearNumber))
    setDialog('newYear')
  }

  // 新年度の手順（準備中の年度だけ）。比べるのは、前の年度（なければ公開中の年度）
  const prevRow = state.years.find((y) => y.year === row.year - 1) ?? state.years.find((y) => y.status === '公開中' && y.year !== row.year)
  const yearAcked = new Set(acked[String(row.year)] ?? [])
  const isAcked = (pr: ConfigProblem) => yearAcked.has(ackKey(pr))
  const ack = (pr: ConfigProblem, on: boolean) =>
    setAcked((all) => {
      const set = new Set(all[String(row.year)] ?? [])
      if (on) set.add(ackKey(pr))
      else set.delete(ackKey(pr))
      // 今の確認にない（文が変わった・直した）ものは覚えておかない
      const now = new Set(problems.map(ackKey))
      const next = { ...all, [String(row.year)]: [...set].filter((k) => now.has(k)) }
      try {
        localStorage.setItem(ACK_KEY, JSON.stringify(next))
      } catch {
        // 覚えられなくても動く（また確かめるだけ）
      }
      return next
    })
  const problemsValue = { list: problems, isAcked, ack }
  /** まだ「確かめた」にしていない確認（保存・公開の確認の窓の黄色の枠に出す：mockups/v71 ② 案A） */
  const unackedWarnings = () => problems.filter((p) => p.severity === 'warning' && !isAcked(p)).map((p) => p.message)
  const steps = row.status === '準備中' ? newYearSteps(draft, prevRow?.config, problems, isAcked) : null
  /** 手順を押した：直す所へ移る */
  const onStep = async (step: NewYearStep) => {
    if (step.key === 'title' || step.key === 'deadline') {
      if (await go('year')) focusLater(step.key === 'title' ? '#y-commonTitle' : '#y-deadline')
    } else if (step.key === 'course') {
      if (!(await go('course'))) return
      const id = step.courseId ?? draft.courses[0]?.id
      if (!id) return focusLater('.content .add')
      setOpenCourse(id)
      setPreviewCourse(id)
      focusLater(step.text.startsWith('指導教員') ? `#c-${id}-advisor` : step.text.startsWith('抄録') ? `[data-course-id="${id}"] .tpl-line button` : `#c-${id}-notice`)
    } else if (step.key === 'check') {
      // 確認は、上の枠か、欄のすぐ下（題目・締切）にある。ページの上から先に見つかった方へ
      if (await go('year')) focusLater(problems.length ? '.content :is(.problems, .field-problems)' : '.stage')
    } else focusLater('#publish-btn')
  }

  const navItems: NavItem[] = [
    CHECK_NAV,
    { key: 'year', icon: AdminIcon.calendar, title: '年度の設定', sub: '題目・締切・新年度', count: counts.year },
    { key: 'course', icon: AdminIcon.course, title: SECTION_TITLES.course, sub: 'お知らせ・ひな形', count: counts.course },
    { key: 'words', icon: AdminIcon.words, title: '書き方のチェック', sub: wordSummary(draft.wordChecks ?? DEFAULT_WORD_CHECKS), count: counts.words },
    TRIAL_NAV,
    FEEDBACK_NAV,
    { key: 'members', icon: AdminIcon.people, title: '先生の登録', sub: members ? `${members.length}人` : membersError ? '読み込めません' : '読み込んでいます…', sep: true },
    { key: 'history', icon: AdminIcon.history, title: '変更履歴', sub: lastSaved(row.updatedAt) },
    { key: 'details', icon: AdminIcon.gear, title: '詳細設定', sub: 'ふだんは変えません', count: (counts.details ?? 0) + (counts.other ?? 0) },
  ]

  /** 欄のすぐ下に出している誤り・確認（上の枠には出さない：mockups/v49 G）：年度の設定の題目・締切、コースの開いているコース */
  const openIndex = draft.courses.findIndex((c) => c.id === openId)
  // 詳細設定の欄も、欄のすぐ下に出す（前は区切りのいちばん上だけで、下の方の欄では見えなかった：管理ページの試し 2026-10-27）
  const shownAtField = (pr: ConfigProblem) =>
    (section === 'year' && (pr.field === 'commonTitle' || pr.field === 'deadline' || pr.field === 'handbookUrl' || pr.field === 'aiHelpUrl')) ||
    (section === 'course' && openIndex >= 0 && pr.field === `courses.${openIndex}`) ||
    (section === 'details' && sectionOfField(pr.field) === 'details')
  // ほかの区切りで直す誤りには、直す区切りを書き添える（コースの区切りに「大学名を入力してください」だけが出て、どこで直すか分からなかった）
  const withPlace = (pr: ConfigProblem): ConfigProblem => {
    const place = sectionOfField(pr.field)
    return place && place !== section ? { ...pr, message: `${pr.message}（「${SECTION_TITLES[place]}」で直します）` } : pr
  }
  // 知らせと入力の誤りは、区切りの見出しのすぐ下に（準備中の年度は、新年度の手順の下に）
  const notices = (
    <>
      {message && <MessageBox message={message} />}
      {['year', 'course', 'words', 'details'].includes(section) && <Problems problems={problems.filter((pr) => !shownAtField(pr)).map(withPlace)} />}
    </>
  )
  let content: ReactNode
  if (section === 'year')
    content = (
      <YearSection
        draft={draft}
        set={set}
        changed={changed}
        steps={steps}
        onStep={onStep}
        nextYear={nextYearNumber}
        later={laterYear ? { year: laterYear.year, status: laterYear.status } : null}
        onLater={laterYear ? () => switchYear(state, laterYear.year) : undefined}
        onNewYear={openNewYear}
        canDelete={canDelete}
        onDelete={removeYear}
        deleting={busy === 'delete'}
        disabled={!!busy}
        notices={notices}
      />
    )
  else if (section === 'course')
    content = (
      <CourseSection
        draft={draft}
        base={row.config}
        openId={openId}
        onOpen={enterCourse}
        onFocusCourse={setPreviewCourse}
        setCourse={setCourse}
        onMove={(from, to) =>
          setDraft((d) => {
            if (!d) return d
            const courses = [...d.courses]
            const [c] = courses.splice(from, 1)
            courses.splice(to, 0, c)
            return { ...d, courses }
          })
        }
        onAdd={() => {
          const id = `course-${Date.now().toString(36)}`
          set({ courses: [...draft.courses, { id, name: '', advisors: [], subtitleTemplate: '―{input}の制作―' }] })
          setOpenCourse(id)
          setPreviewCourse(id)
          focusLater(`#c-${id}-name`)
        }}
        onRemove={(i) => {
          const id = draft.courses[i]?.id
          set({ courses: draft.courses.filter((_, j) => j !== i) })
          if (openId === id) setOpenCourse(null)
          if (previewCourse === id) setPreviewCourse(null)
        }}
        publishedIds={publishedIds}
        onOpenTemplate={setTemplateScreen}
        onEditTemplate={setEditingTemplate}
        notices={notices}
        checkSheets={checkSheetUrls(state, row.year)}
      />
    )
  else if (section === 'check') content = <CheckSection key={row.year} year={row.year} config={row.config} courses={row.config.courses.filter((c) => !c.hidden)} me={state.me ?? null} adminUrl={state.adminUrl} admin phone={phone} notices={message && <MessageBox message={message} />} />
  else if (section === 'words') content = <WordsSection key={row.year} words={draft.wordChecks ?? DEFAULT_WORD_CHECKS} onChange={(wordChecks) => set({ wordChecks })} onPending={setPending} notices={notices} />
  else if (section === 'trial') content = <TrialSection config={publishedConfig(state, row)} />
  else if (section === 'feedback') content = <FeedbackSection />
  else if (section === 'members') content = <MembersSection me={state.user} studentIdPattern={draft.studentIdPattern} members={members} loadError={membersError} onMembers={setMembers} onPending={setPending} notices={notices} courseNames={Object.fromEntries(state.years.flatMap((y) => y.config.courses).map((c) => [c.id, courseName(c)]))} />
  else if (section === 'history')
    content = (
      <HistorySection
        year={row.year}
        history={historyData?.rows ?? null}
        loading={historyLoading}
        slow={historySlow}
        notices={notices}
        onRestore={async (h) => {
          if (dirty && !(await ask('保存していない変更があります。破棄して、この時点の内容を読み込みますか？', { ok: '破棄して読み込む', danger: true }))) return
          setDraft(clone(h.config))
          // いまの内容と同じ時点（いちばん新しい履歴など）なら、変わる所はない
          setMessage({ kind: 'ok', text: sameConfig(row.config, h.config) ? 'この時点の内容は、いまの内容と同じです（変わる所はありません）' : 'この時点の内容を読み込みました。確認して保存すると元に戻ります' })
        }}
      />
    )
  else content = <DetailsSection draft={draft} set={set} changed={changed} notices={notices} onOpenStandard={() => setStandardScreen(true)} />

  return (
    <div className={`admin${help ? ' help-on' : ''}${dirty ? ' has-bar' : ''}${phone && phoneList ? ' phone-list' : ''}`}>
      {versionBanner}
      <HeaderBar
        state={state}
        row={row}
        teacher={false}
        quiet={section === 'check'}
        help={help}
        onHelp={() => setHelp(!help)}
        onSelectYear={(y) => switchYear(state, y)}
        busy={busy}
        slow={slow && busy !== 'create'}
        doneText={doneText}
        changes={labels}
        onSave={save}
        onPublish={publish}
      />
      <ProblemsContext.Provider value={problemsValue}>
      <main className="admin-main">
        <SideNav items={navItems} active={section} onSelect={phone ? (s) => void openSection(s) : go} user={state.user} teacher={false} profile={profileLine(state, row.config)} onProfile={() => setProfileOpen(true)} />
        <Work
          formWidth={formWidth}
          locked={busy !== null}
          onBack={phone ? (section === 'course' && openId ? () => enterCourse(null) : backToList) : undefined}
          backLabel={section === 'course' && openId ? 'コースの一覧' : undefined}
          listShown={phone && phoneList}
          content={content}
          stage={WITH_PREVIEW.includes(section) ? <CoverStage config={draft} course={shownCourse} /> : null}
        />
      </main>
      </ProblemsContext.Provider>
      {dirty && <DirtyBar changes={labels} row={row} teacher={false} busy={busy} onSave={save} onShow={() => setDialog('changes')} />}
      {help && <AdminHelp admin links={state.links} onClose={() => setHelp(false)} />}
      {profileDialog}

      {templateScreen !== null && draft.courses[templateScreen] && (
        <TemplateOverlay
          course={draft.courses[templateScreen]}
          config={draft}
          status={row.status}
          onClose={() => setTemplateScreen(null)}
          onFallback={() => {
            setEditingTemplate(templateScreen)
            setTemplateScreen(null)
          }}
          onApply={(template, abstractExample) => {
            // 前の窓の「反映する」と同じ（まだ保存していない変更になる。カードに「変更あり」、画面の下に保存の帯）
            setCourse(templateScreen, { ...draft.courses[templateScreen], template, abstractExample })
            setTemplateScreen(null)
            // 受け取った知らせは、ほかの知らせと同じ見出しの下の緑の枠に（前は上の真ん中に浮かせていて、コースの「閉じる」に重なった：mockups/v49 J）
            setMessage({ kind: 'ok', text: `${TEMPLATE_RECEIVED}。${deliveryNote(row.status, 'admin')}` })
          }}
        />
      )}
      {standardScreen && (
        <TemplateOverlay
          course={{ ...STANDARD_COURSE, template: draft.standardTemplate }}
          standard
          config={draft}
          status={row.status}
          onClose={() => setStandardScreen(false)}
          onApply={(template, abstractExample) => {
            // はじめの形と同じなら、年度の設定には持たない（「直していない」に戻る）。書き出し例を書いたら、年度の共通の書き出し例にする
            set({ standardTemplate: isDefaultTemplate(template) ? undefined : template, ...(abstractExample ? { abstract: { ...draft.abstract, openingExample: abstractExample } } : {}) })
            setStandardScreen(false)
            setMessage({ kind: 'ok', text: `${TEMPLATE_RECEIVED}。${deliveryNote(row.status, 'admin')}` })
          }}
        />
      )}
      {editingTemplate !== null && draft.courses[editingTemplate] && (
        <TemplateEditor
          course={draft.courses[editingTemplate]}
          config={draft}
          footNote={templateFootNote(row.status)}
          onClose={() => setEditingTemplate(null)}
          onApply={(template, abstractExample) => {
            setCourse(editingTemplate, { ...draft.courses[editingTemplate], template, abstractExample })
            setEditingTemplate(null)
            setMessage({ kind: 'ok', text: `ひな形を反映しました。${deliveryNote(row.status, 'admin')}` })
          }}
        />
      )}

      {dialog === 'changes' && (
        <ChangesDialog
          changes={changes}
          onClose={() => setDialog(null)}
          onGo={async (c) => {
            setDialog(null)
            if (!(await go(c.section === 'other' ? 'details' : c.section))) return
            if (c.courseId) setOpenCourse(c.courseId)
            focusField(c.target)
          }}
        />
      )}

      {dialog === 'newYear' && (
        <Modal title="新年度を作成" onClose={() => busy !== 'create' && setDialog(null)}>
          {/* コピーするのは、保存されている設定（保存していない変更は入らない。作成の前に確かめている） */}
          <p className="lead">{row.year}年度の、保存されている設定をコピーして、新しい年度を作ります。作った年度は「準備中」になり、公開するまで学生には見えません。</p>
          <label className="f">
            <span className="l">新しい年度</span>
            {/* 全角の数字（２０２７）も受け付ける（日本語入力のまま打っても消えないように） */}
            {/* Enter でも作成する（「作成する」が押せるときだけ） */}
            <input
              className="in"
              value={newYear}
              onChange={(e) => setNewYear(e.target.value.replace(/[^0-9０-９]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.closest('.modal')?.querySelector<HTMLButtonElement>('.btn.primary:not(:disabled)')?.click()
              }}
            />
          </label>
          <div className="row-buttons">
            <SlowNote show={slow && busy === 'create'} />
            <span className="spacer" />
            <button className="btn" disabled={busy === 'create'} onClick={() => setDialog(null)}>
              やめる
            </button>
            <button
              className={`btn primary${busy === 'create' ? ' busy' : ''}`}
              disabled={!newYearOk(newYear) || !!busy}
              aria-busy={busy === 'create'}
              onClick={() => {
                const n = Number(halfDigits(newYear))
                // 作っている間は窓を開いたまま、ボタンに「作成しています…」を出す。終わったら閉じて、
                // 前の年度のままの項目（題目・締切・お知らせなど）を知らせ、「年度の設定」（新年度の手順）を開く（できなかったときも閉じて、理由を知らせる）
                void run('create', newYearNotice(row.config, n), () => server.createYear(row.year, n), { nextYear: n }).then((ok) => {
                  setDialog(null)
                  if (!ok) return
                  void go('year', true)
                  // 作った年度の「新年度の準備」と知らせが見えるよう、上まで戻す（前は下の「この年度を削除」のあたりのままだった：先生の試し 2026-10-21）
                  requestAnimationFrame(() => document.querySelectorAll('.admin .content, .admin-main').forEach((el) => el.scrollTo({ top: 0 })))
                })
              }}
            >
              {busy === 'create' ? <Waiting text={WAIT_TEXT.create} /> : '作成する'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/**
 * 先生の画面（mockups/v43 案B の先生の画面）：左の見出しは「コースごとの設定」と「書き方のチェック」の2つだけ。
 * コースでは、お知らせとひな形を直す（右に、学生が最初に見る本文の組み立て）。
 * 保存はひな形・お知らせ・書き間違えやすい語だけを送る（ほかの設定はサーバー側でも変えられない）
 */
function TeacherView({
  startCheck,
  onProfile,
  state,
  row,
  draft,
  setDraft,
  changes,
  busy,
  slow,
  doneText,
  message,
  onMessage,
  onSelectYear,
  confirmLeave,
  onPending,
  confirmUnappliedWords,
  onSave,
}: {
  /** 点検表に直接入るリンク（?view=check）から開いた */
  startCheck: boolean
  /** 「氏名と担当コース」を開く */
  onProfile: () => void
  state: AdminState
  row: YearRow
  draft: YearConfig
  setDraft: (c: YearConfig) => void
  changes: Change[]
  busy: Busy | null
  slow: boolean
  doneText: string | null
  message: Notice | null
  /** 画面の上の知らせ（ひな形を反映した、など） */
  onMessage: (message: Notice | null) => void
  onSelectYear: (year: number) => void
  /** ほかの区切りに移ってよいか（まだ反映していない入力があれば確かめる） */
  confirmLeave: () => Promise<boolean>
  onPending: (message: string | null) => void
  /** words は、書き間違えやすい語を変えたときだけ（変えていなければ null） */
  /** 書き方のチェックで直している語を反映しないまま、保存してよいか */
  confirmUnappliedWords: (verb: '保存') => Promise<boolean>
  /** notices は、書き換えたコースのお知らせだけ（コースの ID → お知らせ）。permissions は、切り替えたコースの先生の許可だけ。subtitles は、切り替えたコースのサブタイトルを使うかだけ（使わないなら true）。frames は、切り替えたコースの図の枠だけ（つけるなら true）。joins は、切り替えたコースの大見出しを詰めるだけ（詰めてよいなら true）。marks は、切り替えたコースの直したところの色だけ（使うなら true）。sheets は、所属・点検表の順番・並べ方を変えたコースだけ */
  onSave: (templates: TemplateSet, words: WordCheck[] | null, notices: Record<string, string>, permissions: PermissionSet, subtitles: Record<string, boolean>, frames: Record<string, boolean>, joins: Record<string, boolean>, marks: Record<string, boolean>, sheets: SheetSettingSet) => void
}) {
  const [section, setSectionState] = useState<Section>(() => loadSection(TEACHER_SECTIONS))
  const [editing, setEditing] = useState<number | null>(null)
  /** 担当のコース（先生は、このコースだけを見る・直す：依頼者の判断 2026-11-09） */
  const mine = state.me?.courseId || undefined
  /** ひな形を作る画面（学生と同じ紙面。管理ページの上に重ねて開く：mockups/v44 案A）を開いているコース */
  const [templateScreen, setTemplateScreen] = useState<number | null>(null)
  /** ひな形を受け取ったときの短い知らせ（数秒で消える） */
  // 開いているコース（はじめは、この端末で最後に開いていたコース：useOpenCourse）
  const [openId, setOpenCourse] = useOpenCourse(draft.courses.filter((c) => !c.hidden && (!mine || c.id === mine)).map((c) => c.id))
  const [previewCourse, setPreviewCourse] = useState<string | null>(null)
  /** コースの設定の画面に入る（null：コースの一覧に戻る）。入ったコースを見本にも出す */
  const enterCourse = (id: string | null) => {
    setOpenCourse(id)
    if (id) setPreviewCourse(id)
    showFromTop()
  }
  const [showChanges, setShowChanges] = useState(false)
  /** 「？ 使い方」の欄を開いている */
  const [help, setHelp] = useState(false)
  const formWidth = useFormWidth()
  // スマホ：はじめに区切りの一覧を出し、押すと中身。「‹ 管理ページの一覧」で一覧へ戻る（mockups/v68 案C）
  const phone = usePhone()
  const [phoneList, showSection, backToList] = usePhoneList(startCheck && phone)
  const labels = changes.map((c) => c.label)
  const dirty = changes.length > 0
  const counts = countBySection(changes)
  const shown = draft.courses.filter((c) => !c.hidden && (!mine || c.id === mine))
  const shownCourse = shown.find((c) => c.id === (previewCourse ?? openId)) ?? shown[0]

  const ask = useConfirm()
  const go = async (s: Section) => {
    if (s === section) return true
    if (!(await confirmLeave())) return false
    setSectionState(s)
    saveSection(s)
    return true
  }

  /** スマホ：一覧で区切りを押した：その区切りを開いて、中身を出す（保存していない入力の確かめで、やめたら一覧のまま） */
  const openSection = async (s: Section) => {
    if (await go(s)) showSection()
  }
  const save = async () => {
    if (!(await confirmUnappliedWords('保存'))) return
    const templates: TemplateSet = {}
    draft.courses.forEach((c) => {
      const before = row.config.courses.find((x) => x.id === c.id)
      if (c.template && !same([c.template, c.abstractExample ?? ''], [before?.template, before?.abstractExample ?? ''])) {
        templates[c.id] = { template: c.template, abstractExample: c.abstractExample ?? '' }
      }
    })
    const words = draft.wordChecks && !same(draft.wordChecks, row.config.wordChecks) ? draft.wordChecks : null
    const notices: Record<string, string> = {}
    draft.courses.forEach((c) => {
      const before = row.config.courses.find((x) => x.id === c.id)
      if ((c.notice ?? '') !== (before?.notice ?? '')) notices[c.id] = c.notice ?? ''
    })
    // 先生の許可（先生も切り替えられる：依頼者の選択 2026-11-04）。切り替えたコースだけ送る
    const permissions: PermissionSet = {}
    draft.courses.forEach((c) => {
      if (courseChanged(row.config, draft, c.id, 'permission')) permissions[c.id] = { abstract: c.permission?.abstract === true, final: c.permission?.final === true }
    })
    // サブタイトルを使うか（先生も切り替えられる：依頼者の選択 2026-11-09）。切り替えたコースだけ送る
    const subtitles: Record<string, boolean> = {}
    draft.courses.forEach((c) => {
      if (courseChanged(row.config, draft, c.id, 'noSubtitle')) subtitles[c.id] = c.noSubtitle === true
    })
    // 図の枠（先生も切り替えられる：依頼者の選択 2026-12-09 mockups/v139）。切り替えたコースだけ送る
    const frames: Record<string, boolean> = {}
    draft.courses.forEach((c) => {
      if (courseChanged(row.config, draft, c.id, 'figureFrame')) frames[c.id] = c.figureFrame === true
    })
    // 大見出しを詰める（先生も切り替えられる：依頼者の選択 2026-12-10 mockups/v140）。切り替えたコースだけ送る
    const joins: Record<string, boolean> = {}
    draft.courses.forEach((c) => {
      if (courseChanged(row.config, draft, c.id, 'joinChapters')) joins[c.id] = c.joinChapters === true
    })
    // 直したところの色（先生も切り替えられる：依頼者の選択 2026-12-15 mockups/v144）。切り替えたコースだけ送る
    const marks: Record<string, boolean> = {}
    draft.courses.forEach((c) => {
      if (courseChanged(row.config, draft, c.id, 'changeMarks')) marks[c.id] = c.changeMarks === true
    })
    // 所属・点検表の順番・並べ方（先生も変えられる：依頼者の選択 2026-11-09 mockups/v119）。変えたコースだけ、3つまとめて送る
    const sheets: SheetSettingSet = {}
    draft.courses.forEach((c) => {
      if ((['groups', 'checkById', 'checkOneColumn', 'checkSplit'] as const).some((k) => courseChanged(row.config, draft, c.id, k))) {
        sheets[c.id] = { groups: c.groups ?? [], checkById: c.checkById === true, checkOneColumn: c.checkOneColumn === true, checkSplit: c.checkSplit ?? 0 }
      }
    })
    // 長すぎるお知らせは、送る前に知らせる（サーバーでも同じ言葉で断られる）
    const long = draft.courses.find((c) => c.id in notices && notices[c.id].length > LIMITS.notice)
    if (long) return onMessage({ kind: 'ng', text: `「${long.name}」のお知らせ${tooLong(LIMITS.notice, notices[long.id].length)}` })
    // 学生に届く年度（公開中・終了）は、何が変わるかを示して確かめる
    const text = saveConfirmText(row.status, row.year, changes.map(changeLine))
    if (text && !(await ask(text, { title: `${saveButtonLabel(row.status)}しますか？`, ok: saveButtonLabel(row.status) }))) return
    onSave(templates, words, notices, permissions, subtitles, frames, joins, marks, sheets)
  }
  const navItems: NavItem[] = [
    CHECK_NAV,
    { key: 'course', icon: AdminIcon.course, title: SECTION_TITLES.course, sub: 'お知らせ・ひな形', count: counts.course },
    { key: 'words', icon: AdminIcon.words, title: '書き方のチェック', sub: wordSummary(draft.wordChecks ?? DEFAULT_WORD_CHECKS), count: counts.words },
    TRIAL_NAV,
    FEEDBACK_NAV,
  ]
  const editingCourse = editing !== null ? draft.courses[editing] : undefined
  return (
    <div className={`admin${help ? ' help-on' : ''}${dirty ? ' has-bar' : ''}${phone && phoneList ? ' phone-list' : ''}`}>
      <HeaderBar
        state={state}
        row={row}
        teacher
        quiet={section === 'check'}
        help={help}
        onHelp={() => setHelp(!help)}
        onSelectYear={onSelectYear}
        busy={busy}
        slow={slow}
        doneText={doneText}
        changes={labels}
        onSave={save}
      />
      <main className="admin-main">
        <SideNav items={navItems} active={section} onSelect={phone ? (s) => void openSection(s) : go} user={state.user} teacher profile={profileLine(state, row.config)} onProfile={onProfile} />
        <Work
          formWidth={formWidth}
          locked={busy !== null}
          onBack={phone ? (section === 'course' && openId && !mine ? () => enterCourse(null) : backToList) : undefined}
          backLabel={section === 'course' && openId && !mine ? 'コースの一覧' : undefined}
          listShown={phone && phoneList}
          previewLabel="見本を見る（ひな形）"
          content={
            section === 'check' ? (
              <CheckSection key={row.year} year={row.year} config={row.config} courses={row.config.courses.filter((c) => !c.hidden && (!mine || c.id === mine))} me={state.me ?? null} adminUrl={state.adminUrl} admin={false} phone={phone} notices={message && <MessageBox message={message} />} />
            ) : section === 'course' ? (
                <CourseSection
                  draft={draft}
                  base={row.config}
                  teacher
                  only={mine}
                  openId={openId}
                  onOpen={enterCourse}
                  onFocusCourse={setPreviewCourse}
                  setCourse={(i, c) => setDraft({ ...draft, courses: draft.courses.map((x, j) => (j === i ? c : x)) })}
                  onOpenTemplate={setTemplateScreen}
                  onEditTemplate={setEditing}
                  notices={message && <MessageBox message={message} />}
                  checkSheets={checkSheetUrls(state, row.year)}
                />
              ) : section === 'words' ? (
                <WordsSection key={row.year} words={draft.wordChecks ?? DEFAULT_WORD_CHECKS} onChange={(wordChecks) => setDraft({ ...draft, wordChecks })} onPending={onPending} notices={message && <MessageBox message={message} />} />
              ) : section === 'feedback' ? (
                <FeedbackSection />
              ) : (
                <TrialSection config={publishedConfig(state, row)} />
              )
          }
          stage={
            section === 'course' && shownCourse ? (
              <>
                <div className="caption">
                  <b>見本</b>
                  <span>
                    学生が最初に見る本文<span className="nb">（{courseName(shownCourse)} コース）</span>
                  </span>
                </div>
                <Preview config={draft} courseId={shownCourse.id} template={shownCourse.template?.length ? shownCourse.template : standardTemplate(draft)} startAtBody />
              </>
            ) : null
          }
        />
      </main>
      {dirty && <DirtyBar changes={labels} row={row} teacher busy={busy} onSave={save} onShow={() => setShowChanges(true)} />}
      {help && <AdminHelp links={state.links} onClose={() => setHelp(false)} />}
      {showChanges && (
        <ChangesDialog
          changes={changes}
          onClose={() => setShowChanges(false)}
          onGo={(c) => {
            setShowChanges(false)
            if (c.section === 'course' || c.section === 'words') void go(c.section)
            if (c.courseId) setOpenCourse(c.courseId)
            focusField(c.target)
          }}
        />
      )}
      {templateScreen !== null && draft.courses[templateScreen] && (
        <TemplateOverlay
          course={draft.courses[templateScreen]}
          config={draft}
          status={row.status}
          onClose={() => setTemplateScreen(null)}
          onFallback={() => {
            setEditing(templateScreen)
            setTemplateScreen(null)
          }}
          onApply={(template, abstractExample) => {
            setDraft({ ...draft, courses: draft.courses.map((c, j) => (j === templateScreen ? { ...c, template, abstractExample } : c)) })
            setTemplateScreen(null)
            onMessage({ kind: 'ok', text: `${TEMPLATE_RECEIVED}。${deliveryNote(row.status, 'teacher')}` })
          }}
        />
      )}
      {editing !== null && editingCourse && (
        <TemplateEditor
          course={editingCourse}
          config={draft}
          footNote={templateFootNote(row.status)}
          onClose={() => setEditing(null)}
          onApply={(template, abstractExample) => {
            setDraft({ ...draft, courses: draft.courses.map((c, j) => (j === editing ? { ...c, template, abstractExample } : c)) })
            setEditing(null)
            onMessage({ kind: 'ok', text: `ひな形を反映しました。${deliveryNote(row.status, 'teacher')}` })
          }}
        />
      )}
    </div>
  )
}
