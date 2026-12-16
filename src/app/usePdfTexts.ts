import { useEffect, useMemo, useRef } from 'react'
import { postStudentApi } from '../drive/checkStatus'
import { readDraftCopy } from '../drive/draftCopy'
import type { DriveSync } from '../drive/driveSync'
import { scoped } from '../model/scope'
import { loadValue, saveValue } from '../model/storage'
import type { Report } from '../model/types'
import { addCopiedText, addPdfText, mergePdfTexts, parsePdfTexts, PDF_TEXTS_KEY, sameDay, type PdfText, type PdfTexts } from '../pdf/pdfTexts'

/** 送り先：年度の設定・PDF の控えと同じ、学科の Apps Script の窓口（自分の原稿の写しを受け取る：myDraft） */
const API_URL = import.meta.env.VITE_CONFIG_API_URL as string | undefined
/** 先生のフォルダの写しを受け取った・確かめた、最後の PDF の日時（学生ごと。同じ PDF のことで何度も聞かない） */
const copiedKey = (report: Report) => scoped(`sotsugyo-seisaku-report-pdf-texts-copied:${report.fiscalYear}:${report.basicInfo.studentId.trim()}`)

/**
 * 「すべてのページ」で PDF を作ったときの文を覚えておく（pdf/pdfTexts.ts。直したところに色を付ける PDF の比べる元。依頼者の選択 2026-12-15）。
 * この端末の入れ物に置き、ドライブにログインして使っているときは、自分のドライブの「卒業制作報告書」フォルダの別のファイルにも置く
 * （ほかの端末で作った PDF の分と合わせる）。学生の画面には何も出さない。置けなかったら、開発ツールのコンソールにだけ書く
 * （次に PDF を作ったときに、この端末の分と合わせて置き直す）。
 * ページを選んで作った確かめ用の PDF では覚えない（app/ExportDialog.tsx は、すべてのページのときだけ onBuilt を呼ぶ）
 * お試し（管理ページの「学生の画面を試す」）でも覚える：入れ物はお試しの分（model/scope.ts の scoped）で、ドライブにはつながない。「見本に戻す」で消す
 */
export function usePdfTexts(drive: DriveSync | null, enabled: boolean) {
  const enabledRef = useRef(enabled)
  useEffect(() => {
    enabledRef.current = enabled
  }, [enabled])
  /** 続けて PDF を作っても、前のを置き終えてから（この端末の入れ物を読み書きする順番が入れ替わらないように） */
  const queue = useRef<Promise<void>>(Promise.resolve())
  /** 先生のフォルダの写しを聞いている・聞いた PDF（開いている間） */
  const asking = useRef(new Set<string>())

  return useMemo(() => {
    /** この端末の入れ物に置き、ドライブの分と合わせて置き直す */
    const place = async (mine: PdfTexts) => {
      await saveValue(PDF_TEXTS_KEY, mine)
      if (!drive || !enabledRef.current || !drive.canSavePdf) return
      const placed = await drive.updatePdfTexts((current) => JSON.stringify(mergePdfTexts(mine, parsePdfTexts(current))))
      const merged = placed ? parsePdfTexts(placed) : null
      if (merged) await saveValue(PDF_TEXTS_KEY, merged)
    }
    const remember = async (report: Report, at: Date, pages: number) => {
      try {
        await place(addPdfText(parsePdfTexts(await loadValue(PDF_TEXTS_KEY)), report, at, pages))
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
    /**
     * 先生のフォルダの原稿の写し（最後に「すべてのページ」で PDF を作ったときの原稿）を受け取って、比べる元に足す（依頼者 2026-12-15：
     * 文を覚え始める前に作った PDF＝前回の提出と比べられるように。色を付けるスイッチの入ったコースだけ：App.tsx）。
     * 学生が次に PDF を作ると写しが新しくなるので、開いたとき（点検表の自分の行を読んだとき）に受け取る。
     * その日の分をもう覚えていれば聞かない。ツールを開いたときの写し（kind: 'open'。PDF のときの原稿ではない）は使わない。
     * 同じ PDF（lastAt）のことは、この端末で1回だけ。学生の画面には何も出さない
     */
    const copyFromTeacher = async (report: Report, lastAt: string) => {
      const studentId = report.basicInfo.studentId.trim()
      if (!drive || !enabledRef.current || !API_URL || !studentId) return
      try {
        if (localStorage.getItem(copiedKey(report)) === lastAt) return
      } catch {
        return
      }
      const done = () => {
        try {
          localStorage.setItem(copiedKey(report), lastAt)
        } catch {
          // 覚えられなければ、次に開いたときにもう一度聞く
        }
      }
      try {
        if ((await load(studentId)).some((t) => sameDay(t.at, lastAt))) return done()
        const token = await drive.copyToken()
        if (!token) return
        const answer = await postStudentApi<{ draft?: unknown }>(API_URL, { action: 'myDraft', token: token.accessToken, year: report.fiscalYear, studentId })
        const copy = typeof answer.draft === 'string' ? readDraftCopy(answer.draft) : null
        const copied = copy?.report.basicInfo.studentId.trim() ?? ''
        if (copy && copy.kind === 'pdf' && (!copied || copied === studentId)) {
          // 置くのは、PDF を作ったときの分と同じ順番待ちで（入れ物の読み書きが入れ替わらないように）
          const write = queue.current.then(async () => place(addCopiedText(parsePdfTexts(await loadValue(PDF_TEXTS_KEY).catch(() => null)), copy.report, copy.at)))
          queue.current = write.catch(() => {})
          await write
        }
        done()
      } catch (e) {
        console.warn('先生のフォルダの原稿の写しを、比べる元に足せませんでした：', e instanceof Error ? e.message : e)
      }
    }
    return {
      copyFromTeacher: (report: Report, lastAt: string) => {
        // 開いている間に、同じ PDF のことで重ねて聞かない
        const key = `${copiedKey(report)}:${lastAt}`
        if (asking.current.has(key)) return
        asking.current.add(key)
        void copyFromTeacher(report, lastAt)
      },
      /** すべてのページの PDF ができたとき（その時の原稿と、PDF のページの数。後ろで置く） */
      onBuilt: (report: Report, pages: number) => {
        const at = new Date()
        queue.current = queue.current.then(() => remember(report, at, pages))
      },
      load,
    }
  }, [drive])
}
