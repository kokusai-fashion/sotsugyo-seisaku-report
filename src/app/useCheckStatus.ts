import { useCallback, useEffect, useRef, useState } from 'react'
import { postStudentApi, readCheckRow, readLastPdf, registerKey, registerPayload, shouldBackfillPdfErrors, type CheckStatus } from '../drive/checkStatus'
import { draftCopyOf, draftCopyText } from '../drive/draftCopy'
import type { PdfErrors } from '../drive/pdfCopy'
import type { DriveSync } from '../drive/driveSync'
import { scoped } from '../model/scope'
import { allImages } from '../model/storage'
import type { Report } from '../model/types'

/** 送り先：年度の設定・PDF の控えと同じ、学科の Apps Script の窓口 */
const API_URL = import.meta.env.VITE_CONFIG_API_URL as string | undefined

/** 開いたままのタブで、点検表を読み直す間（ほかのタブから戻ってきたとき。先生が点検表を書いたのを拾う） */
const STALE_MS = 10 * 60 * 1000

const statusKey = (report: Report) => scoped(`sotsugyo-seisaku-report-check-status:${report.fiscalYear}:${report.basicInfo.studentId.trim()}`)
const registeredKey = () => scoped('sotsugyo-seisaku-report-check-registered')
/** 学生ごと（共用のパソコンで、ほかの学生の分と混ざらないように） */
const touchedKey = (report: Report) => scoped(`sotsugyo-seisaku-report-check-touched:${report.fiscalYear}:${report.basicInfo.studentId.trim()}`)
/** だれの答えか（年度・学籍番号・コース） */
const whoOf = (report: Report | null) => (report ? `${report.fiscalYear}:${report.basicInfo.studentId.trim()}:${report.basicInfo.courseId}` : '')
/** 学籍番号を打っている途中は聞かない（打ち終えて少し待ってから。見直しで分かった：前は1字ごとに窓口に聞いていた） */
const SETTLE_MS = 1200
/** 前の PDF のエラーをあとから送るとき、紙面の組み上がり（ページの確かめ）を待つ間隔と回数（2秒ごと、2分まで） */
const ERRORS_WAIT_MS = 2000
const ERRORS_TRIES = 60

function readCache(report: Report): CheckStatus | null {
  try {
    const raw = localStorage.getItem(statusKey(report))
    if (!raw) return null
    const v = JSON.parse(raw) as { row?: unknown; at?: unknown; staff?: unknown }
    return typeof v.at === 'string' ? { row: readCheckRow(v.row), at: v.at, ...(v.staff === true ? { staff: true } : {}) } : null
  } catch {
    return null
  }
}

/**
 * 先生の許可の仕組み（点検表）の、自分の行を読む（依頼者の選択 2026-11-04。docs/設計_許可の仕組み.md）。
 * - ログインして使っているときだけ聞く（この端末だけに保存するとき・?nodrive・ドライブ保存を止めているときは聞かない。前の答えを使う）
 * - 開いたとき（ログインできたとき）・学籍番号やコースが変わったとき・「確かめ直す」・ほかのタブから10分以上たって戻ったときに読み直す
 * - 学生の名簿：コースと氏名の4つの欄がそろったとき・変わったときに入れる（先生の点検表は、この名簿から作る）
 * - 最終提出の許可のあとに原稿を書き換えたら、1日1回まで知らせる（点検表の「知らせ」に出る）
 * - 先生が管理ページで学生の所属を直したら、点検表の様子を聞いたときに受け取る（onGroup。名簿の所属が、原稿の所属より新しく決めたものなら。
 *   依頼者の選択 2026-11-09：学生が間違えて選んだときに、先生も直せる）
 * - 名簿の最後の PDF に、残っていたエラーが書いていない（2026-12-07 より前のツールで作った）とき、その PDF のあと原稿を変えていなければ、
 *   今のエラー（errorsNow。紙面が組み上がるまで待つ）を送る。先生の点検表に「エラー 3件」が出る（依頼者の選択 2026-12-07）。学生の画面には何も出さない
 * - PDF を作ったことがあるのに、名簿に原稿の写しがない（2026-12-08 より前のツールで作った）とき、今の原稿の写しを1回送る
 *   （紙面が組み上がるまで待つ。写真がそろってから。先生が点検表の「原稿」から見る：依頼者の選択 2026-12-08）。学生の画面には何も出さない
 * 答えはこの端末に覚えておく（つながらないときは前の答え）
 * signedIn：ログインして、どの原稿で始めるかが決まったあと（DriveState の started）。決まる前に聞くと、この端末に残っていた古い原稿
 * （本文が空など）を写しとして送り、名簿にも古い氏名・コースで入れることがあった（2026-12-17）
 */
