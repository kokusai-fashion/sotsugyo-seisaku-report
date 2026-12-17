import { useEffect, useMemo, useRef } from 'react'
import { postStudentApi } from '../drive/checkStatus'
import type { DriveSync } from '../drive/driveSync'
import { draftCopyOf, draftCopyText, type DraftCopyKind } from '../drive/draftCopy'
import { PDF_COPY_MAX_BYTES, pdfCopyPayload, postPdfCopy, type PdfErrors } from '../drive/pdfCopy'
import { allImages } from '../model/storage'
import type { Report } from '../model/types'
import type { BuiltPdf } from '../pdf/exportPdf'

/** 送り先：年度の設定と同じ、学科の Apps Script の窓口 */
const API_URL = import.meta.env.VITE_CONFIG_API_URL as string | undefined

/** PDF を作ったときの原稿の写し（drive/draftCopy.ts。写真は大きさだけ）。作れなければ null（PDF の控えだけ送る） */
async function draftText(report: Report, kind: DraftCopyKind = 'pdf'): Promise<string | null> {
  try {
    return draftCopyText(draftCopyOf(report, await allImages(), kind))
  } catch (e) {
    console.warn('原稿の写しを作れませんでした：', e instanceof Error ? e.message : e)
    return null
  }
}

/**
 * 書き出した PDF の控えを、先生のドライブのフォルダに送る（drive/pdfCopy.ts）。原稿の写しも一緒に送る（drive/draftCopy.ts。依頼者の選択 2026-12-08）。
 * ドライブにログインして使っているときだけ（この端末だけに保存するとき・?nodrive・管理ページでドライブ保存を止めているときは送らない）。
 * 学生の画面には何も出さない（決まったこと）。混んでいる・つながらないときは、少し待って送り直す（drive/pdfCopy.ts）。それでも送れなかったら、開発ツールのコンソールにだけ書く。
 * - onStart：「PDF を保存する（作る）」を押したとき。許可が切れそうなら延ばしておく（パソコンだけ）
 * - onBuilt：PDF ができたとき。後ろで送る（保存・共有を待たせない）。許可が切れていたら、ログインし直すまで待つ（いちばん新しい PDF だけ）。
 *   作ったときに残っていたエラーも一緒に送る（点検表の「知らせ」の「エラー 3件」）
 * - onClosed：PDF の窓を閉じたとき。許可が切れて待っていたら、「もう一度ログイン」の窓を出す
 * - onChecked：確かめ用の PDF（ページを選んだ・色を付けた）ができたとき。PDF は送らず、原稿の写しだけを送る（kind: 'check'。依頼者の選択 2026-12-17：
 *   抄録のページだけを PDF にして出した学生の抄録が、点検表の「原稿」で見えなかった）。許可が切れていたら送らない（次に PDF を作ったときに届く）
 */
export function usePdfCopy(drive: DriveSync | null, enabled: boolean) {
  /** 許可が切れていて、まだ送れていない控え */
  const waiting = useRef<{ pdf: Blob; report: Report; errors: PdfErrors } | null>(null)
  const enabledRef = useRef(enabled)
  useEffect(() => {
    enabledRef.current = enabled
    if (!enabled) waiting.current = null
  }, [enabled])

  const copier = useMemo(() => {
    const send = async (pdf: Blob, report: Report, errors: PdfErrors) => {
      if (!drive || !API_URL || !enabledRef.current) return
      if (pdf.size > PDF_COPY_MAX_BYTES) {
        console.warn(`PDF の控えを先生のフォルダに送りませんでした（大きすぎます：${Math.round(pdf.size / 1024 / 1024)}MB）`)
        return
      }
      const token = await drive.copyToken()
      if (!token) {
        waiting.current = { pdf, report, errors }
        return
      }
      waiting.current = null
      try {
        await postPdfCopy(API_URL, await pdfCopyPayload(token.accessToken, report, pdf, errors, await draftText(report)))
      } catch (e) {
        console.error('PDF の控えを先生のフォルダに送れませんでした：', e instanceof Error ? e.message : e)
      }
    }
    return {
      onStart: () => {
        if (drive && API_URL && enabledRef.current) drive.renewForExport()
      },
      onBuilt: (pdf: BuiltPdf, report: Report, errors: PdfErrors) => {
        void send(pdf.blob, report, errors)
      },
      onClosed: () => {
        if (waiting.current) drive?.noticeExpired()
      },
      onChecked: (report: Report) => {
        if (!drive || !API_URL || !enabledRef.current) return
        void (async () => {
          try {
            const token = await drive.copyToken()
            const draft = token ? await draftText(report, 'check') : null
            if (!token || !draft) return
            await postStudentApi(API_URL, { action: 'draftCopy', kind: 'check', token: token.accessToken, year: report.fiscalYear, studentId: report.basicInfo.studentId.trim(), draft })
          } catch (e) {
            console.warn('確かめ用の PDF の原稿の写しを送れませんでした：', e instanceof Error ? e.message : e)
          }
        })()
      },
      /** 許可が使えるようになったら（ログインし直した）、待っていた控えを送る */
      retry: () => {
        const w = waiting.current
        if (w && drive?.tokenValid) {
          waiting.current = null
          void send(w.pdf, w.report, w.errors)
        }
      },
    }
  }, [drive])

  useEffect(() => (drive ? drive.subscribe(copier.retry) : undefined), [drive, copier])
  return copier
}
