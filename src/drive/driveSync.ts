import { migrateReport } from '../model/migrate'
import { getImage, putImage, usedImageIds, type StoredImage } from '../model/storage'
import type { Report } from '../model/types'
import { deviceId, deviceName } from './device'
import { account, createFolder, DriveError, ensureFolder, findFile, findFolder, getFileState, listChildren, readFile, saveFile, signIn, signInReady, type DriveFile, type Token } from './driveApi'

/**
 * 原稿を Google ドライブにも保存する（mockups/v18 案3・v19 案A）。
 * - ツールを開いたら、まず大学のアカウントでログインする（ログインするまで書けない）
 * - ログインしたら、ドライブの最新の原稿を開く。この端末の原稿と食い違うときは、どちらで続けるかを学生に選んでもらう
 * - 書いているあいだは、今まで通りこの端末（ブラウザ）に保存し、書くのをやめて数秒後にドライブにも送る。写真は1枚ずつ、1回だけ送る
 * - Google の許可は約1時間で切れる。切れたら、もう一度ログインしてもらう（押すまでも、この端末には保存し続ける）
 * - パソコンでは、許可が切れる少し前に紙面などをクリックすると、そのときに許可を延ばす（Google の窓が一瞬出て閉じる。renewOnClick）。
 *   書き続けていれば「もう一度ログイン」はほとんど出ず、切れる前の10分ほどクリックしなかったときだけ出る
 *
 * ドライブには「卒業制作報告書」フォルダを作り、原稿（原稿.json）と「写真」フォルダ（写真1枚ずつ）を置く。
 * 書き出した PDF も、同じフォルダに1つ置く（提出用の名前。書き出すたびに新しくする。savePdf）。
 */

const LINK_KEY = 'sotsugyo-seisaku-report-drive'
const TOKEN_KEY = 'sotsugyo-seisaku-report-drive-token'
const KIND = 'sotsugyo-seisaku-report-drive'
const REPORT_NAME = '原稿.json'
const PHOTOS_FOLDER = '写真'
/** 書き出した PDF に付ける印（appProperties の kind）。次に書き出したときは、この印のファイルを新しくする */
const PDF_KIND = 'pdf'
/**
 * PDF を作ったときの文（pdf/pdfTexts.ts。直したところに色を付ける PDF の比べる元）のファイルの印と名前。原稿と同じフォルダに1つ置く
 * （原稿.json には入れない：pdf/pdfTexts.ts）
 */
const TEXTS_KIND = 'pdfTexts'
const TEXTS_NAME = 'PDFを作ったときの文（ツール用）.json'
/** ドライブの原稿を開くとき、写真を同時に受け取る数（downloadImages） */
const DOWNLOAD_PARALLEL = 4
/** 書くのをやめてから、ドライブに送るまで */
const SYNC_DELAY_MS = 5000
/** 送れなかった（電波がない・Google 側の問題）ときに、やり直すまで */
const RETRY_MS = 30000
/** 許可が切れる少し前から、切れたものとして扱う */
const EXPIRY_MARGIN_MS = 60000
/** パソコンで、許可の残りがこれより短くなったら、クリックしたときに延ばす */
export const RENEW_BEFORE_MS = 10 * 60_000
/** クリックで許可を延ばすのは、この間に1回まで（うまくいかなくても、何度も Google の窓を出さない） */
export const RENEW_INTERVAL_MS = 2 * 60_000

/**
 * クリックで許可を延ばせる端末か（パソコン）。
 * スマホ・タブレットでは Google の窓がタブの切り替えになり、書いている途中で画面が変わってしまうので、延ばさない（切れたら、今まで通り「もう一度ログイン」）
 */
export function canRenewOnClick(): boolean {
  return !/^(iPhone|iPad|Android)/.test(deviceName())
}

/** この端末とドライブのつながり（この端末のブラウザに覚えておく） */
interface Link {
  email: string
  folderId: string
  photosFolderId: string
  reportFileId?: string
  /** 最後に読み書きしたときの、ドライブの原稿の更新時刻 */
  remoteModified?: string
  /** そのときの、この端末の原稿の updatedAt（この端末の原稿が、それから変わったかを見る） */
  syncedUpdatedAt?: string
  /** 「このフォルダは消さないでください」を置いた（置いてあるのを見た）フォルダ（placeNote） */
  noteFolderId?: string
}

/** フォルダに置く、消さないでほしいことを書いたファイル（placeNote） */
const NOTE_NAME = 'このフォルダは消さないでください.txt'
const NOTE_TEXT = [
  'このフォルダは、卒業制作報告書 作成ツールが使っています。',
  '',
  '・「原稿.json」は、書いた原稿です。ほかのパソコンやスマホで続きを書くときに、ツールがここから読み込みます。',
  '・「写真」フォルダには、原稿に入れた写真が入っています。',
  '',
  'フォルダも、中のファイルも、消したり名前を変えたりしないでください。',
  '原稿.json は、開いて読むためのファイルではありません。原稿は、ツールを開いて見てください。',
  '書き出した PDF も、このフォルダに入ります。',
].join('\r\n')

/** ドライブの原稿 */
export interface RemoteCopy {
  fileId: string
  modifiedTime: string
  savedAt: string
  /** 保存した端末（例：iPhone・Safari） */
  device: string
  report: Report
}

