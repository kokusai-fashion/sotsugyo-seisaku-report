import type { YearConfig } from '../config'
import { usable } from '../config/remote'
import { readDraftCopy, type DraftCopy } from '../drive/draftCopy'
import { COPY_PARAM } from '../model/scope'
import { FROM_ADMIN, NONCE_PATTERN } from '../template/protocol'

/**
 * 原稿の写し（学生のツールを ?copy=1 で、別のタブに開いたもの。先生が管理ページの点検表の「原稿」から、学生の原稿を見るだけで開く：
 * 依頼者の選択 2026-12-08 mockups/v137）と、管理ページのやり取り。管理ページは「原稿」を押したときに別のタブを開き、ブラウザの postMessage で、
 * 年度の設定と写し（drive/draftCopy.ts の JSON の文字）と、点検表の氏名・学籍番号を渡す。
 *
 * 守ること（お試し：src/trial/protocol.ts と同じ決まり）：
 * - 管理ページは、ツールの場所から、開いたタブが送った、開くたびに作る合言葉（nonce）の付いた返事だけを受け取る
 * - ツールは、管理ページの場所（isAllowedParentOrigin）から、このタブを開いた窓（window.opener）が送った「copy」だけを受け取る
 * - 写しは、管理ページのサーバーが、管理者とそのコースの先生にだけ渡す（getDraftCopy。PDF の控えと同じ）
 * - 写しは、学生の原稿・ドライブ・先生のフォルダには何も触れない。保存は、このブラウザの別の名前の入れ物だけ（src/model/scope.ts）
 */

/** ツールからの返事の送り主の印 */
export const FROM_COPY = 'sotsugyo-copy'
/** 管理ページが開くタブの名前（ほかの学生の「原稿」を押すと、同じタブで開き直す） */
export const COPY_WINDOW = 'sotsugyo-copy'

/** 管理ページからツールへ渡すもの */
export interface CopyPayload {
  /** 原稿の年度の設定（点検表の年度） */
  config: YearConfig
  /** 写し（drive/draftCopy.ts の JSON の文字） */
  draft: string
  /** 点検表の氏名と学籍番号（上の帯に出す） */
  name: string
  studentId: string
}

export interface CopyMessage {
  source: typeof FROM_ADMIN
  type: 'copy'
  nonce: string
  payload: CopyPayload
}

/** ツールから管理ページへの返事（受け取った） */
export interface CopyAck {
  source: typeof FROM_COPY
  type: 'ack'
  nonce: string
}

/** 受け取って、形を確かめたもの */
export interface OpenedCopy {
  config: YearConfig
  copy: DraftCopy
  name: string
  studentId: string
}

/** 開くたびの合言葉を入れる URL の名前（?copy=1&k=…）。ツールは、この合言葉の付いた写しだけを受け取り、読み込み直したときは置いてある写しで開く */
export const COPY_KEY_PARAM = 'k'

/**
 * ツールの URL から、原稿の写しを開く URL（?copy=1&k=合言葉）と、その場所（origin）。
 * 合言葉を URL に入れるのは、同じタブで続けてほかの学生の「原稿」を押したとき、前の学生の写し（送り直しの途中のもの・置いてあるもの）で開かないため
 */
export function copyToolUrls(base: string, nonce: string): { href: string; origin: string } {
  const url = new URL(base)
  url.search = ''
  url.hash = ''
  url.searchParams.set(COPY_PARAM, '1')
  url.searchParams.set(COPY_KEY_PARAM, nonce)
  return { href: url.href, origin: url.origin }
}

/** このタブの URL の合言葉（なければ ''） */
export function copyKeyOf(search: string): string {
  const k = new URLSearchParams(search).get(COPY_KEY_PARAM) ?? ''
  return NONCE_PATTERN.test(k) ? k : ''
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v.trim() : null)

/** 受け取ったもの（copy の中身）の形を確かめる（崩れていたら null） */
export function readCopyPayload(raw: unknown): OpenedCopy | null {
  if (!isObj(raw)) return null
  const config = usable(raw.config)
  const copy = readDraftCopy(raw.draft)
  const name = text(raw.name, 100)
  const studentId = text(raw.studentId, 40)
  return config && copy && name !== null && studentId !== null ? { config, copy, name, studentId } : null
}

/** ツールが受け取ってよい知らせか（形だけ。送り主の場所と窓は、受け取る側で確かめる） */
export function isCopyMessage(data: unknown): data is { source: typeof FROM_ADMIN; type: 'copy'; nonce: string; payload: unknown } {
  return isObj(data) && data.source === FROM_ADMIN && data.type === 'copy' && typeof data.nonce === 'string' && NONCE_PATTERN.test(data.nonce)
}

/** 上の帯の「いつの原稿か」（例：12月10日 14:05 に PDF を作ったとき） */
export function copyWhen(copy: Pick<DraftCopy, 'kind' | 'at'>): string {
  const d = new Date(copy.at)
  const time = `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  return copy.kind === 'pdf' ? `${time} に PDF を作ったとき` : copy.kind === 'check' ? `${time} に確かめ用の PDF を作ったとき` : `${time} にツールを開いたとき`
}
