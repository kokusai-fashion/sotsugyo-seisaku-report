/**
 * 卒業制作報告書 作成ツール：年度設定の配信（Google Apps Script。単独のプロジェクト）
 *
 * 学生のツールが起動時に「公開中の年度設定」を読み込むための窓口（doGet）。
 * ウェブアプリとして公開する（実行するユーザー：自分、アクセス：全員）。
 * 返すのは公開中（または終了した年度）の設定だけで、準備中の年度や学生のデータは扱わない。
 *
 * 管理用スプレッドシートの ID は、ビルド時（scripts/build-gas.mjs）に SHEET_ID へ入る。
 * 入っていなければ「プロジェクトの設定 → スクリプト プロパティ」の SHEET_ID を使う。
 * 最初に1回だけ authorize を実行して、スプレッドシートを読む権限を承認する。
 *
 * もう1つの窓口（doPost）：学生が「PDFを書き出す」で作った PDF の控えを、先生のドライブのフォルダに置く。
 * - フォルダは、先生が決めたもの（学生からは見えない）。ID はビルド時に gas/pdf-folder.local.json から PDF_FOLDER_ID へ入る
 *   （git には入れない。入っていなければスクリプト プロパティの PDF_FOLDER_ID）。未設定なら、何もせずに「未設定」と返す
 * - 送った人は、学生のツールのログインの許可（アクセストークン）を Google に確かめる（このツールの OAuth クライアント・大学のアカウント・確かめ済みのアドレス）。
 *   学生のアカウント（@ より前が学籍番号の形）なら、表紙の学籍番号と同じであること。教職員のアカウントも、見本の原稿で試せるように通す
 * - フォルダの中に、年度のフォルダ（「2026年度」）、その中にコースごとのフォルダを作り（なければ。依頼者 2026-11-05）、学生ごとに1つのファイルを置く。送るたびに中身を新しい版にする（前の版はドライブに残る）
 * - ファイル名は提出の決まりと同じ「学籍番号_氏名（空白を詰める）.pdf」（例：00ZZ0123_文化花子.pdf。学生が書き出す PDF と同じ名前）。
 *   教職員が試しに送った控えは、頭に「試し_」を付ける。ファイルの説明に、送った人のアドレスを書く
 * OAuth クライアント ID と大学のドメインも、ビルド時（.env の VITE_GOOGLE_CLIENT_ID・VITE_GOOGLE_DOMAIN）に入る
 * （入っていなければスクリプト プロパティの GOOGLE_CLIENT_ID・GOOGLE_DOMAIN）。
 * PDF の控えには、ドライブ（高度なサービス Drive API v3）と外部への接続の権限がいる。デプロイしたあと、エディタで1回だけ authorizePdfCopy を実行して承認する。
 *
 * doPost のほかの窓口（mockups/v85）：
 * - feedback：学生の「困ったこと・おかしいことを知らせる」。シート「届いた声」に残し、受付番号と鍵を返す（管理者へのメールは、管理ページの notifyNewFeedback が10分ごとに送る）
 * - feedbackStatus：送った声の状態（鍵が合うものだけ。学生のツールが開いたときに問い合わせる）
 * - errorLog：ツールの中で起きたエラー（シート「エラーの記録」。原稿の文は届かない）
 * この窓口はメールを送らない（新しい許可が要らない。許可を足すと、承認するまで学生のツールへの配信が止まるおそれがあるため）。
 *
 * 先生の許可の仕組み（点検表。docs/設計_許可の仕組み.md。依頼者の選択 2026-11-04）の窓口も doPost：
 * - register：学生がコースと氏名（姓・名・セイ・メイ）を入れた・変えた。管理用スプレッドシートのシート「学生の名簿」に入れる・直す
 * - checkStatus：コースの許可の切り替え（年度の設定）と、点検表の自分の行（回ごとの予定・済み、抄録許可・最終提出可）を返す
 * - touchAfterFinal：最終提出可のあとに原稿を書き換えた。名簿の「書き換え日時」と、点検表の「知らせ」に書く
 * - pdfCopy（前からある）：名簿にも、PDF の ID と日時と、残っていたエラーを書く
 * - pdfErrors：エラーの分からない前の PDF の、残っていたエラー（そのあと原稿を変えていないとき、ツールがあとから送る。依頼者の選択 2026-12-07）
 * - draftCopy：原稿の写しのない学生（2026-12-08 より前に PDF を作った）の、今の原稿の写し（ツールが開いたときに1回送る。依頼者の選択 2026-12-08）
 * - myDraft：自分の原稿の写しを返す（直したところに色を付ける PDF の比べる元。文を覚え始める前の PDF＝前回の提出と比べるため。依頼者 2026-12-15）
 * どれも pdfCopy と同じログインの確かめ（学生のアカウントは、学籍番号がアカウントと同じであること）。
 * 教職員のアカウントで試したときは、学生の行を書き換えないよう「staff:アドレス」の行にする（点検表には載らない：依頼者の選択 2026-11-09。checkStatus は staff: true・許可を使わない形で返す）。
 * 点検表（コースごとのスプレッドシート）は、管理ページの仕掛け（gas/admin-project の syncCheckSheets）が名簿から作る。
 * ここでは読むのと、「知らせ」と「氏名」の1つのセルを書くだけ（ツールが書く列は守られていて、書けるのはデプロイした人だけ。
 * 管理ページと同じ人がデプロイすること）。権限は今のまま（スプレッドシート・ドライブ・外部への接続）。新しい権限は足さない。
 * 点検表の行は、見える「氏名」が名簿の氏名と同じで「並びが崩れています」でないときだけ、その学生のものとみなす（ずれた行の許可は渡さない）
 * このファイルは app/gas/api-project/Code.js が元。
 */

const SHEET_ID = /*SHEET_ID*/ ''
/** 書き出した PDF の控えを置く、先生のドライブのフォルダ（ビルド時に gas/pdf-folder.local.json から入る） */
const PDF_FOLDER_ID = /*PDF_FOLDER_ID*/ ''
/** 学生のツールのログインの登録（OAuth クライアント ID。ビルド時に .env から入る） */
const CLIENT_ID = /*CLIENT_ID*/ ''
/** 大学のアカウントのドメイン（ビルド時に .env から入る） */
const DOMAIN = /*DOMAIN*/ ''

/** PDF の控えの大きさの上限（40MB。ふつうは数 MB） */
const PDF_MAX_BYTES = 40 * 1024 * 1024
/** 上限の PDF を base64 にしたときの文字数 */
const PDF_MAX_BASE64 = Math.ceil(PDF_MAX_BYTES / 3) * 4
/**
 * 原稿の写し（学生のツールの src/drive/draftCopy.ts の JSON。写真は大きさだけ）の文字数の上限（ツールの DRAFT_COPY_MAX_CHARS と同じ。ふつうは数十 KB）。
 * 先生が管理ページの点検表の「原稿」から、学生の原稿を見るだけで開く（依頼者の選択 2026-12-08 mockups/v137）
 */
const DRAFT_MAX_CHARS = 3000000
/** 原稿の写しを置くフォルダ（PDF の控えのフォルダの、年度のフォルダの中。学生ごとに1つのファイル） */
const DRAFT_FOLDER = '原稿の写し（ツール用）'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
/** 学籍番号の形（学生用ツールの src/model/account.ts と同じ。年度の設定で形式を決めていれば、そちらを使う） */
const DEFAULT_STUDENT_ID = /^\d{2}[A-Z]{2,3}\d{3,4}$/

function sheetId_() {
  const id = SHEET_ID || PropertiesService.getScriptProperties().getProperty('SHEET_ID')
  if (!id) throw new Error('SHEET_ID が設定されていません')
  return id
}

/** ビルド時に入った値。入っていなければスクリプト プロパティ（key）の値 */
function setting_(value, key) {
  return value || PropertiesService.getScriptProperties().getProperty(key) || ''
}

/**
 * PDF の控えのもとのフォルダの ID：管理ページの「詳細設定」で決めたもの（管理用スプレッドシートのシート「設定」の「PDF の控えのフォルダ」。
 * 依頼者の選択 2026-11-05 mockups/v112 案A）。なければ、ビルド時に入った値・スクリプト プロパティ PDF_FOLDER_ID
 */
function pdfRootId_() {
  try {
    const sheet = SpreadsheetApp.openById(sheetId_()).getSheetByName('設定')
    const row = sheet ? sheet.getDataRange().getValues().slice(1).find((r) => String(r[0]) === 'PDF の控えのフォルダ') : null
    const id = row ? String(row[1] || '').trim() : ''
    if (id) return id
  } catch (err) {
    console.error('設定のシートを読めませんでした：' + String(err && err.message ? err.message : err))
  }
  return setting_(PDF_FOLDER_ID, 'PDF_FOLDER_ID')
}

/** 最初に1回だけ実行して、スプレッドシートを読む権限を承認する */
function authorize() {
  Logger.log('読み込めました：' + SpreadsheetApp.openById(sheetId_()).getName())
}

