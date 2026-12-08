/**
 * お試し（学生のツールを ?trial=1 で開いたもの：先生が、見本の原稿で学生の画面を試す。src/trial/）と、
 * 原稿の写し（?copy=1：先生が管理ページの点検表の「原稿」から、学生の原稿の写しを見るだけで開く。src/copy/。依頼者の選択 2026-12-08）。
 * どちらも、この端末に保存する名前（IndexedDB・localStorage・タブのロック）を変え、学生の原稿と混ざらないようにする（ドライブにもつながない）。
 * 名前を変えるのは、原稿にかかわるもの（原稿・写真・控え・紙面の組み方・最後に見ていた所・案内・Word のつぎにすること）。
 * 欄の幅・表示の大きさなどの、見た目の好みは同じ名前のまま
 */

/** お試しで開く印（学生のツールの URL の ?trial=1） */
export const TRIAL_PARAM = 'trial'
/** 原稿の写しを開く印（学生のツールの URL の ?copy=1） */
export const COPY_PARAM = 'copy'

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null

/** 原稿の写しを開いているか */
export const copyMode = !!params?.has(COPY_PARAM)
/** お試しで開いているか（写しを開いているときは、お試しではない） */
export const trialMode = !copyMode && !!params?.has(TRIAL_PARAM)
/** 学生の原稿とは別の入れ物で開いているか（お試し・原稿の写し。ドライブにつながず、はじめての案内も出さない） */
export const apartMode = trialMode || copyMode

/** この端末に保存する名前（お試しでは、後ろに -trial、原稿の写しでは -copy を付ける） */
export const scoped = (name: string): string => (copyMode ? `${name}-copy` : trialMode ? `${name}-trial` : name)
