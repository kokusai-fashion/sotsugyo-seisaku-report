import { useMemo, useRef } from 'react'
import type { DriveSync } from '../drive/driveSync'
import { fetchMyDraft } from '../drive/myDraft'
import type { ReportEditor } from '../editor/reportEditor'
import { minorLevelsToRestore } from '../model/headingLevel'
import { scoped } from '../model/scope'

/** 写しと比べ終えた印（学生ごと・この端末で1回） */
const doneKey = (year: number, studentId: string) => scoped(`sotsugyo-seisaku-report-minor-restored:${year}:${studentId}`)

/**
 * 開き直すと小見出しが中見出しに戻っていた（2026-11-03〜12-17。model/migrate.ts。届いた声 1217-001）。
 * 先生のフォルダの原稿の写し（最後に PDF を作ったときの原稿）に小見出しが残っていれば、開いたときに小見出しに戻す
 * （同じ見出しで名前も同じもの。model/headingLevel.ts の minorLevelsToRestore）。戻したら、画面の下に「小見出しを元に戻しました（nか所）」。
 * 比べ終えたら、この端末ではもう聞かない（戻したあとで学生が自分で中見出しにしたものを、また戻さないように）。
 * 聞けなかったら、次に開いたときにもう一度。依頼者の選択 2026-12-17（mockups/v145：自動で戻す＋見出しの段を切り替える道具）
 */
export function useMinorRestore(drive: DriveSync | null) {
  const asking = useRef(new Set<string>())
  return useMemo(
    () => (editor: ReportEditor, lastAt: string) => {
      const report = editor.getSnapshot().report
      const studentId = report.basicInfo.studentId.trim()
      if (!drive || !studentId) return
      const key = doneKey(report.fiscalYear, studentId)
      try {
        if (localStorage.getItem(key) || asking.current.has(key)) return
      } catch {
        return
      }
      asking.current.add(key)
      void (async () => {
        try {
          const copy = await fetchMyDraft(drive, report.fiscalYear, studentId, lastAt)
          // 受け取るあいだに、ほかの学生の原稿に替わっていたら、何もしない
          const now = editor.getSnapshot().report
          if (now.basicInfo.studentId.trim() !== studentId) return
          if (copy) editor.restoreMinorHeadings(minorLevelsToRestore(now, copy.report))
          try {
            localStorage.setItem(key, new Date().toISOString())
          } catch {
            // 覚えられなければ、次に開いたときにもう一度比べる（戻したあとは、写しの小見出しが今も小見出しなので、何も戻さない）
          }
        } catch (e) {
          asking.current.delete(key)
          console.warn('原稿の写しの小見出しと比べられませんでした：', e instanceof Error ? e.message : e)
        }
      })()
    },
    [drive],
  )
}