/**
 * PDF の控えの窓口を加えたあと、デプロイしてから、エディタで1回だけ実行して承認する
 * （スプレッドシート・ドライブ・外部への接続の権限をまとめて。authorize の代わりにもなる）。
 * 「PDF の控えを置くフォルダ：（フォルダの名前）」と出れば、準備できている
 */
function authorizePdfCopy() {
  authorize()
  // 外部への接続（ログインの確かめに使う）の権限を承認するため、1回つないでみる（答えは使わない）
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=authorize-check', { muteHttpExceptions: true })
  const folderId = pdfRootId_()
  if (!folderId) {
    Logger.log('PDF の控えを置くフォルダは未設定です（gas/pdf-folder.local.json に書いて配り直すか、スクリプト プロパティ PDF_FOLDER_ID に入れる）')
    return
  }
  const folder = Drive.Files.get(folderId, { fields: 'id,name,mimeType', supportsAllDrives: true })
  if (folder.mimeType !== FOLDER_MIME) throw new Error('PDF_FOLDER_ID がフォルダではありません')
  Logger.log('PDF の控えを置くフォルダ：' + folder.name)
}

function doGet(e) {
  const year = e && e.parameter ? e.parameter.year : undefined
  let body
  try {
    // 年度の指定は、西暦4桁の数字だけ（それ以外は、シートも控えも読まずに断る）
    body = year !== undefined && !/^\d{4}$/.test(String(year)) ? { ok: false, error: '年度の指定が正しくありません' } : readConfig_(year)
  } catch (err) {
    body = { ok: false, error: String(err && err.message ? err.message : err) }
  }
  return json_(body)
}

function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON)
}

function readConfig_(year) {
  const cache = CacheService.getScriptCache()
  const key = 'config:' + (year || 'published')
  const cached = cache.get(key)
  if (cached) return JSON.parse(cached)

  const rows = SpreadsheetApp.openById(sheetId_()).getSheetByName('年度設定').getDataRange().getValues().slice(1)
  const row = year ? rows.find((r) => String(r[0]) === String(year) && r[1] !== '準備中') : rows.find((r) => r[1] === '公開中')
  const body = row ? bodyOf_(row) : { ok: false, error: '公開中の年度設定がありません' }
  // 学生が一斉に開いても負担にならないよう、1分だけ控えておく（管理ページで公開した内容は1分以内に反映される）。
  // 行が壊れているときの返事も控える（学生のツールは、前に読み込んだ設定か同梱の初期値で動く）
  cache.put(key, JSON.stringify(body), 60)
  return body
}

/** 年度設定の行から返事を作る。設定の JSON が書き損じで読めなければ ok: false（更新日時が読めないだけなら、設定は返す） */
function bodyOf_(row) {
  let config = null
  try {
    config = JSON.parse(row[2])
  } catch (e) {
    config = null
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return { ok: false, error: Number(row[0]) + '年度の設定が壊れていて読めません。管理者に知らせてください' }
  const date = new Date(row[3])
  return { ok: true, year: Number(row[0]), config: config, updatedAt: isNaN(date.getTime()) ? null : date.toISOString() }
}

// ---- 書き出した PDF の控え（doPost） ----

/**
 * 学生のツールから届く（JSON を text/plain で送る。ブラウザの事前の問い合わせが要らない形）：
 * { action: 'pdfCopy', token, year, courseId, studentId, name, pdf（base64） }
 * 答え：{ ok: true } ／ { ok: false, error }（学生の画面には出さない。ツールは開発ツールのコンソールにだけ書く）
 */
function doPost(e) {
  let body
  let request = {}
  try {
    request = parseRequest_(e)
    if (request.tooLarge) body = { ok: false, error: 'PDF が大きすぎます（40MB まで）' }
    else if (request.action === 'pdfCopy') body = pdfCopy_(request)
    else if (request.action === 'feedback') body = feedback_(request)
    else if (request.action === 'feedbackStatus') body = feedbackStatus_(request)
    else if (request.action === 'errorLog') body = errorLog_(request)
    else if (request.action === 'register') body = register_(request)
    else if (request.action === 'checkStatus') body = checkStatus_(request)
    else if (request.action === 'touchAfterFinal') body = touchAfterFinal_(request)
    else if (request.action === 'pdfErrors') body = pdfErrors_(request)
    else if (request.action === 'draftCopy') body = draftCopy_(request)
    else if (request.action === 'myDraft') body = myDraft_(request)
    else body = { ok: false, error: '知らない操作です' }
  } catch (err) {
    // ドライブなどの思いがけないエラー：くわしいこと（フォルダの ID など）は返さず、ここの記録にだけ残す
    const roster = ['register', 'checkStatus', 'touchAfterFinal', 'pdfErrors', 'draftCopy', 'myDraft'].indexOf(request && request.action) >= 0
    console.error((roster ? '名簿・点検表を読み書きできませんでした：' : 'PDF の控えを保存できませんでした：') + String(err && err.message ? err.message : err))
    body = { ok: false, error: roster ? '名簿・点検表を読み書きできませんでした（スプレッドシートのエラー）' : 'PDF の控えを保存できませんでした（ドライブのエラー）' }
  }
  if (!body.ok) console.warn('PDF の控え：' + body.error)
  return json_(body)
}

/** 届いた中身（JSON）。読めなければ空。大きすぎれば、読まずに tooLarge */
function parseRequest_(e) {
  const text = e && e.postData ? String(e.postData.contents || '') : ''
  if (text.length > PDF_MAX_BASE64 + DRAFT_MAX_CHARS + 100000) return { tooLarge: true }
  try {
    const request = JSON.parse(text)
    return request && typeof request === 'object' && !Array.isArray(request) ? request : {}
  } catch (err) {
    return {}
  }
}

/** PDF の控えを置く。断るときは { ok: false, error }（ドライブなどの思いがけないエラーは投げる） */
function pdfCopy_(request) {
  const folderId = pdfRootId_()
  if (!folderId) return { ok: false, error: 'PDF の控えを置くフォルダが未設定' }
  const clientId = setting_(CLIENT_ID, 'GOOGLE_CLIENT_ID')
  const domain = setting_(DOMAIN, 'GOOGLE_DOMAIN').toLowerCase()
  if (!clientId || !domain) return { ok: false, error: 'ログインを確かめる設定（クライアント ID・ドメイン）が未設定' }

  // 形を確かめる（文字の長さにも上限を付ける）
  const text = (value, max) => (value === undefined || value === null ? '' : typeof value === 'string' && value.length <= max ? value : null)
  const token = text(request.token, 4096)
  const year = String(request.year)
  const courseId = text(request.courseId, 100)
  const studentId = text(request.studentId, 40)
  const name = text(request.name, 100)
  const pdf = request.pdf
  if (!token || !/^\d{4}$/.test(year) || courseId === null || studentId === null || name === null || typeof pdf !== 'string') {
    return { ok: false, error: '送られた内容の形が正しくありません' }
  }
  if (pdf.length > PDF_MAX_BASE64) return { ok: false, error: 'PDF が大きすぎます（40MB まで）' }
  // 中身が PDF か（base64 の文字だけで、先頭が %PDF。先頭だけ読んで、Google に確かめる前に断る）
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(pdf) || !isPdf_(decode_(pdf.slice(0, 8)))) return { ok: false, error: '送られたファイルが PDF ではありません' }

  // 送った人（ログインの許可を Google に確かめる）
  const sender = verifySender_(token, clientId, domain)
  if (!sender.ok) return sender
  const email = sender.email

  // 学生のアカウントなら、表紙の学籍番号と同じであること（教職員のアカウントは、見本の原稿で試せるように通す）
  const yearConfig = readConfig_(year)
  const config = yearConfig && yearConfig.ok ? yearConfig.config : null
  const accountId = studentIdOf_(email, config ? config.studentIdPattern : null)
  const coverId = studentId.trim().toUpperCase()
  if (accountId && coverId && coverId !== accountId) return { ok: false, error: '表紙の学籍番号が、ログインしたアカウントと違います' }

  // 中身の全体を読む
  const bytes = decode_(pdf)
  if (!isPdf_(bytes)) return { ok: false, error: '送られたファイルが PDF ではありません' }
  if (bytes.length > PDF_MAX_BYTES) return { ok: false, error: 'PDF が大きすぎます（40MB まで）' }

  const courses = config && Array.isArray(config.courses) ? config.courses : []
  const course = courseId ? courses.find((c) => c && c.id === courseId) : null
  const courseName = cleanName_(course && course.name, 80) || 'コース未設定'
  // 教職員のアカウント（学籍番号の形でない）は「試し_」を付ける（学生のファイルと見分けられるように）
  const fileName = pdfFileName_(accountId || coverId, name, config && config.reportName, !accountId)
  // 学生ごとに1つのファイル（年度と学籍番号。教職員はアドレスごと。学生のファイルを上書きしないように）
  const key = year + ':' + (accountId || 'staff:' + email)
  const description = '卒業制作報告書ツールから送られた PDF\n送った人：' + email + '\n送った日時：' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm')
  const fileId = savePdf_(folderId, year, courseName, fileName, key, Utilities.newBlob(bytes, 'application/pdf', fileName), description)
  // 原稿の写し（前の版のツールは送らない。置けなくても、PDF の控えは置けているので続ける）
  let draftId = ''
  if (request.draft !== undefined) {
    try {
      draftId = validDraft_(request.draft) ? saveDraft_(folderId, year, draftFileName_(fileName), key, request.draft, draftDescription_('PDF を作ったとき', email)) : ''
      if (!draftId) console.warn('原稿の写しの形が正しくないので、置きませんでした')
    } catch (err) {
      console.error('原稿の写しを置けませんでした：' + String(err && err.message ? err.message : err))
    }
  }
  // 学生の名簿にも、最後に送った PDF の控えを書く（点検表の「最新 PDF」。docs/設計_許可の仕組み.md）。
  // 名簿に書けなくても、PDF の控えは置けているので ok を返す（くわしいことは、ここの記録にだけ）
  try {
    notePdfInRoster_(year, accountId || 'staff:' + email, !accountId, course ? course.id : '', name, fileId, pdfErrorsText_(request), draftId)
  } catch (err) {
    console.error('名簿に PDF の控えを書けませんでした：' + String(err && err.message ? err.message : err))
  }
  return { ok: true }
}

