import { useCallback, useEffect, useRef } from 'react'
import type { YearConfig } from '../config'
import { COPY_WINDOW, copyToolUrls, FROM_COPY, type CopyMessage } from '../copy/protocol'
import { DEFAULT_TOOL_URL, FROM_ADMIN, newNonce } from '../template/protocol'
import { server } from './server'

/**
 * 点検表の「原稿」（依頼者の選択 2026-12-08 mockups/v137 案A）：学生のツールを ?copy=1 で別のタブに開き、
 * サーバーから読んだ原稿の写しと年度の設定を postMessage で渡す（やり取りの決まりは src/copy/protocol.ts）。
 * 写しは、サーバーが管理者とそのコースの先生にだけ渡す（getDraftCopy。PDF の控えと同じ）
 */

/** 学生のツールの場所（TrialSection.tsx と同じ。開発中・自動テスト用にまとめた版は、管理ページと同じ場所） */
const TOOL_URL: string = import.meta.env.DEV || import.meta.env.MODE === 'e2e' ? `${location.origin}/` : (import.meta.env.VITE_TOOL_URL as string | undefined) || DEFAULT_TOOL_URL

/** 開いたタブの返事を待つ時間（これを過ぎても返事がなければ、開けなかったと知らせる） */
const OPEN_TIMEOUT_MS = 30000
/** 返事があるまで、写しを送り直す間隔（タブの読み込みと、ツールが聞き始めるのが前後するため） */
const RESEND_MS = 500

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** 「原稿」を押したときに呼ぶもの（開けなかったときは onError に知らせる言葉） */
export function useDraftOpener(onError: (message: string) => void): (year: number, courseId: string, studentId: string, config: YearConfig) => void {
  /** いま送っている写し（ほかの学生の「原稿」を押したら、前のものは止める） */
  const current = useRef<(() => void) | null>(null)
  const errorRef = useRef(onError)
  useEffect(() => {
    errorRef.current = onError
  }, [onError])
  useEffect(() => () => current.current?.(), [])

  return useCallback((year: number, courseId: string, studentId: string, config: YearConfig) => {
    current.current?.()
    const nonce = newNonce()
    const { href, origin } = copyToolUrls(TOOL_URL, nonce)
    // 押したらすぐ開く（ブラウザが、押した直後でない新しいタブを止めるため）。写しは、読めしだい送る
    const win = window.open(href, COPY_WINDOW)
    if (!win) {
      errorRef.current('ブラウザが新しいタブを止めました。このページのポップアップを許可してから、もう一度押してください')
      return
    }
    let live = true
    let timer = 0
    let giveUp = 0
    const stop = () => {
      live = false
      clearInterval(timer)
      clearTimeout(giveUp)
      window.removeEventListener('message', onMessage)
      if (current.current === stop) current.current = null
    }
    // 返事は、ツールの場所の、開いたタブから来た、合言葉の合うものだけ
    function onMessage(e: MessageEvent) {
      if (e.origin !== origin || e.source !== win) return
      const data: unknown = e.data
      if (isObj(data) && data.source === FROM_COPY && data.type === 'ack' && data.nonce === nonce) stop()
    }
    window.addEventListener('message', onMessage)
    current.current = stop
    server.getDraftCopy(year, courseId, studentId).then(
      (file) => {
        if (!live) return
        const message: CopyMessage = { source: FROM_ADMIN, type: 'copy', nonce, payload: { config, draft: file.text, name: file.name, studentId: file.studentId } }
        const send = () => {
          if (win.closed) stop()
          else win.postMessage(message, origin)
        }
        send()
        timer = window.setInterval(send, RESEND_MS)
        giveUp = window.setTimeout(() => {
          stop()
          errorRef.current('原稿の写しのタブに、写しを渡せませんでした。もう一度「原稿」を押してください')
        }, OPEN_TIMEOUT_MS)
      },
      (e: unknown) => {
        if (!live) return
        stop()
        try {
          win.close()
        } catch {
          // 閉じられなくても、タブには「管理ページから開いてください」と出る
        }
        errorRef.current(e instanceof Error ? e.message : String(e))
      },
    )
  }, [])
}
