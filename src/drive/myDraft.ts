import { postStudentApi } from './checkStatus'
import { readDraftCopy, type DraftCopy } from './draftCopy'
import type { DriveSync } from './driveSync'

/** 送り先：年度の設定・PDF の控えと同じ、学科の Apps Script の窓口（自分の原稿の写しを受け取る：myDraft） */
const API_URL = import.meta.env.VITE_CONFIG_API_URL as string | undefined

/** 開いている間に受け取った写し（同じ PDF のことで、比べる元と小見出しを戻すのに2回聞かない） */
const asked = new Map<string, Promise<DraftCopy | null>>()

/**
 * 先生のフォルダの、自分の原稿の写し（最後に PDF を作ったときの原稿。サーバーの myDraft）。
 * lastAt：点検表の自分の行にある、最後の PDF の日時（変わったら聞き直す）。
 * 写しがない・ほかの学生の写し・読めない形なら null。ログインしていない・聞けなかったら、投げる（次に開いたときにまた聞く）
 */
export function fetchMyDraft(drive: DriveSync, year: number, studentId: string, lastAt: string): Promise<DraftCopy | null> {
  const id = studentId.trim()
  const key = `${year}:${id}:${lastAt}`
  const known = asked.get(key)
  if (known) return known
  const asking = (async () => {
    if (!API_URL || !id) return null
    const token = await drive.copyToken()
    if (!token) throw new Error('ログインしていません')
    const answer = await postStudentApi<{ draft?: unknown }>(API_URL, { action: 'myDraft', token: token.accessToken, year, studentId: id })
    const copy = typeof answer.draft === 'string' ? readDraftCopy(answer.draft) : null
    const copied = copy?.report.basicInfo.studentId.trim() ?? ''
    return copy && (!copied || copied === id) ? copy : null
  })()
  asked.set(key, asking)
  asking.catch(() => asked.delete(key))
  return asking
}
