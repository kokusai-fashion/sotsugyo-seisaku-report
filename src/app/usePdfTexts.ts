import { useEffect, useMemo, useRef } from 'react'
import type { DriveSync } from '../drive/driveSync'
import { loadValue, saveValue } from '../model/storage'
import type { Report } from '../model/types'
import { addPdfText, mergePdfTexts, parsePdfTexts, PDF_TEXTS_KEY, type PdfText } from '../pdf/pdfTexts'

/**
 * 「すべてのページ」で PDF を作ったときの文を覚えておく（pdf/pdfTexts.ts。直したところに色を付ける PDF の比べる元。依頼者の選択 2026-12-15）。
 * この端末の入れ物に置き、ドライブにログインして使っているときは、自分のドライブの「卒業制作報告書」フォルダの別のファイルにも置く
 * （ほかの端末で作った PDF の分と合わせる）。学生の画面には何も出さない。置けなかったら、開発ツールのコンソールにだけ書く
 * （次に PDF を作ったときに、この端末の分と合わせて置き直す）。
 * ページを選んで作った確かめ用の PDF では覚えない（app/ExportDialog.tsx は、すべてのページのときだけ onBuilt を呼ぶ）
 */
export function usePdfTexts(drive: DriveSync | null, enabled: boolean) {
  const enabledRef = useRef(enabled)
  useEffect(() => {
    enabledRef.current = enabled
  }, [enabled])
  /** 続けて PDF を作っても、前のを置き終えてから（この端末の入れ物を読み書きする順番が入れ替わらないように） */
  const queue = useRef<Promise<void>>(Promise.resolve())

  return useMemo(() => {
    const remember = async (report: Report, at: Date, pages: number) => {
      try {
        const mine = addPdfText(parsePdfTexts(await loadValue(PDF_TEXTS_KEY)), report, at, pages)
        await saveValue(PDF_TEXTS_KEY, mine)
        if (!drive || !enabledRef.current || !drive.canSavePdf) return
        const placed = await drive.updatePdfTexts((current) => JSON.stringify(mergePdfTexts(mine, parsePdfTexts(current))))
        const merged = placed ? parsePdfTexts(placed) : null
        if (merged) await saveValue(PDF_TEXTS_KEY, merged)
      } catch (e) {
        console.warn('PDF を作ったときの文を覚えておけませんでした：', e instanceof Error ? e.message : e)
      }
    }
    /**
     * 覚えている文（新しい順）。この端末の分と、ドライブの分（ほかの端末で作った PDF）を合わせる。
     * 学籍番号の違う分（共用のパソコンで、ほかの学生が作った PDF）は出さない。ドライブを読めなければ、この端末の分だけ
     */
    const load = async (studentId: string): Promise<PdfText[]> => {
      await queue.current
      let mine = parsePdfTexts(await loadValue(PDF_TEXTS_KEY).catch(() => null))
      if (drive && enabledRef.current && drive.canSavePdf) {
        try {
          const other = parsePdfTexts(await drive.readPdfTexts())
          mine = mine ? mergePdfTexts(mine, other) : other
        } catch (e) {
          console.warn('ドライブの、PDF を作ったときの文を読めませんでした：', e instanceof Error ? e.message : e)
        }
      }
      const id = studentId.trim()
      if (!mine || (id && mine.studentId && mine.studentId !== id)) return []
      return mine.list
    }
    return {
      /** すべてのページの PDF ができたとき（その時の原稿と、PDF のページの数。後ろで置く） */
      onBuilt: (report: Report, pages: number) => {
        const at = new Date()
        queue.current = queue.current.then(() => remember(report, at, pages))
      },
      load,
    }
  }, [drive])
}
