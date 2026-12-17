import type { Report } from './types'

/**
 * 見出しの段（中見出し ⇄ 小見出し）。
 * 2026-11-03 に小見出しを足してから 2026-12-17 まで、原稿を読み直すと小見出しが中見出しに戻っていた（model/migrate.ts。届いた声 1217-001）。
 * 中見出しになった見出しを、消して入れ直さずに直せるように、見出しを書いているときに段を切り替える（mockups/v145 案A。依頼者の選択 2026-12-17）。
 * 先生のフォルダの原稿の写しに小見出しが残っていれば、開いたときに戻す（app/useMinorRestore.ts）
 */

/** ids の見出しを、minor なら小見出し（level 3）、でなければ中見出しにする（ほかの部品は、同じものをそのまま使う） */
export function setSubheadingLevels(report: Report, ids: readonly string[], minor: boolean): Report {
  const want = new Set(ids)
  let changed = false
  const body = report.body.map((c) => {
    if (!c.blocks.some((b) => b.type === 'subheading' && want.has(b.id) && (b.level === 3) !== minor)) return c
    changed = true
    return {
      ...c,
      blocks: c.blocks.map((b) => {
        if (b.type !== 'subheading' || !want.has(b.id) || (b.level === 3) === minor) return b
        const { level: _, ...rest } = b
        return minor ? { ...rest, level: 3 as const } : rest
      }),
    }
  })
  return changed ? { ...report, body } : report
}

/**
 * 原稿の写し（copy）では小見出しだったのに、今の原稿では中見出しになっている見出し（同じ見出しで、名前も同じもの）。
 * 写しの小見出しのうち、今も小見出しのものが1つでもあれば、なくしていない（か、ほかの端末で戻した）ので、何も戻さない
 * （戻したあとで、学生が自分で中見出しにしたものを、また小見出しにしないように）
 */
export function minorLevelsToRestore(current: Report, copy: Report): string[] {
  const minors = new Map<string, string>()
  for (const c of copy.body) for (const b of c.blocks) if (b.type === 'subheading' && b.level === 3) minors.set(b.id, b.title.trim())
  if (minors.size === 0) return []
  const ids: string[] = []
  for (const c of current.body) {
    for (const b of c.blocks) {
      if (b.type !== 'subheading' || minors.get(b.id) !== b.title.trim()) continue
      if (b.level === 3) return []
      ids.push(b.id)
    }
  }
  return ids
}