/**
 * ログインの許可（アクセストークン）を Google に確かめる：このツールの OAuth クライアントのもので、
 * アドレスが確かめ済みの、大学のアカウントであること。トークンは確かめに使うだけで、保存も記録もしない
 */
function verifySender_(token, clientId, domain) {
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token), { muteHttpExceptions: true })
  if (res.getResponseCode() !== 200) return { ok: false, error: 'ログインを確かめられませんでした（期限切れなど）' }
  let info = null
  try {
    info = JSON.parse(res.getContentText())
  } catch (err) {
    info = null
  }
  if (!info || typeof info !== 'object') return { ok: false, error: 'ログインを確かめられませんでした' }
  if (info.aud !== clientId || (info.azp !== undefined && info.azp !== clientId)) return { ok: false, error: 'このツールのログインではありません' }
  if (info.expires_in !== undefined && !(Number(info.expires_in) > 0)) return { ok: false, error: 'ログインの期限が切れています' }
  if (String(info.email_verified) !== 'true') return { ok: false, error: 'アドレスが確かめられていないアカウントです' }
  const email = String(info.email || '').toLowerCase()
  if (!email || email.slice(-(domain.length + 1)) !== '@' + domain) return { ok: false, error: '大学のアカウントではありません' }
  return { ok: true, email: email }
}

/** base64 の文字を読む（読めなければ null） */
function decode_(base64) {
  try {
    return Utilities.base64Decode(base64)
  } catch (err) {
    return null
  }
}

/** PDF の先頭（%PDF）か */
function isPdf_(bytes) {
  return !!bytes && bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
}

/** 学生のアドレス（wu学籍番号@…）なら、@ より前を大文字にした学籍番号（先頭の WU は除く）。学籍番号の形でなければ（教職員のアカウント）null（src/model/account.ts と同じ） */
function studentIdOf_(email, pattern) {
  const local = String(email || '').split('@')[0].trim().toUpperCase()
  if (!local) return null
  let re = DEFAULT_STUDENT_ID
  try {
    if (pattern) re = new RegExp(pattern)
  } catch (err) {
    re = DEFAULT_STUDENT_ID
  }
  const withoutWu = local.replace(/^WU/, '')
  if (withoutWu !== local && re.test(withoutWu)) return withoutWu
  return re.test(local) ? local : null
}

/** ファイル名・フォルダ名に使えない文字（/ \ : * ? " < > | と制御文字）を除き、長さを切る */
function cleanName_(value, max) {
  // 制御文字も除く（わざと入れている）
  // oxlint-disable-next-line no-control-regex
  const unusable = /[\u0000-\u001f\u007f\\/:*?"<>|]/g
  return String(value || '')
    .replace(unusable, '')
    .trim()
    .slice(0, max)
}

/**
 * 控えのファイル名：提出の決まり「学籍番号_氏名.pdf」（例：00ZZ0123_文化花子.pdf。学生用ツールの src/model/fileName.ts の submissionTitle と同じ形）。
 * 氏名の空白は詰める。空の部分は付けない。両方とも空なら、報告書の名前（年度の設定の reportName。読めなければ「卒業制作報告書」）。
 * staff：教職員が試しに送った控え。学生のファイルと見分けられるよう、頭に「試し_」を付ける（例：試し_00ZZ0123_見本花子.pdf）
 */
function pdfFileName_(studentId, name, reportName, staff) {
  const title = [cleanName_(studentId, 40), cleanName_(String(name || '').replace(/[\s　]/g, ''), 50)].filter(Boolean).join('_') || cleanName_(reportName, 80) || '卒業制作報告書'
  return (staff ? '試し_' : '') + title + '.pdf'
}

/** ドライブの検索の条件に入れる文字（' と \ をエスケープする） */
function q_(value) {
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
}

function listFiles_(q) {
  const res = Drive.Files.list({ q: q, fields: 'files(id,name,parents)', pageSize: 100, supportsAllDrives: true, includeItemsFromAllDrives: true })
  return (res && res.files) || []
}

/** 年度のフォルダの名前（PDF の控えのフォルダの中に、年度 → コースの順にフォルダを作る：依頼者 2026-11-05。管理ページの点検表も同じ） */
function yearFolderName_(year) {
  return String(year) + '年度'
}

/** フォルダ（rootId）の中の、name のフォルダ（なければ作る） */
function folderIn_(rootId, name) {
  const find = () => listFiles_('name = ' + q_(name) + ' and ' + q_(rootId) + ' in parents and mimeType = ' + q_(FOLDER_MIME) + ' and trashed = false')[0]
  const found = find()
  if (found) return found.id
  // 同じコースの学生が同時に送っても、同じ名前のフォルダが2つできないよう、鍵をかけてから確かめ直して作る
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    const again = find()
    if (again) return again.id
    return Drive.Files.create({ name: name, mimeType: FOLDER_MIME, parents: [rootId] }, null, { supportsAllDrives: true, fields: 'id' }).id
  } finally {
    lock.releaseLock()
  }
}

/**
 * 控えを置く。前に送ったこの学生のファイル（印 reportKey。どのコースのフォルダにあっても。なければ同じ名前のファイル）があれば、
 * その中身を新しい版にする（ドライブが前の版を残す。名前・置き場所も今のものにする）。なければ、コースのフォルダに作る
 */
function savePdf_(rootId, year, courseName, fileName, key, blob, description) {
  const root = Drive.Files.get(rootId, { fields: 'id,mimeType,trashed', supportsAllDrives: true })
  if (!root || root.mimeType !== FOLDER_MIME || root.trashed) throw new Error('PDF の控えを置くフォルダが見つかりません')
  // 年度のフォルダの中の、コースのフォルダ（前に送ったファイルは、同じ年度のどのコースのフォルダにあっても探す）
  const yearId = folderIn_(rootId, yearFolderName_(year))
  const courseId = folderIn_(yearId, courseName)
  const folders = listFiles_(q_(yearId) + ' in parents and mimeType = ' + q_(FOLDER_MIME) + ' and trashed = false').map((f) => f.id)
  if (folders.indexOf(courseId) < 0) folders.push(courseId)
  const inFolders = '(' + folders.map((id) => q_(id) + ' in parents').join(' or ') + ')'
  const file =
    listFiles_(inFolders + ' and appProperties has { key=' + q_('reportKey') + ' and value=' + q_(key) + ' } and trashed = false')[0] ||
    listFiles_('name = ' + q_(fileName) + ' and ' + q_(courseId) + ' in parents and trashed = false')[0] ||
    null
  const resource = { name: fileName, description: description, appProperties: { reportKey: key } }
  if (file) {
    const options = { supportsAllDrives: true, fields: 'id' }
    const parents = file.parents || []
    if (parents.indexOf(courseId) < 0) {
      options.addParents = courseId
      if (parents.length) options.removeParents = parents.join(',')
    }
    Drive.Files.update(resource, file.id, blob, options)
    return file.id
  }
  resource.parents = [courseId]
  resource.mimeType = 'application/pdf'
  return Drive.Files.create(resource, blob, { supportsAllDrives: true, fields: 'id' }).id
}

/** 原稿の写しの形か（JSON の文字で、上限以内。形の版と原稿がある。中身は、見るときにツールが確かめ直す） */
function validDraft_(text) {
  if (typeof text !== 'string' || !text || text.length > DRAFT_MAX_CHARS) return false
  try {
    const value = JSON.parse(text)
    return !!value && typeof value === 'object' && value.v === 1 && !!value.report && typeof value.report === 'object' && Array.isArray(value.report.body)
  } catch (err) {
    return false
  }
}

