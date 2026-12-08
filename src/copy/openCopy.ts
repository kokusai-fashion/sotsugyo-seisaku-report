import type { YearConfig } from '../config'
import type { DraftCopy } from '../drive/draftCopy'
import { loadValue, putImage, removeUnusedImages, saveReport, saveValue, usedImageIds, type StoredImage } from '../model/storage'
import { isAllowedParentOrigin } from '../template/protocol'
import { TrialMissingError } from '../trial/openTrial'
import { copyKeyOf, FROM_COPY, isCopyMessage, readCopyPayload, type CopyAck, type OpenedCopy } from './protocol'

/**
 * 原稿の写し（?copy=1）のツールの側（やり取りの決まりは protocol.ts）。
 * 管理ページから受け取った年度の設定と写しを、このブラウザの写しの入れ物（src/model/scope.ts）に置き、そこから開く。
 * 受け取るのは、このタブの URL の合言葉（?copy=1&k=…）の付いた写しだけ。読み込み直したとき（同じ合言葉）は、置いてある写しで開く。
 * 開くたびに、受け取った写しのまま開く（見るだけ。ここで書き換えた分は、読み込み直すと消える）。
 * 写真は、写しに入っている大きさの灰色の枠にする（ページの割り付けは、学生の PDF と同じになる）
 */

/** 受け取ったものを置く名前（原稿の入れ物の中。原稿とは別の名前） */
const COPY_KEY = 'copy'
/** はじめて開いたとき、管理ページから受け取るのを待つ時間 */
const WAIT_MS = 30000
/** 写しに大きさのない写真（学生の端末にまだなかった）の枠 */
const DEFAULT_SIZE = { w: 1200, h: 900 }
/** 灰色の枠の画像の、長い辺の画素（大きさの数字は、もとの写真のまま） */
const GRAY_MAX_PX = 1200

let received: unknown = null
const listeners = new Set<(raw: unknown) => void>()

/** 原稿の写しが開けない（管理ページから開いていない・受け取れなかった）。画面の知らせは、お試しと同じ形で出す */
export class CopyMissingError extends TrialMissingError {
  constructor() {
    super()
    this.message = '原稿の写しは、管理ページの点検表の「原稿」から開いてください'
  }
}

/**
 * 聞き始める（読み込んですぐ：main.tsx。管理ページは、返事があるまで送り直す）。
 * 受け取るのは、このタブを開いた窓が、決まった場所から送った、形の正しい「copy」だけ。受け取ったら、その場所にだけ返事をする
 */
export function startCopyBridge(dev: boolean): void {
  window.addEventListener('message', (e: MessageEvent) => {
    const opener = window.opener as Window | null
    if (!opener || e.source !== opener || !isAllowedParentOrigin(e.origin, dev) || !isCopyMessage(e.data)) return
    // 前に押した学生の写し（合言葉が違う）は受け取らない
    const key = copyKeyOf(location.search)
    if (!key || e.data.nonce !== key || !readCopyPayload(e.data.payload)) return
    opener.postMessage({ source: FROM_COPY, type: 'ack', nonce: e.data.nonce } satisfies CopyAck, e.origin)
    // 送り直された同じものは、1回だけ受け取る
    if (received) return
    received = e.data.payload
    for (const listener of listeners) listener(received)
  })
}

/** 管理ページから受け取るのを待つ（管理ページから開いていない・閉じた・待つ時間を過ぎたら null） */
function waitForPayload(ms: number): Promise<unknown> {
  if (received) return Promise.resolve(received)
  const opener = window.opener as Window | null
  if (!opener || opener.closed) return Promise.resolve(null)
  return new Promise((resolve) => {
    const done = (raw: unknown) => {
      clearTimeout(timer)
      listeners.delete(done)
      resolve(raw)
    }
    const timer = window.setTimeout(() => done(null), ms)
    listeners.add(done)
  })
}

/** 灰色の枠の画像（大きさは、もとの写真の画素。画像そのものは長い辺 GRAY_MAX_PX までに縮める） */
async function grayImage(id: string, w: number, h: number): Promise<StoredImage> {
  const scale = Math.min(1, GRAY_MAX_PX / Math.max(w, h))
  const cw = Math.max(1, Math.round(w * scale))
  const ch = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const f = Math.max(8, Math.round(Math.min(cw, ch) / 9))
    ctx.fillStyle = '#d5d9df'
    ctx.fillRect(0, 0, cw, ch)
    ctx.setLineDash([f / 2, f / 3])
    ctx.strokeStyle = '#b9bec7'
    ctx.lineWidth = Math.max(2, f / 12)
    ctx.strokeRect(f / 4, f / 4, cw - f / 2, ch - f / 2)
    ctx.fillStyle = '#7c828d'
    ctx.font = `${f}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('写真', cw / 2, ch / 2)
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return { id, blob: blob ?? new Blob([], { type: 'image/png' }), widthPx: w, heightPx: h }
}

/** 原稿に使っている写真を、すべて灰色の枠にして置く（前に開いたほかの学生の写真は消す） */
async function storeGrayImages(copy: DraftCopy): Promise<void> {
  const sizes = new Map(copy.images.map((img) => [img.id, img]))
  const ids = [...new Set(usedImageIds(copy.report))]
  for (const id of ids) {
    const size = sizes.get(id) ?? DEFAULT_SIZE
    await putImage(await grayImage(id, size.w, size.h))
  }
  await removeUnusedImages(copy.report)
}

let opened: OpenedCopy | null = null
const infoListeners = new Set<() => void>()

/** 開いている写しの、上の帯に出すこと（まだ開いていなければ null） */
export function copyInfo(): OpenedCopy | null {
  return opened
}

export function subscribeCopyInfo(listener: () => void): () => void {
  infoListeners.add(listener)
  return () => infoListeners.delete(listener)
}

/**
 * 原稿の写しを開く準備：受け取った（置いてある）年度の設定を返し、写しの原稿と灰色の写真を置く（開くたびに写しのまま）。
 * 年度の設定は、学生のツールの読み込み（config/remote.ts の startConfigLoad）と同じ形で返す。開けなければ CopyMissingError
 */
export async function openCopy(): Promise<{ cached: YearConfig; remote: Promise<YearConfig | null> }> {
  const key = copyKeyOf(location.search)
  if (!key) throw new CopyMissingError()
  // 置いてあるもの（読み込み直した）は、同じ合言葉のときだけ使う
  const stored = await loadValue(COPY_KEY)
  const storedRaw = stored && typeof stored === 'object' && (stored as { key?: unknown }).key === key ? (stored as { payload?: unknown }).payload : null
  const storedCopy = readCopyPayload(storedRaw)
  const raw = storedCopy ? storedRaw : await waitForPayload(WAIT_MS)
  const payload = readCopyPayload(raw)
  if (!payload) throw new CopyMissingError()
  if (!storedCopy) await saveValue(COPY_KEY, { key, payload: raw })
  await storeGrayImages(payload.copy)
  await saveReport(payload.copy.report)
  opened = payload
  for (const listener of infoListeners) listener()
  return { cached: payload.config, remote: Promise.resolve(payload.config) }
}