/** ログインしたあと、どの原稿で始めるか */
export type Resolution =
  /** どこにも原稿がない（はじめて） */
  | { kind: 'new' }
  /** この端末の原稿で続ける（upload：ドライブに送る必要がある） */
  | { kind: 'local'; upload: boolean }
  /** ドライブの原稿を開く */
  | { kind: 'remote'; remote: RemoteCopy }
  /** この端末とドライブの両方で書いている。どちらで続けるかを選んでもらう */
  | { kind: 'conflict'; remote: RemoteCopy }
  /** この端末には、別のアカウントの原稿が残っている（unsynced：ドライブに送っていない変更がある） */
  | { kind: 'otherAccount'; previousEmail: string; unsynced: boolean }

export type DriveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: Date }
  | { kind: 'offline' }
  /** 許可が切れた。もう一度ログインしてもらう */
  | { kind: 'expired' }
  /** 別の端末が、この端末より後にドライブに保存した */
  | { kind: 'conflict' }
  | { kind: 'error'; message: string }

export interface DriveState {
  email: string | null
  status: DriveStatus
  /**
   * どの原稿で始めるかが決まって、ドライブへの保存を始めた（activate のあと）。ログインしただけ（ドライブの原稿と比べている途中・
   * どちらで続けるかを聞いている途中）は false。点検表に聞く・写しを送るのは、これが true になってから（app/useCheckStatus.ts。
   * 前は、ログインしてすぐ聞いていて、この端末に残っていた古い原稿を「ツールを開いたとき」の写しとして送ることがあった：2026-12-17）
   */
  started?: boolean
}

// ---- ブラウザに覚えておくもの（使えなくても動くようにする） ----

function readLink(): Link | null {
  try {
    return JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null')
  } catch {
    return null
  }
}

function writeLink(link: Link | null): void {
  try {
    if (link) localStorage.setItem(LINK_KEY, JSON.stringify(link))
    else localStorage.removeItem(LINK_KEY)
  } catch {
    // 覚えておけなくても、次に開いたときに確かめ直すだけ
  }
}

/** 許可（約1時間）は、このタブを閉じるまで覚えておく（ページを読み込み直しただけなら、ログインし直さなくてよい） */
function readSession(): (Token & { email: string }) | null {
  try {
    return JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null')
  } catch {
    return null
  }
}

function writeSession(value: (Token & { email: string }) | null): void {
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value))
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // 覚えておけなければ、読み込み直したときにログインし直す
  }
}

// ---- 原稿の中身 ----

const paragraphsOf = (report: Report) => [...report.body.flatMap((c) => c.blocks), ...report.abstract.paragraphs].filter((b) => b.type === 'paragraph')

/** 何か書いてある原稿か（新しく作っただけの原稿は、ドライブの原稿で置き換えてよい） */
export function hasContent(report: Report): boolean {
  const b = report.basicInfo
  if (b.studentId.trim() || b.name.trim() || b.subtitleInput.trim() || usedImageIds(report).length) return true
  return paragraphsOf(report).some((p) => p.content.some((n) => n.type === 'text' && n.text.trim()))
}

/** 原稿の大きさ（どちらの原稿で続けるかを選ぶときに見せる） */
export function summarize(report: Report): { chars: number; figures: number; photos: number } {
  const blocks = report.body.flatMap((c) => c.blocks)
  return {
    chars: blocks.reduce((n, b) => n + (b.type === 'paragraph' ? b.content.reduce((m, x) => m + (x.type === 'text' ? x.text.length : 0), 0) : 0), 0),
    figures: blocks.reduce((n, b) => n + (b.type === 'figureRow' ? b.figures.filter((f) => f.imageId).length : 0), 0),
    photos: report.workPhotos.reduce((n, p) => n + p.imageIds.filter(Boolean).length, 0),
  }
}

/** 項目の並び順によらない文字列（同じ中身かを比べる） */
const stable = (value: unknown) =>
  JSON.stringify(value, (_key, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x))

/** 更新時刻のほかが同じ原稿か（形式をそろえてから比べる。項目の並び順や、前の版の形式の違いでは「違う」としない） */
export const sameContent = (a: Report, b: Report) => stable({ ...migrateReport(a), updatedAt: '' }) === stable({ ...migrateReport(b), updatedAt: '' })

const asDriveError = (e: unknown) => (e instanceof DriveError ? e : new DriveError('unknown', 'ドライブでエラーが起きました', String(e)))

export class DriveSync {
  private clientId: string
  private token: Token | null = null
  private link: Link | null = readLink()
  private state: DriveState = { email: null, status: { kind: 'idle' } }
  private listeners = new Set<() => void>()
  /** ログインして、どの原稿で始めるかが決まったあと（それまでは送らない） */
  private active = false
  private timer: number | undefined
  private retryTimer: number | undefined
  /** まだドライブに送っていない原稿 */
  private pending: Report | null = null
  private running: Promise<void> | null = null
  /** ドライブにある写真（写真の ID → ファイル） */
  private photos = new Map<string, DriveFile>()
  /** 最後にクリックで許可を延ばそうとした時刻 */
  private lastRenew = -Infinity
  /** 許可を延ばしている途中（Google の窓の答えを待っている） */
  private renewing: Promise<boolean> | null = null
  /** 書き出した PDF を置き終えるまで（続けて書き出したときは、前のを置き終えてから置く） */
  private pdfQueue: Promise<unknown> = Promise.resolve()
  /** PDF を作ったときの文を置く順番待ち（updatePdfTexts。続けて作っても、ファイルが2つできないように） */
  private textsQueue: Promise<unknown> = Promise.resolve()
  /** ログインしてすぐ探し始めた「卒業制作報告書」フォルダ（resolve で使う。なければ null） */
  private rootSearch: { accessToken: string; found: Promise<string | null> } | null = null