/** 原稿の写しのファイル名（PDF の控えと同じ名前で、終わりを .json に。例：00ZZ0123_文化花子.json） */
function draftFileName_(pdfName) {
  return String(pdfName).replace(/\.pdf$/, '') + '.json'
}

/** 原稿の写しのファイルの説明（いつの写しか・送った人） */
function draftDescription_(when, email) {
  return '卒業制作報告書ツールの原稿の写し（' + when + '。写真は入っていません）\n送った人：' + email + '\n送った日時：' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm')
}

/**
 * 原稿の写しを置く（年度のフォルダの中の「原稿の写し（ツール用）」。学生ごとに1つのファイル：印 draftKey）。
 * 前に置いたこの学生のファイルがあれば、その中身を新しい版にする（いちばん新しいものだけを見る。前の版はドライブに残る）。ファイルの ID を返す
 */
function saveDraft_(rootId, year, fileName, key, text, description) {
  const root = Drive.Files.get(rootId, { fields: 'id,mimeType,trashed', supportsAllDrives: true })
  if (!root || root.mimeType !== FOLDER_MIME || root.trashed) throw new Error('PDF の控えを置くフォルダが見つかりません')
  const folderId = folderIn_(folderIn_(rootId, yearFolderName_(year)), DRAFT_FOLDER)
  const blob = Utilities.newBlob(text, 'application/json', fileName)
  const resource = { name: fileName, description: description, appProperties: { draftKey: key } }
  const file = listFiles_(q_(folderId) + ' in parents and appProperties has { key=' + q_('draftKey') + ' and value=' + q_(key) + ' } and trashed = false')[0]
  if (file) {
    Drive.Files.update(resource, file.id, blob, { supportsAllDrives: true, fields: 'id' })
    return file.id
  }
  resource.parents = [folderId]
  resource.mimeType = 'application/json'
  return Drive.Files.create(resource, blob, { supportsAllDrives: true, fields: 'id' }).id
}

// ---- 困ったこと・おかしいことを知らせる（届いた声）・ツールの中のエラーの記録（doPost。mockups/v85） ----

const SHEET_FEEDBACK = '届いた声'
const SHEET_ERRORS = 'エラーの記録'
/** 届いた声のシートの列（管理ページ gas/admin-project/Code.js の FEEDBACK_HEADER と同じ） */
const FEEDBACK_HEADER = ['受付番号', '確かめの鍵', '受け付けた日時', '種類', '内容', 'アドレス', '学籍番号', '氏名', 'コース', 'ツールの版', '端末', '開いていたページ', '直前の知らせ', 'ツールの中のエラー', '画面の写真', '状態', '学生へのひとこと', '先生のメモ', '状態を変えた日時', '知らせた日時', '管理者に知らせた日時']
const ERROR_HEADER = ['日時', 'ツールの版', '端末', '開いていたページ', 'エラー', 'くわしく']
const FEEDBACK_KINDS = ['うまく動かない', 'やり方が分からない', 'そのほか']
const FEEDBACK_NEW = '受け付けた'
/** 1日に送れる数（1つのアカウントごと・ログインなしは全体で） */
const FEEDBACK_PER_DAY = 20
const FEEDBACK_ANON_PER_DAY = 200
/** 画面の写真（JPEG）の上限（base64 の文字数。2MB ほど） */
const FEEDBACK_SCREEN_MAX = 2800000
/** 画面の写真を置くフォルダ（PDF の控えのフォルダの中） */
const FEEDBACK_SCREEN_FOLDER = '届いた声の画面'
/** エラーの記録：同じエラーは1時間に1回、全体で1分に30回まで */
const ERROR_SAME_SECONDS = 3600
const ERROR_PER_MINUTE = 30

/** 文字の項目（なければ ''、文字でない・長すぎれば null） */
function field_(value, max) {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' && value.length <= max ? value : null
}

/** シートに書く値（先頭が = + - @ の文字は、式にならないよう ' を付ける） */
function cell_(value) {
  const text = String(value === undefined || value === null ? '' : value)
  return /^[=+\-@]/.test(text) ? "'" + text : text
}

/** 名前のシート（なければ、見出しの行を付けて作る） */
function sheetWithHeader_(name, header) {
  const book = SpreadsheetApp.openById(sheetId_())
  let sheet = book.getSheetByName(name)
  if (!sheet) {
    sheet = book.insertSheet(name)
    sheet.appendRow(header)
    sheet.getRange(1, 1, 1, header.length).setFontWeight('bold')
    sheet.setFrozenRows(1)
  } else {
    // あとから右に足した列（名簿の「所属」など）の見出しが、前からあるシートにまだなければ書く（ほかの見出しはそのまま）
    const top = sheet.getRange(1, 1, 1, header.length).getValues()[0]
    if (top.some((v, i) => v === '' && header[i])) sheet.getRange(1, 1, 1, header.length).setValues([top.map((v, i) => (v === '' ? header[i] : v))]).setFontWeight('bold')
  }
  return sheet
}

/** 今日の数を1つ増やす（上限を超えたら false。CacheService に1日だけ置く） */
function countToday_(key, limit) {
  const cache = CacheService.getScriptCache()
  const k = key + ':' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd')
  const n = Number(cache.get(k) || 0)
  if (n >= limit) return false
  cache.put(k, String(n + 1), 60 * 60 * 24)
  return true
}

/**
 * 学生のツールから届く：{ action: 'feedback', token（任意。ログインしていれば）, kind, text, version, device, page, notice, errors（文字の配列）,
 * screen（任意。開いていたページの写真 JPEG の base64）, year, courseId, studentId, name }
 * 答え：{ ok: true, id（受付番号）, key（状態を問い合わせる鍵。学生の端末だけが持つ） } ／ { ok: false, error }
 */