export function useCheckStatus(
  drive: DriveSync | null,
  signedIn: boolean,
  enabled: boolean,
  report: Report | null,
  onGroup?: (group: string, at: string) => void,
  errorsNow?: () => PdfErrors | null,
) {
  const [status, setStatus] = useState<CheckStatus | null>(() => (report ? readCache(report) : null))
  const reportRef = useRef(report)
  const onGroupRef = useRef(onGroup)
  const errorsNowRef = useRef(errorsNow)
  useEffect(() => {
    reportRef.current = report
    onGroupRef.current = onGroup
    errorsNowRef.current = errorsNow
  })
  /** 前の PDF のエラーを送りかけた PDF（受け取った日時。開いている間に1回だけ） */
  const backfilled = useRef(new Set<string>())
  /** 原稿の写しを送りかけた学生（年度・学籍番号・コース。開いている間に1回だけ） */
  const draftSent = useRef(new Set<string>())
  /** 名簿へ送っている途中・書き換えの知らせを送っている途中（重ねて送らない） */
  const registering = useRef(false)
  const touching = useRef(false)
  const ready = !!drive && signedIn && enabled && !!API_URL
  // 学籍番号・コースが変わってから少し待った値（打っている途中で聞かない・答えを替えない）
  const liveWho = whoOf(report)
  const [who, setWho] = useState(liveWho)
  useEffect(() => {
    if (liveWho === who) return
    const timer = window.setTimeout(() => setWho(liveWho), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [liveWho, who])

  // 学籍番号が変わったら、その学生の前の答えに替える
  useEffect(() => {
    if (reportRef.current) setStatus(readCache(reportRef.current))
  }, [who])

  /** 窓口に聞く。答えられなかったら null（前の答えのまま） */
  const refresh = useCallback(async (): Promise<CheckStatus | null> => {
    const r = reportRef.current
    if (!ready || !drive || !API_URL || !r || !r.basicInfo.studentId.trim()) return null
    const token = await drive.copyToken()
    if (!token) return null
    const asked = whoOf(r)
    try {
      const answer = await postStudentApi<{ row?: unknown; group?: unknown; groupAt?: unknown; staff?: unknown; pdf?: unknown }>(API_URL, { action: 'checkStatus', token: token.accessToken, year: r.fiscalYear, studentId: r.basicInfo.studentId.trim(), courseId: r.basicInfo.courseId })
      // 聞いている間に、学生・コースが変わった（アカウントを替えたなど）：前の学生の答えを使わない
      if (whoOf(reportRef.current) !== asked) return null
      const next: CheckStatus = { row: readCheckRow(answer.row), at: new Date().toISOString(), ...(answer.staff === true ? { staff: true } : {}), pdf: readLastPdf(answer.pdf) }
      setStatus(next)
      // 前の PDF のエラーが名簿にないとき：その PDF のあと原稿を変えていなければ、今のエラーを送る（開いている間に1回）
      const last = next.pdf
      if (last && shouldBackfillPdfErrors(last, reportRef.current?.updatedAt ?? '') && !backfilled.current.has(last.at)) {
        backfilled.current.add(last.at)
        void (async () => {
          let errors: PdfErrors | null = null
          for (let i = 0; i < ERRORS_TRIES && !errors; i++) {
            errors = errorsNowRef.current?.() ?? null
            if (!errors) await new Promise((done) => setTimeout(done, ERRORS_WAIT_MS))
          }
          const now = reportRef.current
          // 待っている間に書き始めた・学生が変わった：送らない（今のエラーは、その PDF のときと違うかもしれない）
          if (!errors || !now || whoOf(now) !== asked || !shouldBackfillPdfErrors(last, now.updatedAt)) return
          try {
            const again = await drive.copyToken()
            if (!again) return
            await postStudentApi(API_URL, { action: 'pdfErrors', token: again.accessToken, year: now.fiscalYear, studentId: now.basicInfo.studentId.trim(), pdfAt: last.at, errorCount: errors.count, errors: errors.items })
            setStatus((s) => (s?.pdf?.at === last.at ? { ...s, pdf: { ...s.pdf, errorsKnown: true } } : s))
          } catch (e) {
            console.warn('前の PDF のエラーを送れませんでした：', e instanceof Error ? e.message : e)
          }
        })()
      }
      // 名簿に原稿の写しがない（PDF はある）：紙面が組み上がってから、今の原稿の写しを送る（開いている間に1回）
      if (last && last.draft === false && !draftSent.current.has(asked)) {
        draftSent.current.add(asked)
        void (async () => {
          let ready = false
          for (let i = 0; i < ERRORS_TRIES && !ready; i++) {
            ready = !!errorsNowRef.current?.()
            if (!ready) await new Promise((done) => setTimeout(done, ERRORS_WAIT_MS))
          }
          const now = reportRef.current
          if (!ready || !now || whoOf(now) !== asked) return
          try {
            const draft = draftCopyText(draftCopyOf(now, await allImages(), 'open'))
            const again = draft ? await drive.copyToken() : null
            if (!draft || !again) return
            await postStudentApi(API_URL, { action: 'draftCopy', token: again.accessToken, year: now.fiscalYear, studentId: now.basicInfo.studentId.trim(), draft })
            setStatus((s) => (s?.pdf ? { ...s, pdf: { ...s.pdf, draft: true } } : s))
          } catch (e) {
            console.warn('原稿の写しを送れませんでした：', e instanceof Error ? e.message : e)
          }
        })()
      }
      // 名簿の所属が、原稿の所属より新しく決めたもの（先生が直した）なら受け取る
      const group = typeof answer.group === 'string' ? answer.group : ''
      const groupAt = typeof answer.groupAt === 'string' ? answer.groupAt : ''
      const mine = reportRef.current?.basicInfo
      if (mine && group && groupAt && group !== (mine.group ?? '') && groupAt > (mine.groupAt ?? '')) onGroupRef.current?.(group, groupAt)
      try {
        localStorage.setItem(statusKey(r), JSON.stringify(next))
      } catch {
        // 覚えられなくても、今の画面では使える
      }
      return next
    } catch (e) {
      console.warn('点検表を読めませんでした：', e instanceof Error ? e.message : e)
      return null
    }
  }, [ready, drive])

  // 開いたとき（ログインできたとき）・学生やコースが変わったとき
  useEffect(() => {
    if (ready && who) void refresh()
  }, [ready, who, refresh])

  // ほかのタブ・アプリから戻ってきたとき（前に聞いてから10分以上）
  useEffect(() => {
    if (!ready) return
    const back = () => {
      if (document.visibilityState !== 'visible') return
      const r = reportRef.current
      const last = r ? readCache(r)?.at : undefined
      if (!last || Date.now() - new Date(last).getTime() > STALE_MS) void refresh()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [ready, refresh])

  // 学生の名簿に入れる（コースと氏名の4つの欄がそろったとき・変わったとき）
  const nameKey = report ? registerKey(report) : ''
  useEffect(() => {
    const r = reportRef.current
    if (!ready || !drive || !API_URL || !r) return
    let sent = ''
    try {
      sent = localStorage.getItem(registeredKey()) ?? ''
    } catch {
      // 覚えていなければ、送り直す
    }
    if (sent === nameKey) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const token = await drive.copyToken()
      const payload = token && reportRef.current ? registerPayload(token.accessToken, reportRef.current) : null
      if (!payload || cancelled) return
      if (registering.current) return
      registering.current = true
      try {
        await postStudentApi(API_URL, payload)
        // 送っている間に氏名が変わっていたら、送り終えたことにしない（変わった分を、このあとまた送る）
        if (reportRef.current && registerKey(reportRef.current) === nameKey) localStorage.setItem(registeredKey(), nameKey)
        // 名簿に入ったら、点検表の行も読み直す（点検表に載るのは、管理側の仕掛けが写したあと）
        void refresh()
      } catch (e) {
        console.warn('学生の名簿に入れられませんでした：', e instanceof Error ? e.message : e)
      } finally {
        registering.current = false
      }
    }, 1500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [ready, drive, nameKey, refresh])

  // 最終提出の許可のあとに書き換えた：1日1回まで知らせる（送れなくても、その日はもう送らない。送っている間は重ねない）
  const finalAt = status?.row?.finalOk?.at ?? ''
  const updatedAt = report?.updatedAt ?? ''
  useEffect(() => {
    const r = reportRef.current
    if (!ready || !drive || !API_URL || !r || !finalAt || !updatedAt || touching.current) return
    if (new Date(updatedAt).getTime() <= new Date(finalAt).getTime()) return
    const today = new Date().toDateString()
    try {
      if (localStorage.getItem(touchedKey(r)) === today) return
      localStorage.setItem(touchedKey(r), today)
    } catch {
      return
    }
    touching.current = true
    void (async () => {
      try {
        const token = await drive.copyToken()
        if (!token) return
        await postStudentApi(API_URL, { action: 'touchAfterFinal', token: token.accessToken, year: r.fiscalYear, studentId: r.basicInfo.studentId.trim(), at: updatedAt })
      } catch (e) {
        console.warn('書き換えたことを知らせられませんでした：', e instanceof Error ? e.message : e)
      } finally {
        touching.current = false
      }
    })()
  }, [ready, drive, finalAt, updatedAt])

  return { status, refresh, ready }
}