  constructor(clientId: string) {
    this.clientId = clientId
    window.addEventListener('online', () => void this.flush())
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = () => this.state

  private set(patch: Partial<DriveState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private setStatus(status: DriveStatus): void {
    this.set({ status })
  }

  get tokenValid(): boolean {
    return !!this.token && this.token.expiresAt - EXPIRY_MARGIN_MS > Date.now()
  }

  /** 前回この端末（このタブ）でログインしたアカウント（ログインの窓に出す） */
  get previousEmail(): string | null {
    return this.state.email ?? this.link?.email ?? null
  }

  /** ドライブに送れていない変更があるか（許可切れ・電波なし・別の端末の保存を待っている、送っている途中など） */
  get unsent(): boolean {
    return this.active && !!this.link && (!!this.pending || !!this.running)
  }

  /** 最後にドライブに保存した（読み込んだ）時刻 */
  get lastSaved(): Date | null {
    return this.link?.remoteModified ? new Date(this.link.remoteModified) : null
  }

  /** このタブで前にログインした許可が、まだ使えるか（使えれば、ログインのボタンを押さずに始める） */
  restoreToken(): boolean {
    const saved = readSession()
    if (!saved || saved.expiresAt - EXPIRY_MARGIN_MS < Date.now()) return false
    this.token = { accessToken: saved.accessToken, expiresAt: saved.expiresAt }
    this.set({ email: saved.email })
    return true
  }

  /**
   * ログインする。Google の窓はボタンを押したときにしか開けないので、ボタンを押した処理の中から、待たずに呼ぶ。
   * 前にログインしたアカウントがあれば、そのアカウントで（窓が一瞬出て閉じるだけ）。
   */
  async login(options: { chooseAccount?: boolean } = {}): Promise<void> {
    // chooseAccount：「別のアカウントでログイン」。前のアカウントを使わず、アカウントを選ぶ画面を出す
    const hint = options.chooseAccount ? undefined : this.previousEmail
    const token = await signIn(this.clientId, hint ? { prompt: '', hint } : { prompt: 'select_account' })
    // はじめのログイン（まだ始めていない）なら、アカウントを聞くのと同時に、フォルダも探し始める（resolve で使う。
    // ドライブの返事を待つ回数を減らす：ログインのあとに時間がかかっていた。依頼者 2026-12-12）。探すだけで、作らない
    if (!this.active) {
      const found = findFolder(token)
      found.catch(() => {})
      this.rootSearch = { accessToken: token.accessToken, found }
    }
    const { email } = await account(token)
    if (this.active && this.link && email !== this.link.email) throw new DriveError('account', `最初と同じアカウント（${this.link.email}）でログインしてください`)
    this.token = token
    writeSession({ ...token, email })
    this.set({ email })
    if (this.active && this.state.status.kind === 'expired') {
      this.setStatus({ kind: 'idle' })
      void this.flush()
    }
  }

  /**
   * パソコンで、許可が切れる少し前（残り10分）にクリックしたとき：前と同じアカウントで、許可を延ばす（Google の窓が一瞬出て閉じる）。
   * Google の窓はクリックした処理の中でしか開けないので、クリックの処理の中から、待たずに呼ぶ。
   * 延ばさないときは null。延ばしたら true、うまくいかなかったら false になる Promise を返す。
   * うまくいかなくても（窓が止められた・閉じられた・電波がないなど）、何も出さない（切れたら、今まで通り「もう一度ログイン」の窓が出る）。
   * 別のアカウントの許可が返ってきたら、使わずに捨てる（知らないうちにアカウントを切り替えない）
   */
  renewOnClick(): Promise<boolean> | null {
    const email = this.state.email
    const token = this.token
    if (!this.active || !email || !token || !this.tokenValid || !navigator.onLine || !canRenewOnClick() || !signInReady()) return null
    const now = Date.now()
    if (token.expiresAt - now > RENEW_BEFORE_MS || now - this.lastRenew < RENEW_INTERVAL_MS) return null
    return this.renew(email)
  }

  /** 前と同じアカウントで、許可を延ばす（Google の窓が一瞬出て閉じる。クリックした処理の中から、待たずに呼ぶ） */
  private renew(email: string): Promise<boolean> {
    this.lastRenew = Date.now()
    const renewing = signIn(this.clientId, { prompt: '', hint: email })
      .then(async (renewed) => {
        if ((await account(renewed)).email !== email || this.state.email !== email || !this.active) return false
        this.token = renewed
        writeSession({ ...renewed, email })
        // 待っている間に切れて「もう一度ログイン」になっていたら、閉じる。送っていない変更があれば、すぐ送る
        if (this.state.status.kind === 'expired') this.setStatus({ kind: 'idle' })
        // 許可が変わったことを知らせる（PDF の控えを送るのを待っているときに送る。app/usePdfCopy.ts）
        else this.set({ email })
        if (this.pending) void this.flush()
        return true
      })
      .catch(() => false)
    this.renewing = renewing
    void renewing.finally(() => {
      if (this.renewing === renewing) this.renewing = null
    })
    return renewing
  }

  /**
   * 「PDF を保存する（作る）」を押したとき（押した処理の中から、待たずに呼ぶ）：PDF の控えを先生のフォルダに送るため、
   * 許可が切れている・残りが10分を切っていれば、前と同じアカウントで延ばしておく（パソコンだけ。Google の窓が一瞬出て閉じる）。
   * スマホでは延ばさない（Google の窓がタブの切り替えになるため。切れていたら、窓を閉じたあとに「もう一度ログイン」。noticeExpired）
   */
  renewForExport(): void {
    const email = this.state.email
    if (!this.active || !email || this.renewing || !navigator.onLine || !canRenewOnClick() || !signInReady()) return
    const now = Date.now()
    if ((this.tokenValid && this.token!.expiresAt - now > RENEW_BEFORE_MS) || now - this.lastRenew < RENEW_INTERVAL_MS) return
    void this.renew(email)
  }

  /** PDF の控えを送るときの許可（延ばしている途中なら、終わるのを待つ）。使える許可がなければ null */
  async copyToken(): Promise<Token | null> {
    if (this.renewing) await this.renewing
    return this.tokenValid ? this.token : null
  }

  /**
   * 書き出した PDF を、原稿と同じ「卒業制作報告書」フォルダにも置けるか（app/useDrivePdf.ts）。
   * ログインして使っていて、許可が使える（延ばしている途中も含む）・つながっているときだけ
   */
  get canSavePdf(): boolean {
    return this.active && !!this.link && !!this.state.email && (this.tokenValid || !!this.renewing) && navigator.onLine
  }

  /**
   * 書き出した PDF（name：提出用の名前。例：00ZZ0123_文化花子.pdf）を、原稿と同じ「卒業制作報告書」フォルダにも置く。
   * 前に置いた PDF（印 kind: pdf）があれば、その中身を新しくし、名前も今の名前にする（ドライブが前の版を残す。ファイルは1つのまま）。
   * 置けたら true。置けないとき（ログインしていない・許可が切れている・フォルダがゴミ箱に入っている）は、何もせずに false。
   * ログインの窓は出さない。ドライブのエラーは投げる（DriveError）。
   * 続けて書き出したときは、前のを置き終えてから置く（同じ PDF のファイルが2つできないように）
   */
  savePdf(pdf: Blob, name: string): Promise<boolean> {
    const run = this.pdfQueue.then(() => this.putPdf(pdf, name))
    this.pdfQueue = run.catch(() => false)
    return run
  }

  private async putPdf(pdf: Blob, name: string): Promise<boolean> {
    if (!this.canSavePdf) return false
    const token = await this.copyToken()
    const link = this.link
    if (!token || !link || !this.active) return false
    // フォルダがゴミ箱に入っていたら置かない（原稿を送るときに、フォルダを作り直す。checkFolders）
    if ((await getFileState(token, link.folderId)) === null) return false
    const [placed] = (await listChildren(token, link.folderId)).filter((f) => f.appProperties?.kind === PDF_KIND)
    const content = pdf.type === 'application/pdf' ? pdf : new Blob([pdf], { type: 'application/pdf' })
    await saveFile(token, { name, folderId: link.folderId, content, fileId: placed?.id, appProperties: { kind: PDF_KIND }, rename: true })
    return true
  }

  /**
   * PDF を作ったときの文（pdf/pdfTexts.ts）のファイルを新しくする。update：ドライブにある中身（なければ null）から、置く中身を作る
   * （ほかの端末で作った PDF の分と合わせるため）。置いた中身を返す。置けないとき（PDF を置けないときと同じ：canSavePdf）は null。
   * ログインの窓は出さない。ドライブのエラーは投げる（DriveError）
   */
  updatePdfTexts(update: (current: string | null) => string): Promise<string | null> {
    const run = this.textsQueue.then(() => this.putPdfTexts(update))
    this.textsQueue = run.catch(() => null)
    return run
  }

  /**
   * PDF を作ったときの文のファイルを読む（直したところに色を付ける PDF の、比べる元を選ぶとき。置いている途中なら、置き終えてから）。
   * ないとき・読めないとき（PDF を置けないときと同じ：canSavePdf）は null。ログインの窓は出さない。ドライブのエラーは投げる（DriveError）
   */
  readPdfTexts(): Promise<string | null> {
    const run = this.textsQueue.then(() => this.getPdfTexts())
    this.textsQueue = run.catch(() => null)
    return run
  }

  private async getPdfTexts(): Promise<string | null> {
    if (!this.canSavePdf) return null
    const token = await this.copyToken()
    const link = this.link
    if (!token || !link || !this.active) return null
    if ((await getFileState(token, link.folderId)) === null) return null
    const [placed] = (await listChildren(token, link.folderId)).filter((f) => f.appProperties?.kind === TEXTS_KIND)
    return placed ? await (await readFile(token, placed.id)).text() : null
  }

  private async putPdfTexts(update: (current: string | null) => string): Promise<string | null> {
    if (!this.canSavePdf) return null
    const token = await this.copyToken()
    const link = this.link
    if (!token || !link || !this.active) return null
    if ((await getFileState(token, link.folderId)) === null) return null
    const [placed] = (await listChildren(token, link.folderId)).filter((f) => f.appProperties?.kind === TEXTS_KIND)
    const current = placed ? await (await readFile(token, placed.id)).text() : null
    const next = update(current)
    const content = new Blob([next], { type: 'application/json' })
    await saveFile(token, { name: TEXTS_NAME, folderId: link.folderId, content, fileId: placed?.id, appProperties: { kind: TEXTS_KIND } })
    return next
  }

  /**
   * 許可が切れていたら、もう一度ログインしてもらう（「もう一度ログイン」の窓が出る）。
   * PDF の控えを、許可が切れていて送れずに待っているとき、PDF の窓を閉じたあとに呼ぶ（ログインし直すと送る）
   */
  noticeExpired(): void {
    if (this.active && this.state.email && !this.tokenValid && navigator.onLine && this.state.status.kind !== 'expired') this.expire()
  }

  private need(): Token {
    if (!this.tokenValid) throw new DriveError('expired', 'ログインの期限が切れました。もう一度ログインしてください')
    return this.token!
  }

  /** ログインしたあと：ドライブの原稿と、この端末の原稿（local）を比べて、どれで始めるかを決める */
  async resolve(local: Report | null): Promise<Resolution> {
    const token = this.need()
    const email = this.state.email ?? ''
    const search = this.rootSearch?.accessToken === token.accessToken ? this.rootSearch.found : null
    this.rootSearch = null
    if (this.link && this.link.email !== email) {
      return { kind: 'otherAccount', previousEmail: this.link.email, unsynced: !!local && local.updatedAt !== this.link.syncedUpdatedAt }
    }
    // 「卒業制作報告書」フォルダ（ログインしてすぐ探し始めていれば、その答え。探せていなければ、ここで探す）。なければ作る
    const found = search ? await search.catch(() => undefined) : undefined
    const existing = found === undefined ? await findFolder(token) : found
    const folderId = existing ?? (await createFolder(token))
    let photosFolderId: string
    let file: DriveFile | null
    if (existing) {
      // 写真のフォルダ（なければ作る）と原稿のファイルは、同時に探す
      ;[photosFolderId, file] = await Promise.all([ensureFolder(token, PHOTOS_FOLDER, folderId), findFile(token, folderId, REPORT_NAME)])
    } else {
      // 作ったばかりのフォルダは空：写真のフォルダは探さずに作り、原稿も探さない
      photosFolderId = await createFolder(token, PHOTOS_FOLDER, folderId)
      file = null
    }
    // フォルダが変わった（ドライブでゴミ箱に入れたなど）ら、前のつながりは使わない
    const keep = this.link?.folderId === folderId ? this.link : null
    this.link = { ...keep, email, folderId, photosFolderId }
    writeLink(this.link)
    return this.compare(local, { file, emptyPhotos: !existing })
  }

  /**
   * 「卒業制作報告書」フォルダに、消さないでほしいことを書いたファイルを置く（なければ。この端末で、そのフォルダについて一度だけ見る）。
   * 学生がフォルダや「原稿.json」を消すと、ほかの端末で続きを書けなくなるため（依頼者の判断 2026-11-03 の会議のあと）。置けなくても書くのは続ける
   */
  async placeNote(): Promise<void> {
    const link = this.link
    if (!link || !this.tokenValid || link.noteFolderId === link.folderId) return
    try {
      const token = this.need()
      if (!(await findFile(token, link.folderId, NOTE_NAME))) {
        await saveFile(token, { name: NOTE_NAME, content: new Blob([NOTE_TEXT], { type: 'text/plain' }), folderId: link.folderId, appProperties: { kind: 'note' } })
      }
      if (this.link?.folderId !== link.folderId) return
      this.link = { ...this.link, noteFolderId: link.folderId }
      writeLink(this.link)
    } catch {
      // 置けなかったら、次にログインしたときにまた置く
    }
  }

  /**
   * ドライブの最新の原稿と比べる（ログインしたとき・「読み込み直す」）。
   * found：resolve で探した原稿のファイル（なければ、ここで探す）。emptyPhotos：写真のフォルダを作ったばかり（空なので、一覧を聞かない）
   */
  async compare(local: Report | null, found?: { file: DriveFile | null; emptyPhotos?: boolean }): Promise<Resolution> {
    const token = this.need()
    const link = this.link!
    // 写真の一覧と、原稿のファイル（の中身）は、同時に聞く（前は1つずつ待っていた：依頼者 2026-12-12）。一覧は、比べる前に聞き終える
    if (found?.emptyPhotos) this.photos.clear()
    const listing = found?.emptyPhotos ? Promise.resolve() : this.loadPhotoList()
    listing.catch(() => {})
    const file = found ? found.file : await findFile(token, link.folderId, REPORT_NAME)
    if (!file) {
      await listing
      return local ? { kind: 'local', upload: true } : { kind: 'new' }
    }
    if (!local) {
      const [remote] = await Promise.all([this.readRemote(file), listing])
      return { kind: 'remote', remote }
    }
    await listing
    const sameFile = link.reportFileId === file.id
    // 最後にドライブに保存したのがこの端末なら（送れたのに返事が届かなかったなど）、別の端末の保存ではない
    const own = sameFile && file.appProperties?.writer === deviceId()
    if (own && file.modifiedTime !== link.remoteModified) {
      link.remoteModified = file.modifiedTime
      if (file.appProperties?.updatedAt === local.updatedAt) link.syncedUpdatedAt = local.updatedAt
      writeLink(link)
    }
    const localChanged = local.updatedAt !== link.syncedUpdatedAt
    // この端末の原稿が、最後にドライブに送った版より古い（この端末への保存だけが失敗していた）。古い方で上書きしない
    const sentUpdatedAt = own ? file.appProperties?.updatedAt : link.syncedUpdatedAt
    const localStale = !!sentUpdatedAt && local.updatedAt < sentUpdatedAt
    if (sameFile && file.modifiedTime === link.remoteModified && !localStale) return { kind: 'local', upload: localChanged || (await this.photosToSend(local)) }
    const remote = await this.readRemote(file)
    if (sameContent(local, remote.report)) {
      this.adopt(remote, local)
      return { kind: 'local', upload: await this.photosToSend(local) }
    }
    if ((sameFile && (!localChanged || localStale)) || !hasContent(local)) return { kind: 'remote', remote }
    return { kind: 'conflict', remote }
  }

  /** ドライブの最新の原稿（別の端末が保存したとき、どちらで続けるかを選ぶのに使う） */
  async fetchRemote(): Promise<RemoteCopy | null> {
    try {
      const file = await findFile(this.need(), this.link!.folderId, REPORT_NAME)
      if (!file) return null
      await this.loadPhotoList()
      return await this.readRemote(file)
    } catch (e) {
      // 許可が切れていたら、もう一度ログインしてもらう（ログインし直すと、送り直して、また確かめる）
      if (e instanceof DriveError && e.code === 'expired') this.expire()
      throw e
    }
  }

  /** 許可が切れた：もう一度ログインしてもらう */
  private expire(): void {
    this.token = null
    writeSession(null)
    this.setStatus({ kind: 'expired' })
  }

  private async readRemote(file: DriveFile): Promise<RemoteCopy> {
    let body: { kind?: string; savedAt?: string; device?: string; report?: unknown }
    try {
      body = JSON.parse(await (await readFile(this.need(), file.id)).text())
    } catch (e) {
      if (e instanceof DriveError) throw e
      body = {}
    }
    if (body?.kind !== KIND) throw new DriveError('format', 'ドライブの原稿のファイルを読み込めませんでした（壊れているか、別のファイルです）')
    return { fileId: file.id, modifiedTime: file.modifiedTime, savedAt: body.savedAt ?? file.modifiedTime, device: body.device ?? '', report: migrateReport(body.report) }
  }

  private async loadPhotoList(): Promise<void> {
    const files = await listChildren(this.need(), this.link!.photosFolderId)
    this.photos.clear()
    for (const file of files) {
      const id = file.appProperties?.imageId
      if (id && !this.photos.has(id)) this.photos.set(id, file)
    }
  }

  /** 原稿で使っている写真のうち、この端末にあってドライブにないもの（ドライブで写真をゴミ箱に入れたなど）があるか */
  private async photosToSend(report: Report): Promise<boolean> {
    for (const id of new Set(usedImageIds(report))) if (!this.photos.has(id) && (await getImage(id))) return true
    return false
  }

  /**
   * フォルダがゴミ箱に入っていたら（消えていたら）、入れ直すフォルダを用意する（ゴミ箱の中に保存し続けないように）。
   * 変わったら true
   */
  private async checkFolders(token: Token): Promise<boolean> {
    const link = this.link!
    let moved = false
    if ((await getFileState(token, link.folderId)) === null) {
      link.folderId = await ensureFolder(token)
      link.photosFolderId = await ensureFolder(token, PHOTOS_FOLDER, link.folderId)
      moved = true
    } else if ((await getFileState(token, link.photosFolderId)) === null) {
      link.photosFolderId = await ensureFolder(token, PHOTOS_FOLDER, link.folderId)
      moved = true
    }
    if (moved) {
      writeLink(link)
      await this.loadPhotoList()
    }
    return moved
  }

  /**
   * 原稿のファイルを新しく作る前に（はじめて送るとき・ドライブで原稿のファイルやフォルダをゴミ箱に入れたとき）、
   * ほかの端末がすでに作った原稿がないか確かめる。あれば、そのファイルに保存する先を合わせ、
   * force でなければ true（上書きせずに、どちらで続けるかを選んでもらう）
   */
  private async findExisting(token: Token, force: boolean): Promise<boolean> {
    const link = this.link!
    delete link.reportFileId
    delete link.remoteModified
    await this.checkFolders(token)
    const file = await findFile(token, link.folderId, REPORT_NAME)
    if (file) link.reportFileId = file.id
    // この端末が作った（作れたのに返事が届かなかった）ファイルなら、そのまま続けて保存する
    const own = file?.appProperties?.writer === deviceId()
    if (own) link.remoteModified = file.modifiedTime
    writeLink(link)
    return !!file && !force && !own
  }

  /** 原稿で使っている写真のうち、この端末にないものをドライブから読み込む */
  async downloadImages(report: Report, onProgress?: (done: number, total: number) => void): Promise<StoredImage[]> {
    const missing: string[] = []
    for (const id of new Set(usedImageIds(report))) if (this.photos.has(id) && !(await getImage(id))) missing.push(id)
    const images: StoredImage[] = []
    onProgress?.(0, missing.length)
    // DOWNLOAD_PARALLEL 枚ずつ同時に受け取る（前は1枚ずつで、写真の多い原稿を別の端末ではじめて開くと時間がかかっていた：依頼者 2026-12-12）。
    // 1枚でも受け取れなければ、次の写真は受け取り始めずに、うまくいかなかったことにする（今までどおり。受け取り中のものは、終わればこの端末に入れておく）
    let next = 0
    let done = 0
    let failed = false
    const worker = async () => {
      while (!failed && next < missing.length) {
        const i = next++
        const id = missing[i]
        const file = this.photos.get(id)!
        try {
          const blob = await readFile(this.need(), file.id)
          const image = {
            id,
            blob: blob.type.startsWith('image/') ? blob : new Blob([blob], { type: 'image/jpeg' }),
            widthPx: Number(file.appProperties?.widthPx) || 1,
            heightPx: Number(file.appProperties?.heightPx) || 1,
          }
          await putImage(image)
          images[i] = image
          // うまくいかなかったあとは知らせない（「うまくいかなかった」の画面を、受け取っている途中の画面で上書きしないように）
          if (!failed) onProgress?.(++done, missing.length)
        } catch (e) {
          failed = true
          throw e
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(DOWNLOAD_PARALLEL, missing.length) }, worker))
    return images
  }

  /** ドライブの原稿を開いたあと：この端末の原稿（current）は、ドライブの原稿と同じ */
  adopt(remote: RemoteCopy, current: Report): void {
    Object.assign(this.link!, { reportFileId: remote.fileId, remoteModified: remote.modifiedTime, syncedUpdatedAt: current.updatedAt })
    writeLink(this.link)
    this.pending = null
    this.setStatus({ kind: 'saved', at: new Date(remote.modifiedTime) })
  }

  /** 始める（ここから、原稿が変わるたびにドライブに送る）。upload：この端末の原稿（とドライブにない写真）を、すぐ送る */
  activate(upload?: Report): void {
    this.active = true
    if (!this.state.started) this.set({ started: true })
    if (this.state.status.kind === 'idle' && this.lastSaved) this.setStatus({ kind: 'saved', at: this.lastSaved })
    if (upload && this.link) {
      this.pending = upload
      clearTimeout(this.timer)
      this.timer = window.setTimeout(() => void this.flush(), 0)
    }
  }

  /** 原稿が変わった：書くのをやめて少したったら、ドライブに送る */
  schedule(report: Report, delay = SYNC_DELAY_MS): void {
    if (!this.active || !this.link || report.updatedAt === this.link.syncedUpdatedAt) return
    this.pending = report
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), delay)
  }