function feedback_(request) {
  const kind = field_(request.kind, 20)
  const text = field_(request.text, 2000)
  const version = field_(request.version, 80)
  const device = field_(request.device, 200)
  const page = field_(request.page, 100)
  const notice = field_(request.notice, 300)
  const courseId = field_(request.courseId, 100)
  const studentId = field_(request.studentId, 40)
  const name = field_(request.name, 100)
  const token = field_(request.token, 4096)
  const screen = field_(request.screen, FEEDBACK_SCREEN_MAX)
  const errors = Array.isArray(request.errors) ? request.errors.filter((x) => typeof x === 'string').slice(0, 5).map((x) => x.slice(0, 500)) : []
  if (FEEDBACK_KINDS.indexOf(kind) < 0 || !text || !text.trim() || [version, device, page, notice, courseId, studentId, name, token, screen].some((v) => v === null)) {
    return { ok: false, error: '送られた内容の形が正しくありません' }
  }
  if (screen && !/^[A-Za-z0-9+/]*={0,2}$/.test(screen)) return { ok: false, error: '画面の写真の形が正しくありません' }

  // 送った人（ログインしていれば、Google に確かめる。確かめられなくても受け付ける：返事のメールは送れない）
  let email = ''
  if (token) {
    const clientId = setting_(CLIENT_ID, 'GOOGLE_CLIENT_ID')
    const domain = setting_(DOMAIN, 'GOOGLE_DOMAIN').toLowerCase()
    const sender = clientId && domain ? verifySender_(token, clientId, domain) : { ok: false }
    if (sender.ok) email = sender.email
  }
  if (!countToday_('feedback:' + (email || 'anonymous'), email ? FEEDBACK_PER_DAY : FEEDBACK_ANON_PER_DAY)) return { ok: false, error: '今日はこれ以上送れません。担当の先生に直接お知らせください' }

  const yearConfig = /^\d{4}$/.test(String(request.year)) ? readConfig_(String(request.year)) : readConfig_()
  const config = yearConfig && yearConfig.ok ? yearConfig.config : null
  const course = config && Array.isArray(config.courses) ? config.courses.find((c) => c && c.id === courseId) : null
  const now = new Date()
  const lock = LockService.getScriptLock()
  lock.waitLock(30000)
  try {
    const sheet = sheetWithHeader_(SHEET_FEEDBACK, FEEDBACK_HEADER)
    // 受付番号：月日と、その日の通し番号（例 1105-023）
    const prefix = Utilities.formatDate(now, 'Asia/Tokyo', 'MMdd') + '-'
    const today = sheet.getDataRange().getValues().slice(1).filter((r) => String(r[0]).indexOf(prefix) === 0).length
    const id = prefix + ('00' + (today + 1)).slice(-3)
    const key = Utilities.getUuid().replace(/-/g, '').slice(0, 20)
    const screenLink = screen ? saveScreen_(screen, id) : ''
    const row = [id, key, Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'), kind, text.trim(), email, studentId.trim(), name.trim(), (course && course.name) || courseId, version, device, page, notice, errors.join('\n'), screenLink, FEEDBACK_NEW, '', '', '', '', '']
    sheet.appendRow(row.map(cell_))
    return { ok: true, id: id, key: key }
  } finally {
    lock.releaseLock()
  }
}

/** 画面の写真を、PDF の控えのフォルダの中の「届いた声の画面」に置く（フォルダが未設定・置けないときは、その旨の文字） */
function saveScreen_(base64, id) {
  const rootId = pdfRootId_()
  if (!rootId) return '（写真を置くフォルダが未設定）'
  try {
    const folderId = folderIn_(rootId, FEEDBACK_SCREEN_FOLDER)
    const name = '届いた声_' + id + '.jpg'
    const file = Drive.Files.create({ name: name, parents: [folderId], mimeType: 'image/jpeg' }, Utilities.newBlob(Utilities.base64Decode(base64), 'image/jpeg', name), { supportsAllDrives: true, fields: 'id' })
    return 'https://drive.google.com/file/d/' + file.id + '/view'
  } catch (err) {
    console.error('届いた声の画面の写真を置けませんでした：' + String(err && err.message ? err.message : err))
    return '（写真を置けませんでした）'
  }
}

/**
 * 送った声の今の状態（学生のツールが、開いたときに問い合わせる）：{ action: 'feedbackStatus', items: [{ id, key }]（20件まで） }
 * 答え：{ ok: true, items: [{ id, status, reply, changedAt }] }（鍵が合うものだけ）
 */
function feedbackStatus_(request) {
  const asked = Array.isArray(request.items) ? request.items.slice(0, 20).filter((x) => x && typeof x.id === 'string' && typeof x.key === 'string') : []
  if (!asked.length) return { ok: true, items: [] }
  const sheet = SpreadsheetApp.openById(sheetId_()).getSheetByName(SHEET_FEEDBACK)
  const rows = sheet ? sheet.getDataRange().getValues().slice(1) : []
  const items = []
  for (const a of asked) {
    const row = rows.find((r) => String(r[0]) === a.id && String(r[1]) === a.key)
    if (row) items.push({ id: a.id, status: String(row[15] || FEEDBACK_NEW), reply: String(row[16] || ''), changedAt: String(row[18] || '') })
  }
  return { ok: true, items: items }
}

/**
 * ツールの中で起きたエラー（学生が知らせなくても、自動で）：{ action: 'errorLog', version, device, page, message, stack }。
 * 原稿の文は送られない。同じエラーは1時間に1回、全体で1分に30回まで残す
 */
function errorLog_(request) {
  const version = field_(request.version, 80)
  const device = field_(request.device, 200)
  const page = field_(request.page, 100)
  const message = field_(request.message, 500)
  const stack = field_(request.stack, 2000)
  if (!message || [version, device, page, stack].some((v) => v === null)) return { ok: false, error: '送られた内容の形が正しくありません' }
  const cache = CacheService.getScriptCache()
  const same = 'error:' + message.slice(0, 200)
  if (cache.get(same)) return { ok: true, skipped: true }
  const minute = 'errors:' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMddHHmm')
  const n = Number(cache.get(minute) || 0)
  if (n >= ERROR_PER_MINUTE) return { ok: true, skipped: true }
  cache.put(minute, String(n + 1), 120)
  cache.put(same, '1', ERROR_SAME_SECONDS)
  sheetWithHeader_(SHEET_ERRORS, ERROR_HEADER).appendRow([Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'), version, device, page, message, stack].map(cell_))
  return { ok: true }
}

// ---- 先生の許可の仕組み：学生の名簿・点検表（doPost。docs/設計_許可の仕組み.md。依頼者の選択 2026-11-04） ----

const SHEET_ROSTER = '学生の名簿'
/** 学生の名簿の列（管理ページ gas/admin-project/Code.js の ROSTER_HEADER と同じ）。年度と学籍番号で1行 */
const ROSTER_HEADER = ['年度', 'コース', '学籍番号', '姓', '名', 'セイ', 'メイ', '並び', 'PDF の ID', 'PDF の日時', '書き換え日時', '更新日時', '所属', '所属の日時', 'PDF のエラー', '原稿の写し']
/** 名簿の列の番号（0 から。管理ページの ROSTER と同じ） */
/**
 * group：所属（制作グループなど。依頼者の選択 2026-11-09 mockups/v119）。groupAt：所属を決めた日時（ISO の文字。学生が選んだ・先生が直した）。
 * 学生も先生も所属を直せるので、新しく決めた方を使う（学生の別の端末から、先生が直す前の所属を送ってきても、上書きしない）。
 * 前の名簿にはない列なので、いちばん右に足した
 */
/**
 * pdfErrors：最後に送った PDF を作ったときに残っていた「直すところ」のエラー（1行目が数、2行目から指摘の名前。なければ空）。
 * 点検表の「知らせ」の「エラー 3件」と、そのセルのメモ（依頼者の選択 2026-12-07 案1）。前の名簿にはない列なので、いちばん右に足した
 */
/**
 * draftId：原稿の写し（JSON）のファイルの ID（依頼者の選択 2026-12-08。管理ページの点検表の「原稿」から開く）。前の名簿にはない列なので、いちばん右に足した
 */
const ROSTER = { year: 0, course: 1, id: 2, familyName: 3, givenName: 4, familyKana: 5, givenKana: 6, order: 7, pdfId: 8, pdfAt: 9, touchedAt: 10, updatedAt: 11, group: 12, groupAt: 13, pdfErrors: 14, draftId: 15 }
/** 管理ページが作った点検表の一覧（年度・コース・スプレッドシートの ID） */
const SHEET_CHECK_SHEETS = '点検表'
/** 点検表の中のシートの名前（なければ、いちばん左のシート） */
const CHECK_TAB = '点検表'
/** 姓・名・セイ・メイの、それぞれの長さの上限 */
const NAME_PART_MAX = 50
/** 点検表の行の氏名と見えない学籍番号がずれたときの「知らせ」（管理ページの BROKEN_NOTE と同じ。この行の許可は学生に渡さない） */
const BROKEN_NOTE = '並びが崩れています'
/**
 * 点検表の見出し（空白・改行を除いたもの。管理ページの CHECK_COLUMNS と同じ）。
 * これ以外の見出しのある列は、回の列（1回目・2回目…。先生がコースで自由に足す・消す・名前を変える）
 */
const CHECK_COLUMNS = { no: '番号', group: '所属', name: '氏名', pdf: '最新PDF', abstractOk: '抄録許可', finalOk: '最終提出可', kyomu: '教務提出', note: '知らせ', key: '学籍番号', abstractRec: '抄録許可の記録', finalRec: '最終提出可の記録' }
/** 所属の名前の長さの上限（管理ページの LIMITS.group と同じ） */
const GROUP_MAX = 30

function withLock_(fn) {
  const lock = LockService.getScriptLock()
  lock.waitLock(30000)
  try {
    return fn()
  } finally {
    lock.releaseLock()
  }
}

/** 学生が入れた文字をシートに書く形（' を付けて、数式・数・日付に読み替えられないように。' は画面にも読み出した値にも出ない） */
function text_(value) {
  const text = String(value === undefined || value === null ? '' : value)
  return text ? "'" + text : ''
}

/** 姓・名などの1つの欄（見えない制御文字を除き、続く空白は1つに） */
function namePart_(value) {
  // 制御文字も除く（わざと入れている）
  // oxlint-disable-next-line no-control-regex
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
}

function courseOf_(config, courseId) {
  const courses = config && Array.isArray(config.courses) ? config.courses : []
  return (courseId && courses.find((c) => c && c.id === courseId)) || null
}

/** 日時を、日本の時刻の「月/日」にする（例：1/14） */
function monthDay_(date) {
  const d = new Date(date.getTime() + 9 * 60 * 60 * 1000)
  return d.getUTCMonth() + 1 + '/' + d.getUTCDate()
}

/**
 * 送った人を確かめ、名簿の行の鍵を返す（pdfCopy と同じ確かめ）。学生のアカウントは、送られた学籍番号（あれば）がアカウントと同じであること。
 * 鍵は、学生なら学籍番号、教職員なら「staff:アドレス」（教職員が試しても、学生の行を書き換えないように）
 */
function signedIn_(request, year) {
  const clientId = setting_(CLIENT_ID, 'GOOGLE_CLIENT_ID')
  const domain = setting_(DOMAIN, 'GOOGLE_DOMAIN').toLowerCase()
  if (!clientId || !domain) return { ok: false, error: 'ログインを確かめる設定（クライアント ID・ドメイン）が未設定' }
  const token = field_(request.token, 4096)
  const studentId = field_(request.studentId, 40)
  if (!token || studentId === null) return { ok: false, error: '送られた内容の形が正しくありません' }
  const sender = verifySender_(token, clientId, domain)
  if (!sender.ok) return sender
  const yearConfig = readConfig_(year)
  const config = yearConfig && yearConfig.ok ? yearConfig.config : null
  const accountId = studentIdOf_(sender.email, config ? config.studentIdPattern : null)
  const asked = studentId.trim().toUpperCase()
  if (accountId && asked && asked !== accountId) return { ok: false, error: '学籍番号が、ログインしたアカウントと違います' }
  return { ok: true, key: accountId || 'staff:' + sender.email, staff: !accountId, config: config, email: sender.email }
}

/** 名簿の、その年度・鍵の行（{ index：シートの行番号, values }。なければ null） */
function rosterRow_(sheet, year, key) {
  const values = sheet.getDataRange().getValues()
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][ROSTER.year]) === String(year) && String(values[i][ROSTER.id]).trim() === key) return { index: i + 1, values: values[i] }
  }
  return null
}

