// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { numbering } from '../editor/reportOps'
import { migrateReport } from '../model/migrate'
import type { ParagraphBlock, Report } from '../model/types'
import { DEV_TRIAL_SAMPLE } from '../trial/devSample'
import { diffText, displayText, findChanges } from './changeMarks'
import { REF_CLOSE, REF_OPEN, textsOf, type PdfText } from './pdfTexts'

const para = (id: string, text: string): ParagraphBlock => ({ type: 'paragraph', id, content: [{ type: 'text', text }] })
/** 見本の原稿に、段落を3つと文献を1つ足したもの */
const sampleReport = (): Report => {
  const r = migrateReport(JSON.parse(JSON.stringify(DEV_TRIAL_SAMPLE.report))) as Report
  return {
    ...r,
    body: r.body.map((c, i) => (i === 0 ? { ...c, blocks: [...c.blocks, para('p2', '二つ目の段落です。'), para('p3', '三つ目の段落です。')] } : c)),
    references: [{ id: 'ref1', type: 'book', author: '浜松隆志', title: 'ファッションの歴史', publisher: '文化出版局', year: '2019', pages: '' }] as Report['references'],
  }
}
const paragraphs = (r: Report) => r.body.flatMap((c) => c.blocks).filter((b): b is ParagraphBlock => b.type === 'paragraph')
const withText = (r: Report, id: string, text: string): Report => ({
  ...r,
  body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, content: [{ type: 'text' as const, text }] } : b)) })),
})
const snapshot = (r: Report): PdfText => ({ at: new Date(2026, 11, 10, 14, 20).toISOString(), texts: textsOf(r) })
/** 色を付けた字 */
const marked = (after: string, spans: [number, number][]) => spans.map(([s, e]) => after.slice(s, Math.min(e, after.length)))

describe('直したところに色を付ける PDF：前の PDF との違い（mockups/v144 ② イ）', () => {
  it('書き換えた所・書き足した所だけに色を付ける（同じ所には付けない）', () => {
    const before = '本制作では、旅立ちの場面の若々しさを表すことを目標とした。'
    const after = '本制作では、旅立ちの場面の若々しさと、帰還の場面の頼もしさを表すことを目標とした。'
    const change = diffText(before, after)!
    expect(marked(after, change.spans)).toEqual(['と、帰還の場面の頼もしさ'])
    expect(change.cuts).toEqual([])
  })

  it('消しただけの所は、色でなく、消した位置に印を付ける', () => {
    const before = 'キーワードは自由、勇気、海である。'
    const after = 'キーワードは自由、海である。'
    const change = diffText(before, after)!
    expect(change.spans).toEqual([])
    expect(change.cuts).toEqual([9])
  })

  it('間に同じ字が少しだけ残った書き直しは、つなげて1つにする（まだらにしない）', () => {
    const before = '色や形で年齢を表すのではなく、素材で印象を変えた。'
    const after = '色や形で年齢を強く感じさせるのではなく、動きの大きさと素材の光り方で印象を変えた。'
    const change = diffText(before, after)!
    // 「表す」→「強く感じさせる」、「素材で」→「動きの大きさと素材の光り方で」の2か所（細かく切れない）
    expect(marked(after, change.spans)).toEqual(['強く感じさせる', '動きの大きさと素材の光り方'])
  })

  it('ほとんど書き直した文は、文ごと色を付ける', () => {
    const change = diffText('袖は大きく膨らませた。', '腰には幅の広い帯を巻き、袖口に波の模様を入れた。')!
    expect(change.spans).toEqual([[0, '腰には幅の広い帯を巻き、袖口に波の模様を入れた。'.length]])
  })

  it('同じ文なら、直したところはない', () => {
    expect(diffText('同じ文。', '同じ文。')).toBeNull()
  })

  it('図表の参照は今の番号にそろえて比べる（図が増えて番号が変わっただけの所には、色を付けない）', () => {
    const r = sampleReport()
    const figureIds = r.body.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'figureRow' ? b.figures.map((f) => f.id) : []))
    const num = numbering(r)
    expect(displayText(`衣装の形${REF_OPEN}(${figureIds[0]}${REF_CLOSE}。`, num)).toBe(`衣装の形（図${num.numbers.get(figureIds[0])}）。`)
    expect(displayText(`${REF_OPEN}gone${REF_CLOSE}を見る`, num)).toBe('図?を見る')
    expect(displayText(`衣装の形${REF_OPEN}${figureIds[0]}${REF_CLOSE}`, num)).toBe(`衣装の形図${num.numbers.get(figureIds[0])}`)
  })

  it('原稿の全体：書き換えた段落・足した段落に色、消した段落はすぐあとの書ける所の初めに印', () => {
    const r = sampleReport()
    const [p1, p2, p3] = paragraphs(r)
    const before = snapshot(r)
    // p1 を書き換え、p2 を消し、p3 のあとに新しい段落を足す
    let now = withText(r, p1.id, `${textsOf(r)[p1.id]}書き足した。`)
    now = { ...now, body: now.body.map((c) => ({ ...c, blocks: c.blocks.filter((b) => b.id !== p2.id) })) }
    const added: ParagraphBlock = { type: 'paragraph', id: 'p-new', content: [{ type: 'text', text: '新しい段落。' }] }
    now = { ...now, body: now.body.map((c) => ({ ...c, blocks: c.blocks.flatMap((b) => (b.id === p3.id ? [b, added] : [b])) })) }
    const { blocks } = findChanges(before, now)
    expect(marked(textsOf(now)[p1.id], blocks.get(p1.id)!.spans)).toEqual(['書き足した。'])
    expect(blocks.get('p-new')!.spans).toEqual([[0, Infinity]])
    // p2 のすぐあとに残っている書ける所（前の順で）の初めに、消した印
    const order = Object.keys(before.texts)
    const next = order[order.indexOf(p2.id) + 1]
    expect(blocks.get(next)?.cuts).toContain(0)
    // 変えていない所はない
    expect(blocks.has(r.body[0].id)).toBe(false)
  })

  it('引用・参考文献は、変えた文献をまるごと色にする', () => {
    const r = sampleReport()
    const before = snapshot(r)
    const ref = r.references[0]
    const now: Report = { ...r, references: r.references.map((x) => (x.id === ref.id ? (x.type === 'book' ? { ...x, year: '2025' } : { ...x, accessedOn: '2026年12月1日' }) : x)) }
    const { blocks } = findChanges(before, now)
    expect(blocks.get(ref.id)?.spans).toEqual([[0, Infinity]])
  })
})
