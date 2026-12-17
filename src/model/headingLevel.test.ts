import { describe, expect, it } from 'vitest'
import { minorLevelsToRestore, setSubheadingLevels } from './headingLevel'
import { migrateReport } from './migrate'
import type { BodyBlock, Report } from './types'

const sub = (id: string, title: string, minor = false): BodyBlock => ({ type: 'subheading', id, title, ...(minor ? { level: 3 as const } : {}) })
const para = (id: string, text: string): BodyBlock => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })
const report = (blocks: BodyBlock[]): Report => migrateReport({ formatVersion: 2, basicInfo: { name: '文化　花子' }, body: [{ id: 'c1', title: '制作', blocks }, { id: 'c2', title: 'まとめ', blocks: [para('p9', 'おわり。')] }] })
const levels = (r: Report) => r.body.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'subheading' ? [`${b.title}:${b.level ?? 2}`] : []))

describe('見出しの段を変える（setSubheadingLevels）', () => {
  it('中見出しを小見出しに、小見出しを中見出しにする（ほかの部品・ほかの章はそのまま）', () => {
    const r = report([sub('s1', '焚き火'), sub('s2', '企画立案'), para('p1', '本文。'), sub('s3', '制作', true)])
    const minor = setSubheadingLevels(r, ['s2'], true)
    expect(levels(minor)).toEqual(['焚き火:2', '企画立案:3', '制作:3'])
    expect(minor.body[1]).toBe(r.body[1])
    const back = setSubheadingLevels(minor, ['s2', 's3'], false)
    expect(levels(back)).toEqual(['焚き火:2', '企画立案:2', '制作:2'])
    // 中見出しには level を残さない（保存の形が、前と同じになる）
    expect(back.body[0].blocks[1]).toEqual({ type: 'subheading', id: 's2', title: '企画立案' })
  })

  it('もうその段なら、同じ原稿を返す', () => {
    const r = report([sub('s1', '焚き火'), sub('s2', '企画立案', true)])
    expect(setSubheadingLevels(r, ['s2'], true)).toBe(r)
    expect(setSubheadingLevels(r, ['s1', 'none'], false)).toBe(r)
  })
})

describe('写しから戻す小見出し（minorLevelsToRestore。届いた声 1217-001）', () => {
  const copy = report([sub('s1', '焚き火'), sub('s2', '企画立案', true), para('p1', '本文。'), sub('s3', '制作', true), sub('s4', '祭祀棒')])

  it('写しで小見出しだった見出しが、今は中見出しなら戻す（名前が同じものだけ）', () => {
    const now = report([sub('s1', '焚き火'), sub('s2', '企画立案'), para('p1', '本文を書き足した。'), sub('s3', '制作の手順'), sub('s4', '祭祀棒')])
    expect(minorLevelsToRestore(now, copy)).toEqual(['s2'])
  })

  it('写しの小見出しが1つでも今も小見出しなら、何も戻さない（戻したあと・自分で中見出しにしたもの）', () => {
    const now = report([sub('s1', '焚き火'), sub('s2', '企画立案', true), sub('s3', '制作')])
    expect(minorLevelsToRestore(now, copy)).toEqual([])
  })

  it('消して入れ直した見出し（違う見出し）・写しに小見出しのないときは、何もしない', () => {
    const now = report([sub('s1', '焚き火'), sub('n2', '企画立案', true), sub('n3', '制作', true)])
    expect(minorLevelsToRestore(now, copy)).toEqual([])
    expect(minorLevelsToRestore(report([sub('s2', '企画立案')]), report([sub('s2', '企画立案')]))).toEqual([])
  })
})
