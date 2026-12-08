import { useSyncExternalStore } from 'react'
import { copyInfo, subscribeCopyInfo } from './openCopy'
import { copyWhen } from './protocol'

/**
 * 原稿の写し（?copy=1）の上の帯（mockups/v137）：見るだけであること、だれの・いつの原稿か、写真は灰色の枠であること、「閉じる」。
 * スマホなど狭い画面では、説明の文を省く（お試しの帯と同じ：index.css）
 */
export function CopyBanner() {
  const info = useSyncExternalStore(subscribeCopyInfo, copyInfo)
  return (
    <div className="trial-band copy-band" role="note">
      <span className="copy-tag">見るだけ</span>
      <b>
        原稿の写し{info ? `　${info.name.replace(/[\s　]+/g, ' ')}${info.studentId ? `（${info.studentId}）` : ''}` : ''}
      </b>
      {info && <span className="trial-note">{copyWhen(info.copy)}の原稿</span>}
      <span className="trial-note copy-sub">写真は灰色の枠で出しています</span>
      <button className="trial-reset" onClick={() => window.close()}>
        閉じる
      </button>
    </div>
  )
}