  /**
   * 「今すぐドライブに保存」：report（いまの原稿）を、待たずにドライブに送り、送り終えるまで待つ
   * （送っている途中なら、それが終わってから。送るものがなければ、すぐ終わる）。
   * 送れたかどうかは、終わったあとの保存のようす（getState().status）で分かる
   */
  async saveNow(report: Report): Promise<void> {
    if (this.active && this.link && report.updatedAt !== this.link.syncedUpdatedAt) this.pending = report
    await this.flush()
  }

  /** 送っていない変更を、すぐドライブに送る */
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    clearTimeout(this.retryTimer)
    while (this.running) await this.running
    const report = this.pending
    if (!report || !this.active) return
    this.pending = null
    this.running = this.upload(report)
    try {
      await this.running
    } finally {
      this.running = null
    }
  }

  /**
   * この端末の原稿で、ドライブの原稿を上書きする（どちらで続けるかを選んだとき）。
   * remote：選ばなかったドライブの原稿。そのファイルに上書きする（新しく作ると、原稿のファイルが2つになる）。
   * 選ぶ窓を出したあとに、別の端末がさらに保存していたら、上書きせずに、もう一度選んでもらう（その版を確かめずに消さないように）。
   * remote がない（ドライブに原稿がなかった）ときは、そのまま送る
   */
  async overwrite(report: Report, remote?: RemoteCopy): Promise<void> {
    clearTimeout(this.timer)
    while (this.running) await this.running
    if (remote && this.link) {
      // 選んだ時点のドライブの原稿を、見た版として覚えておく（すぐ送れなくても、つながってから同じ窓を出し直さない）
      Object.assign(this.link, { reportFileId: remote.fileId, remoteModified: remote.modifiedTime })
      writeLink(this.link)
    }
    this.pending = null
    this.running = this.upload(report, !remote)
    try {
      await this.running
    } finally {
      this.running = null
    }
  }

  /** 送れなかった原稿を、次に送るために残す（そのあとの変更があれば、そちらを残す） */
  private keep(report: Report): void {
    this.pending ??= report
  }

  private retryLater(): void {
    clearTimeout(this.retryTimer)
    this.retryTimer = window.setTimeout(() => void this.flush(), RETRY_MS)
  }

  private async upload(report: Report, force = false): Promise<void> {
    const link = this.link!
    // 電波がないときは、ログインもできないので先に見る（つながってから、許可が切れていればログインしてもらう）
    if (!navigator.onLine) {
      this.keep(report)
      this.setStatus({ kind: 'offline' })
      this.retryLater()
      return
    }
    if (!this.tokenValid) {
      this.keep(report)
      this.setStatus({ kind: 'expired' })
      return
    }
    this.setStatus({ kind: 'saving' })
    try {
      const token = this.token!
      /**
       * 別の端末が、この端末より後に保存していないか（していたら、上書きせずに、どちらで続けるかを選んでもらう）。
       * force：選ぶ窓で「この端末の原稿」を選んだあとなど、比べずに上書きする
       */
      const changedElsewhere = async () => {
        // はじめて送る・ドライブで原稿のファイルをゴミ箱に入れた：作る前に、ほかの端末が作った原稿がないか確かめる
        if (!link.reportFileId) return this.findExisting(token, force)
        const state = await getFileState(token, link.reportFileId)
        if (state === null) return this.findExisting(token, force)
        if (force || state.modifiedTime === link.remoteModified) return false
        // 最後に保存したのがこの端末（送れたのに返事が届かなかった）なら、別の端末の保存ではない
        if (state.appProperties?.writer === deviceId()) {
          link.remoteModified = state.modifiedTime
          return false
        }
        return true
      }
      if (await changedElsewhere()) {
        this.keep(report)
        this.setStatus({ kind: 'conflict' })
        return
      }
      const toSend: string[] = []
      for (const id of new Set(usedImageIds(report))) if (!this.photos.has(id)) toSend.push(id)
      // 写真を送る前に、写真のフォルダがゴミ箱に入っていないか確かめる
      if (toSend.length && (await this.checkFolders(token))) toSend.splice(0, toSend.length, ...toSend.filter((id) => !this.photos.has(id)))
      let sentPhotos = 0
      for (const id of toSend) {
        const image = await getImage(id)
        if (!image) continue
        const file = await saveFile(token, {
          name: `${id}.jpg`,
          folderId: link.photosFolderId,
          content: image.blob,
          appProperties: { imageId: id, widthPx: String(image.widthPx), heightPx: String(image.heightPx) },
        })
        this.photos.set(id, file)
        sentPhotos++
      }
      // 写真を送っているあいだに、別の端末が保存していないか（写真が多いと時間がかかるため、もう一度見る）
      if (sentPhotos && (await changedElsewhere())) {
        this.keep(report)
        this.setStatus({ kind: 'conflict' })
        return
      }
      const content = new Blob([JSON.stringify({ kind: KIND, savedAt: new Date().toISOString(), device: deviceName(), report })], { type: 'application/json' })
      // どの端末が、どの版を保存したかを付けておく（返事が届かなかったとき、自分の保存だと分かるように）
      const appProperties = { writer: deviceId(), updatedAt: report.updatedAt }
      const saved = await saveFile(token, { name: REPORT_NAME, folderId: link.folderId, content, fileId: link.reportFileId, appProperties })
      Object.assign(link, { reportFileId: saved.id, remoteModified: saved.modifiedTime, syncedUpdatedAt: report.updatedAt })
      writeLink(link)
      this.setStatus({ kind: 'saved', at: new Date() })
    } catch (e) {
      this.keep(report)
      const err = asDriveError(e)
      if (err.code === 'expired') this.expire()
      else if (err.code === 'network') {
        this.setStatus({ kind: 'offline' })
        this.retryLater()
      } else {
        this.setStatus({ kind: 'error', message: err.message })
        if (err.code === 'server' || err.code === 'rate' || err.code === 'unknown') this.retryLater()
      }
    }
  }

  /**
   * この端末から原稿を消す前に、ドライブに送り終える。送れたら true。
   * 写真もドライブにそろっているか確かめ直す（ドライブで写真をゴミ箱に入れていたら、送り直す。端末から消したあと、どこにも残らないように）
   */
  async finish(current: Report): Promise<boolean> {
    if (!this.link || !this.tokenValid) return false
    try {
      await this.checkFolders(this.token!)
      await this.loadPhotoList()
    } catch {
      return false
    }
    if (current.updatedAt !== this.link.syncedUpdatedAt || (await this.photosToSend(current))) {
      this.pending = current
      await this.flush()
    }
    return !!this.link && current.updatedAt === this.link.syncedUpdatedAt && !(await this.photosToSend(current))
  }

  /** この端末とドライブのつながりを忘れる（この端末から原稿を消したとき） */
  forget(): void {
    this.forgetLink()
    this.forgetToken()
  }

  forgetLink(): void {
    this.link = null
    this.active = false
    if (this.state.started) this.set({ started: false })
    writeLink(null)
  }

  /** 許可を忘れる（次に開いたときは、ログインから） */
  forgetToken(): void {
    this.token = null
    writeSession(null)
  }
}