/**
 * 名簿の行の学生が、点検表の「氏名」の列にどう載るか（姓 名。全角の空白でつなぐ。教職員の試しは「（試し）」を付ける。
 * 管理ページの sheetName_ と同じ）。点検表の行が本当にその学生のものかを、見えない学籍番号とこの氏名で確かめる
 */
function rosterSheetName_(values, key) {
  const s = (i) => String(values[i] === undefined || values[i] === null ? '' : values[i]).trim()
  return (String(key).indexOf('staff:') === 0 ? '（試し）' : '') + [s(ROSTER.familyName), s(ROSTER.givenName)].filter(Boolean).join('　')
}

/**
 * 点検表の行が、その学生のものと確かめられるか：見える「氏名」が名簿の氏名と同じで、「知らせ」が「並びが崩れています」でないこと
 * （先生が表の一部だけを並べ替えて、見えない学籍番号と氏名・✓ がずれたときに、ほかの学生の許可を渡さないため。依頼者の選択 2026-11-04）
 */
function validPlace_(place, rosterValues, key) {
  if (!place || !rosterValues) return false
  const cols = place.block.cols
  const name = cols.name >= 0 ? place.row[cols.name] : ''
  const note = cols.note >= 0 ? String(place.row[cols.note] === undefined ? '' : place.row[cols.note]).trim() : ''
  return nameKey_(name) === nameKey_(rosterSheetName_(rosterValues, key)) && note !== BROKEN_NOTE
}

/**
 * 氏名を比べる形（字の幅・空白・教職員の試しの「（試し）」・先頭の ' の違いは見ない。管理ページの nameKey_ と同じ）。
 * 書き方の違いだけで、学生の行を「ほかの学生の行」とみなさないように（依頼者の試し 2026-11-04）
 */
function nameKey_(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/^'/, '')
    .replace(/^\(試し\)/, '')
}

/** 学生が氏名を直したとき、点検表のその学生の行の氏名も直す（今の氏名が前の氏名のときだけ。点検表がない・行がなければ何もしない） */
function renameInCheckSheet_(year, courseId, key, before, after) {
  try {
    const sheetId = checkSheetIdOf_(SpreadsheetApp.openById(sheetId_()), year, courseId)
    const place = sheetId ? findCheckRow_(sheetId, key) : null
    const col = place ? place.block.cols.name : -1
    if (col >= 0 && nameKey_(place.row[col]) === nameKey_(before)) place.sheet.getRange(place.index, col + 1).setValue(text_(after))
  } catch (err) {
    console.warn('点検表の氏名を直せませんでした：' + String(err && err.message ? err.message : err))
  }
}

/** 端末から届いた日時（ISO の文字）を、名簿に書く形に（読めなければ ''。先の日時（端末の時計のずれ）は今にする） */
function isoNotAfterNow_(text) {
  if (!text) return ''
  const at = new Date(text)
  if (isNaN(at.getTime())) return ''
  const now = new Date()
  return (at.getTime() > now.getTime() + 5 * 60 * 1000 ? now : at).toISOString()
}

/** 名簿の新しい行（年度と鍵だけ。ほかは空） */
function blankRosterRow_(year, key) {
  const row = ROSTER_HEADER.map(() => '')
  row[ROSTER.year] = Number(year)
  row[ROSTER.id] = text_(key)
  return row
}

/**
 * 学生のツールから届く：{ action: 'register', token, year, courseId, studentId, familyName, givenName, familyKana, givenKana, group }
 * （ツールは、コースと氏名の4つの欄がそろったとき・変わったときに送る）。名簿に入れる・直す。答え：{ ok: true } ／ { ok: false, error }。
 * group：所属（依頼者の選択 2026-11-09 mockups/v119）。コースに登録してある所属でなければ ''。前の版のツールは送らない（そのときは名簿の所属を変えない）。
 * groupAt：学生が所属を選んだ日時（ISO）。名簿の所属の日時（先生が直した日時など）より古ければ、所属は書かない（コースを変えたときは書く）
 */
function register_(request) {
  const year = String(request.year)
  const courseId = field_(request.courseId, 100)
  const parts = ['familyName', 'givenName', 'familyKana', 'givenKana'].map((k) => field_(request[k], NAME_PART_MAX))
  const sentGroup = Object.prototype.hasOwnProperty.call(request, 'group')
  const groupText = field_(request.group, GROUP_MAX)
  const groupAtText = field_(request.groupAt, 40)
  if (!/^\d{4}$/.test(year) || !courseId || parts.some((v) => v === null) || groupText === null || groupAtText === null) return { ok: false, error: '送られた内容の形が正しくありません' }
  const names = parts.map(namePart_)
  if (!names[0] && !names[1]) return { ok: false, error: '氏名が空です' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  const course = courseOf_(who.config, courseId)
  if (!course) return { ok: false, error: 'そのコースは、この年度の設定にありません' }
  const groups = Array.isArray(course.groups) ? course.groups : []
  const group = groups.indexOf(groupText.trim()) >= 0 ? groupText.trim() : ''
  const groupAt = isoNotAfterNow_(groupAtText)
  withLock_(() => {
    const sheet = sheetWithHeader_(SHEET_ROSTER, ROSTER_HEADER)
    const found = rosterRow_(sheet, year, who.key)
    const now = new Date()
    if (found) {
      sheet.getRange(found.index, ROSTER.course + 1, 1, 6).setValues([[text_(courseId), text_(who.key)].concat(names.map(text_))])
      const sameCourse = String(found.values[ROSTER.course]) === courseId
      // コースを変えたら、前のコースで先生が決めた並びは使わない（新しいコースでは、ふりがなの順）
      if (!sameCourse) sheet.getRange(found.index, ROSTER.order + 1).setValue('')
      sheet.getRange(found.index, ROSTER.updatedAt + 1).setValue(now)
      // 所属は、名簿の所属より新しく決めたときだけ（先生が直したあとに、学生の別の端末が前の所属を送ってきても、上書きしない）。コースを変えたときは書く
      const rosterAt = String(found.values[ROSTER.groupAt] === undefined ? '' : found.values[ROSTER.groupAt]).trim()
      if (sentGroup && (!sameCourse || !rosterAt || (groupAt && groupAt >= rosterAt))) sheet.getRange(found.index, ROSTER.group + 1, 1, 2).setValues([[text_(group), text_(group ? groupAt : '')]])
      // 氏名を直したら、点検表の氏名もすぐ直す（点検表の氏名と名簿の氏名が違う行は「並びが崩れた」とみなすため。点検表の氏名が前の氏名のときだけ）
      const before = rosterSheetName_(found.values, who.key)
      const after = rosterSheetName_([found.values[ROSTER.year], courseId, who.key].concat(names), who.key)
      if (sameCourse && nameKey_(before) !== nameKey_(after)) renameInCheckSheet_(year, courseId, who.key, before, after)
    } else {
      const row = blankRosterRow_(year, who.key)
      row[ROSTER.course] = text_(courseId)
      names.forEach((n, i) => (row[ROSTER.familyName + i] = text_(n)))
      row[ROSTER.updatedAt] = now
      row[ROSTER.group] = text_(group)
      row[ROSTER.groupAt] = text_(group ? groupAt : '')
      sheet.appendRow(row)
    }
  })
  return { ok: true }
}

/**
 * PDF の控えを置いたあと、名簿の「PDF の ID・日時」を書く（行がなければ作る：コースと、氏名を姓・名に分けて）。
 * 教職員の試し（staff）は、名簿にない（register していない）なら書かない（点検表に試しの行を増やさない）
 */
function notePdfInRoster_(year, key, staff, courseId, name, fileId, errorsText, draftId) {
  if (!fileId) return
  withLock_(() => {
    const sheet = sheetWithHeader_(SHEET_ROSTER, ROSTER_HEADER)
    const found = rosterRow_(sheet, year, key)
    const now = new Date()
    if (found) {
      sheet.getRange(found.index, ROSTER.pdfId + 1, 1, 2).setValues([[text_(fileId), now]])
      sheet.getRange(found.index, ROSTER.updatedAt + 1).setValue(now)
      sheet.getRange(found.index, ROSTER.pdfErrors + 1).setValue(text_(errorsText))
      if (draftId) sheet.getRange(found.index, ROSTER.draftId + 1).setValue(text_(draftId))
      return
    }
    if (staff || !courseId) return
    const row = blankRosterRow_(year, key)
    const parts = namePart_(name).split(' ')
    row[ROSTER.course] = text_(courseId)
    row[ROSTER.familyName] = text_(parts[0] || '')
    row[ROSTER.givenName] = text_(parts.slice(1).join(' '))
    row[ROSTER.pdfId] = text_(fileId)
    row[ROSTER.pdfAt] = now
    row[ROSTER.updatedAt] = now
    row[ROSTER.pdfErrors] = text_(errorsText)
    row[ROSTER.draftId] = text_(draftId || '')
    sheet.appendRow(row)
  })
}

/**
 * PDF を作ったときに残っていたエラー（学生のツールの errorCount・errors）を、名簿の「PDF のエラー」に書く形にする：1行目が数、2行目から指摘の名前（20まで・1つ100字まで）。
 * エラーがないときは '0'（分かっていて、ない）。前の版のツールから送られた（数がない）・形が正しくないときは ''（分からない。PDF の控えは断らない）。
 * 分からない PDF は、学生が次にツールを開いたとき、そのあと原稿を変えていなければ、ツールがあとから送る（pdfErrors_。依頼者の選択 2026-12-07）
 */
function pdfErrorsText_(request) {
  const count = typeof request.errorCount === 'number' ? request.errorCount : NaN
  if (!Number.isInteger(count) || count < 0 || count > 9999) return ''
  if (count === 0) return '0'
  const items = (Array.isArray(request.errors) ? request.errors : [])
    .filter((t) => typeof t === 'string' && t.trim())
    .slice(0, 20)
    .map((t) => t.replace(/[\r\n]+/g, ' ').trim().slice(0, 100))
  return [String(count)].concat(items).join('\n')
}

/** 管理ページが作った、その年度・コースの点検表の ID（まだなければ ''） */
function checkSheetIdOf_(book, year, courseId) {
  const sheet = book.getSheetByName(SHEET_CHECK_SHEETS)
  if (!sheet) return ''
  let id = ''
  sheet
    .getDataRange()
    .getValues()
    .slice(1)
    .forEach((r) => {
      if (String(r[0]) === String(year) && String(r[1]) === courseId && String(r[2] || '').trim()) id = String(r[2]).trim()
    })
  return id
}

/** 見出しの名前（空白・改行を除く。「最新\nPDF」→「最新PDF」） */
function headName_(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\s/g, '')
}

/**
 * 点検表の見出しの行から、段（2段組なら2つ）を読む。段は「番号」の列から、次の「番号」の列の前まで。
 * cols：決まった列の場所（0 から。なければ -1）、rounds：回の列（{ col, label }。並んだ順）。管理ページの checkBlocks_ と同じ読み方
 */
function checkBlocks_(header) {
  const names = header.map(headName_)
  const keys = Object.keys(CHECK_COLUMNS)
  const starts = []
  names.forEach((n, i) => n === CHECK_COLUMNS.no && starts.push(i))
  return starts.map((start, b) => {
    const next = b + 1 < starts.length ? starts[b + 1] : names.length
    const cols = {}
    keys.forEach((k) => (cols[k] = -1))
    const rounds = []
    let end = start
    for (let c = start; c < next; c++) {
      if (!names[c]) continue
      end = c
      const k = keys.find((x) => CHECK_COLUMNS[x] === names[c])
      if (k) {
        if (cols[k] < 0) cols[k] = c
      } else rounds.push({ col: c, label: String(header[c]).replace(/\s+/g, ' ').trim() })
    }
    return { start: start, end: end, cols: cols, rounds: rounds }
  })
}

/** 点検表の、その鍵（学籍番号）の行（{ sheet, block, row, index }。点検表が開けない・行がなければ null） */
function findCheckRow_(sheetId, key) {
  let book = null
  try {
    book = SpreadsheetApp.openById(sheetId)
  } catch (err) {
    console.warn('点検表を開けませんでした：' + String(err && err.message ? err.message : err))
    return null
  }
  const sheet = book.getSheetByName(CHECK_TAB) || book.getSheets()[0]
  const values = sheet.getDataRange().getValues()
  // 見出しの行は「番号」のある行（上に案内の1行がある。行の番号は決め打ちしない。管理ページの headerRowOf_ と同じ）
  let h = -1
  for (let r = 0; r < Math.min(values.length, 10) && h < 0; r++) if ((values[r] || []).some((v) => headName_(v) === CHECK_COLUMNS.no)) h = r
  if (h < 0) return null
  const blocks = checkBlocks_(values[h])
  for (const block of blocks) {
    if (block.cols.key < 0) continue
    for (let r = h + 1; r < values.length; r++) {
      const cell = values[r][block.cols.key]
      if (String(cell === undefined || cell === null ? '' : cell).trim() === key) return { sheet: sheet, block: block, row: values[r], index: r + 1 }
    }
  }
  return null
}

/** 回の列の1つのセル：「山本 済み」→ 済み、「山本 予定」→ 予定、ほかの字は、その字の済み。空は '' */
function roundOf_(label, value) {
  if (value === true) return { label: label, teacher: '', state: 'done' }
  const text = value instanceof Date ? monthDay_(value) : String(value === undefined || value === null || value === false ? '' : value).trim()
  if (!text) return { label: label, teacher: '', state: '' }
  const m = /^(.+?)\s+(済み|予定)$/.exec(text)
  if (m) return { label: label, teacher: m[1].trim(), state: m[2] === '済み' ? 'done' : 'plan' }
  return { label: label, teacher: text, state: 'done' }
}

/** 許可の記録の列（「ISO の日時 / 名字」。管理ページの onCheckSheetEdit が書く）を読む。読めない日時は '' */
function recordOf_(value) {
  const text = String(value === undefined || value === null ? '' : value)
  const i = text.indexOf(' / ')
  const at = (i >= 0 ? text.slice(0, i) : text).trim()
  const date = at ? new Date(at) : null
  return { at: date && !isNaN(date.getTime()) ? date.toISOString() : '', by: i >= 0 ? text.slice(i + 3).trim() : '' }
}

/** 点検表の学生の行を、学生のツールに返す形にする */
function statusOf_(place) {
  const block = place.block
  const row = place.row
  const at = (c) => (c >= 0 ? row[c] : '')
  return {
    rounds: block.rounds.map((r) => roundOf_(r.label, row[r.col])),
    abstractOk: at(block.cols.abstractOk) === true ? recordOf_(at(block.cols.abstractRec)) : null,
    finalOk: at(block.cols.finalOk) === true ? recordOf_(at(block.cols.finalRec)) : null,
  }
}

/**
 * 学生のツールから届く（開いたとき・ログインしたとき・「確かめ直す」）：{ action: 'checkStatus', token, year, studentId, courseId（任意。名簿にまだないとき） }
 * 答え：{ ok: true, enabled: { abstract, final }（コースの切り替え。年度の設定から）, row: null | { rounds: [{ label, teacher, state }], abstractOk: null | { at, by }, finalOk: null | { at, by } } }
 * row は点検表の自分の行（点検表がまだない・載っていなければ null。許可もまだ）
 */
function checkStatus_(request) {
  const year = String(request.year)
  const courseHint = field_(request.courseId, 100)
  if (!/^\d{4}$/.test(year) || courseHint === null) return { ok: false, error: '送られた内容の形が正しくありません' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  // 教職員の試し（staff:）は点検表に載らない（依頼者の選択 2026-11-09）：許可を待たずに試せるよう、許可を使わない形で返す（staff: true）
  if (String(who.key).indexOf('staff:') === 0) return { ok: true, staff: true, enabled: { abstract: false, final: false }, row: null, group: '', groupAt: '' }
  const book = SpreadsheetApp.openById(sheetId_())
  const roster = book.getSheetByName(SHEET_ROSTER)
  const found = roster ? rosterRow_(roster, year, who.key) : null
  const courseId = found ? String(found.values[ROSTER.course]) : courseHint
  const course = courseOf_(who.config, courseId)
  const permission = course && course.permission && typeof course.permission === 'object' ? course.permission : {}
  const enabled = { abstract: permission.abstract === true, final: permission.final === true }
  const sheetId = course && found ? checkSheetIdOf_(book, year, courseId) : ''
  const place = sheetId ? findCheckRow_(sheetId, who.key) : null
  // 氏名が名簿と違う行（並びが崩れた行）は、許可も回の記録も渡さない（row: null。次の写しで「並びが崩れています」と出る）。
  // 名簿の所属と、決めた日時も返す（先生が管理ページで直した所属を、学生のツールが受け取る：依頼者の選択 2026-11-09）
  const cell = (i) => (found ? String(found.values[i] === undefined || found.values[i] === null ? '' : found.values[i]).trim() : '')
  return { ok: true, enabled: enabled, row: place && validPlace_(place, found.values, who.key) ? statusOf_(place) : null, group: cell(ROSTER.group), groupAt: cell(ROSTER.groupAt), pdf: lastPdfOf_(found) }
}

/**
 * 名簿の、最後に送った PDF の控え：{ at（受け取った日時 ISO）, errorsKnown（残っていたエラーが書いてある） }。PDF がなければ null。
 * ツールは、エラーの分からない PDF のあと原稿を変えていなければ、今のエラーを pdfErrors で送る（依頼者の選択 2026-12-07）
 */
function lastPdfOf_(found) {
  if (!found || !String(found.values[ROSTER.pdfId] || '').trim()) return null
  const at = found.values[ROSTER.pdfAt]
  if (!(at instanceof Date) || isNaN(at.getTime())) return null
  const cell = (i) => String(found.values[i] === undefined || found.values[i] === null ? '' : found.values[i]).trim()
  return { at: at.toISOString(), errorsKnown: cell(ROSTER.pdfErrors) !== '', draft: cell(ROSTER.draftId) !== '' }
}

/**
 * 学生のツールから届く（原稿の写しのない学生の、今の原稿の写し。PDF を作ったことがあり、名簿に写しがないとき、ツールが開いたときに1回）：
 * { action: 'draftCopy', token, year, studentId, draft（JSON の文字） }。名簿の「原稿の写し」がまだ空のときだけ置く（PDF を作ったときの写しを上書きしない）。
 * kind: 'check'：確かめ用の PDF（ページを選んだ・色を付けた）を作ったときの写し。前の写しがあっても新しくする（PDF の控えと「最新 PDF」は変えない。
 * 抄録のページだけを PDF にして出した学生の抄録が、点検表の「原稿」で見えなかった：依頼者の選択 2026-12-17）。PDF を作ったことのない学生には置かない（「原稿」が出ないため）。
 * 教職員の試しは置かない（点検表に載らないため）
 */
function draftCopy_(request) {
  const year = String(request.year)
  if (!/^\d{4}$/.test(year) || !validDraft_(request.draft)) return { ok: false, error: '送られた内容の形が正しくありません' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  if (who.staff) return { ok: true, saved: false }
  const folderId = pdfRootId_()
  if (!folderId) return { ok: false, error: 'PDF の控えを置くフォルダが未設定' }
  const roster = SpreadsheetApp.openById(sheetId_()).getSheetByName(SHEET_ROSTER)
  const found = roster ? rosterRow_(roster, year, who.key) : null
  const check = request.kind === 'check'
  const last = lastPdfOf_(found)
  if (!last || (last.draft && !check)) return { ok: true, saved: false }
  const name = [found.values[ROSTER.familyName], found.values[ROSTER.givenName]].map((v) => String(v === undefined || v === null ? '' : v)).join('')
  const config = who.config
  // ファイルの鍵は、PDF を作ったときの写しと同じ（年度と学籍番号。同じファイルになる）
  const draftId = saveDraft_(folderId, year, draftFileName_(pdfFileName_(who.key, name, config && config.reportName, false)), year + ':' + who.key, request.draft, draftDescription_(check ? '確かめ用の PDF を作ったとき' : 'ツールを開いたとき', who.email))
  return withLock_(() => {
    // 置いている間に、PDF を作ったときの写しが届いていたら、そちらのまま（同じファイルなので、中身は届いた順の新しい方）
    const sheet = sheetWithHeader_(SHEET_ROSTER, ROSTER_HEADER)
    const again = rosterRow_(sheet, year, who.key)
    const now = lastPdfOf_(again)
    if (!now) return { ok: true, saved: false }
    if (now.draft) return { ok: true, saved: check }
    sheet.getRange(again.index, ROSTER.draftId + 1).setValue(text_(draftId))
    return { ok: true, saved: true }
  })
}

/**
 * 学生のツールから届く（自分の原稿の写しを受け取る。直したところに色を付ける PDF の比べる元：依頼者 2026-12-15。
 * 文を覚え始める前に作った PDF＝前回の提出と比べられるように）：{ action: 'myDraft', token, year, studentId }。
 * 答え：{ ok: true, draft: 写しの JSON の文字（まだない・読めなければ null） }。本人の分だけ（名簿の行と、ファイルの印 draftKey の両方で確かめる）。
 * PDF を作ったときの写しか、ツールを開いたときの写しかは、写しの中の kind で学生のツールが見分ける。教職員の試しは null
 */
function myDraft_(request) {
  const year = String(request.year)
  if (!/^\d{4}$/.test(year)) return { ok: false, error: '送られた内容の形が正しくありません' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  if (who.staff) return { ok: true, draft: null }
  const roster = SpreadsheetApp.openById(sheetId_()).getSheetByName(SHEET_ROSTER)
  const found = roster ? rosterRow_(roster, year, who.key) : null
  const cell = found ? found.values[ROSTER.draftId] : ''
  const id = String(cell === undefined || cell === null ? '' : cell).trim()
  if (!id || !/^[\w-]+$/.test(id)) return { ok: true, draft: null }
  let text = ''
  try {
    const meta = Drive.Files.get(id, { fields: 'id,trashed,appProperties', supportsAllDrives: true })
    if (!meta || meta.trashed || !meta.appProperties || meta.appProperties.draftKey !== year + ':' + who.key) return { ok: true, draft: null }
    text = DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')
  } catch (err) {
    // 消された・動かされた：写しはないものとする
    return { ok: true, draft: null }
  }
  return { ok: true, draft: validDraft_(text) ? text : null }
}

/**
 * 学生のツールから届く（エラーの分からない前の PDF の、そのあと原稿を変えていないときの今のエラー。開いたときに1回）：
 * { action: 'pdfErrors', token, year, studentId, pdfAt（checkStatus の pdf.at）, errorCount, errors }
 * 名簿の最後の PDF がその PDF のまま（あとに別の PDF を送っていない）で、「PDF のエラー」がまだ空のときだけ書く。
 * 点検表の「知らせ」の「エラー 3件」は、管理ページの仕掛けが次に写すときに出る（依頼者の選択 2026-12-07：前に作った PDF にも出す）
 */
function pdfErrors_(request) {
  const year = String(request.year)
  const atText = field_(request.pdfAt, 40)
  const text = pdfErrorsText_(request)
  if (!/^\d{4}$/.test(year) || !atText || !text) return { ok: false, error: '送られた内容の形が正しくありません' }
  const pdfAt = new Date(atText)
  if (isNaN(pdfAt.getTime())) return { ok: false, error: '送られた内容の形が正しくありません' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  if (String(who.key).indexOf('staff:') === 0) return { ok: true, saved: false }
  return withLock_(() => {
    const roster = SpreadsheetApp.openById(sheetId_()).getSheetByName(SHEET_ROSTER)
    const found = roster ? rosterRow_(roster, year, who.key) : null
    const last = lastPdfOf_(found)
    // 別の PDF をあとから送った・もう書いてある：書かない
    if (!last || last.errorsKnown || Math.abs(new Date(last.at).getTime() - pdfAt.getTime()) > 1000) return { ok: true, saved: false }
    roster.getRange(found.index, ROSTER.pdfErrors + 1).setValue(text_(text))
    return { ok: true, saved: true }
  })
}

/**
 * 学生のツールから届く（最終提出可のあとに原稿を書き換えた。ツールは1日1回まで送る）：{ action: 'touchAfterFinal', token, year, studentId, at（ISO の日時） }
 * 名簿の「書き換え日時」に入れ、点検表の「知らせ」に「書き換え 1/14」と書く（最終提出可に ✓ があり、その ✓ のあとに書き換えたときだけ）
 */
function touchAfterFinal_(request) {
  const year = String(request.year)
  const atText = field_(request.at, 40)
  if (!/^\d{4}$/.test(year) || atText === null) return { ok: false, error: '送られた内容の形が正しくありません' }
  const who = signedIn_(request, year)
  if (!who.ok) return who
  const now = new Date()
  let at = atText ? new Date(atText) : now
  // 読めない日時・先の日時（端末の時計のずれ）は、今にする
  if (isNaN(at.getTime()) || at.getTime() > now.getTime() + 5 * 60 * 1000) at = now
  return withLock_(() => {
    const book = SpreadsheetApp.openById(sheetId_())
    const roster = book.getSheetByName(SHEET_ROSTER)
    const found = roster ? rosterRow_(roster, year, who.key) : null
    if (!found) return { ok: true, saved: false }
    roster.getRange(found.index, ROSTER.touchedAt + 1).setValue(at)
    roster.getRange(found.index, ROSTER.updatedAt + 1).setValue(now)
    const sheetId = checkSheetIdOf_(book, year, String(found.values[ROSTER.course]))
    const place = sheetId ? findCheckRow_(sheetId, who.key) : null
    let noted = false
    const cols = place ? place.block.cols : null
    if (place && validPlace_(place, found.values, who.key) && cols.note >= 0 && cols.finalOk >= 0 && place.row[cols.finalOk] === true) {
      const record = recordOf_(cols.finalRec >= 0 ? place.row[cols.finalRec] : '')
      if (!record.at || new Date(record.at).getTime() < at.getTime()) {
        place.sheet.getRange(place.index, cols.note + 1).setValue('書き換え ' + monthDay_(at))
        noted = true
      }
    }
    return { ok: true, saved: true, noted: noted }
  })
}
