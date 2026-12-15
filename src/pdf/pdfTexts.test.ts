// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { migrateReport } from '../model/migrate'
import type { ParagraphBlock, Report } from '../model/types'
import { DEV_TRIAL_SAMPLE } from '../trial/devSample'
import { addCopiedText, addPdfText, mergePdfTexts, parsePdfTexts, PDF_TEXTS_KEEP, sameDay, textsOf, type PdfTexts } from './pdfTexts'

const sampleReport = () => migrateReport(JSON.parse(JSON.stringify(DEV_TRIAL_SAMPLE.report))) as Report
/** 本文のはじめの段落 */
const firstParagraph = (r: Report) => r.body.flatMap((c) => c.blocks).find((b): b is ParagraphBlock => b.type === 'paragraph')!
/** はじめの段落の文を変えた原稿 */
const edited = (r: Report, text: string): Report => {
  const id = firstParagraph(r).id
  return { ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, content: [{ type: 'text' as const, text }] } : b)) })) }
}
const day = (d: number, h = 10) => new Date(2026, 11, d, h, 0, 0)

describe('PDF を作ったときの文（直したところに色を付ける PDF の比べる元：mockups/v144 ②）', () => {
  it('表紙の学籍番号・氏名・サブタイトル、見出し・段落・図と表の名前・表のマス・文献を、書ける所の ID ごとに覚える', () => {
    const r = sampleReport()
    const texts = textsOf(r)
    expect(texts['basic:name']).toBe(r.basicInfo.name)
    expect(texts['basic:studentId']).toBe(r.basicInfo.studentId)
    expect(texts[r.body[0].id]).toBe(r.body[0].title)
    const p = firstParagraph(r)
    expect(texts[p.id]).toBe(p.content.map((n) => (n.type === 'text' ? n.text : '')).join(''))
    const table = r.body.flatMap((c) => c.blocks).find((b) => b.type === 'table')
    if (table?.type === 'table') {
      expect(texts[table.id]).toBe(table.caption)
      expect(texts[table.rows[0].cells[0].id]).toBe(table.rows[0].cells[0].text)
    }
    const figure = r.body.flatMap((c) => c.blocks).find((b) => b.type === 'figureRow')
    if (figure?.type === 'figureRow') expect(texts[figure.figures[0].id]).toBe(figure.figures[0].caption)
  })

  it('図表への参照は、番号でなく、つながる図表の ID で覚える（図が増えて番号が変わっても、直したことにしない）', () => {
    const r = sampleReport()
    const p = firstParagraph(r)
    const withRef: Report = {
      ...r,
      body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === p.id ? { ...b, content: [{ type: 'text' as const, text: 'デザイン画' }, { type: 'ref' as const, targetId: 'fig-1', withParens: true }, { type: 'text' as const, text: 'を描いた。' }] } : b)) })),
    }
    expect(textsOf(withRef)[p.id]).toBe('デザイン画(fig-1を描いた。')
  })

  it('抄録は、書き始めていなければ覚えない（PDF に入らない）', () => {
    const r = sampleReport()
    const id = r.abstract.paragraphs[0].id
    expect(textsOf(r)[id]).toBeDefined()
    expect(textsOf({ ...r, abstract: { ...r.abstract, started: false } })[id]).toBeUndefined()
  })

  it('PDF を作るたびに新しい順に足す。文が前と同じなら足さない。同じ日にもう一度作ったら、その日の分を新しくする', () => {
    const r = sampleReport()
    const a = addPdfText(null, r, day(10))
    expect(a.list.map((t) => t.at)).toEqual([day(10).toISOString()])
    expect(a.studentId).toBe(r.basicInfo.studentId.trim())
    // 文が同じ：足さない（前の日時のまま）
    expect(addPdfText(a, r, day(11)).list.map((t) => t.at)).toEqual([day(10).toISOString()])
    // 直してから作った：足す
    const b = addPdfText(a, edited(r, '直した文。'), day(12))
    expect(b.list.map((t) => t.at)).toEqual([day(12).toISOString(), day(10).toISOString()])
    // 同じ日にもう一度：その日の分を新しくする
    const c = addPdfText(b, edited(r, 'もう一度直した文。'), day(12, 15))
    expect(c.list.map((t) => t.at)).toEqual([day(12, 15).toISOString(), day(10).toISOString()])
    expect(c.list[0].texts[firstParagraph(r).id]).toBe('もう一度直した文。')
  })

  it(`覚えるのは ${PDF_TEXTS_KEEP} 日分まで（古いものから消す）`, () => {
    let t: PdfTexts | null = null
    const r = sampleReport()
    for (let d = 1; d <= PDF_TEXTS_KEEP + 2; d++) t = addPdfText(t, edited(r, `${d}日めの文。`), day(d))
    expect(t!.list).toHaveLength(PDF_TEXTS_KEEP)
    expect(t!.list[0].at).toBe(day(PDF_TEXTS_KEEP + 2).toISOString())
    expect(t!.list.at(-1)!.at).toBe(day(3).toISOString())
  })

  it('次の提出が1か月ほどあとでも、前回の提出の分が残る（30日分。依頼者 2026-12-15）', () => {
    expect(PDF_TEXTS_KEEP).toBeGreaterThanOrEqual(30)
  })

  it('先生のフォルダの原稿の写し（覚え始める前に作った PDF のときの原稿）を、その日時で足す。その日の分があれば、あとの方を残す。ほかの学生の分は捨てる', () => {
    const r = sampleReport()
    const before = edited(r, '前回の提出のときの文。')
    // 覚えている分がないとき
    const seeded = addCopiedText(null, before, day(1, 15).toISOString())
    expect(seeded.list).toHaveLength(1)
    expect(seeded.list[0].at).toBe(day(1, 15).toISOString())
    expect(seeded.list[0].texts[firstParagraph(r).id]).toBe('前回の提出のときの文。')
    expect(seeded.studentId).toBe(r.basicInfo.studentId.trim())
    // 覚えている分（あとの日）に足す：新しい順
    const mine = addPdfText(null, r, day(15))
    const both = addCopiedText(mine, before, day(1, 15).toISOString())
    expect(both.list.map((t) => t.at)).toEqual([day(15).toISOString(), day(1, 15).toISOString()])
    // 同じ日：あとの方を残す
    expect(addCopiedText(mine, before, day(15, 9).toISOString()).list).toEqual(mine.list)
    expect(addCopiedText(mine, before, day(15, 11).toISOString()).list.map((t) => t.texts[firstParagraph(r).id])).toEqual(['前回の提出のときの文。'])
    // ほかの学生の分は捨てる
    const other = { version: 1 as const, studentId: 'ZZ9999', list: [{ at: day(10).toISOString(), texts: { a: 'x' } }] }
    expect(addCopiedText(other, before, day(1).toISOString()).list).toHaveLength(1)
    expect(sameDay(day(1, 1).toISOString(), day(1, 23).toISOString())).toBe(true)
    expect(sameDay(day(1, 23).toISOString(), day(2, 1).toISOString())).toBe(false)
  })

  it('ほかの学生の分（学籍番号が違う）は捨てる。学籍番号を入れる前に作った分は、同じ学生の分として続ける', () => {
    const r = sampleReport()
    const other = addPdfText(null, { ...r, basicInfo: { ...r.basicInfo, studentId: '00ZZ9999' } }, day(10))
    expect(addPdfText(other, edited(r, '自分の文。'), day(11)).list).toHaveLength(1)
    const before = addPdfText(null, { ...r, basicInfo: { ...r.basicInfo, studentId: '' } }, day(10))
    const after = addPdfText(before, edited(r, '学籍番号を入れたあと。'), day(11))
    expect(after.list).toHaveLength(2)
    expect(after.studentId).toBe(r.basicInfo.studentId.trim())
  })

  it('この端末の分と、ドライブの分（ほかの端末で作った PDF）を合わせる（日ごとに1つ・新しい順）。ほかの学生の分は合わせない', () => {
    const r = sampleReport()
    const pc = addPdfText(addPdfText(null, r, day(10)), edited(r, 'パソコンで直した。'), day(12))
    const phone = addPdfText(addPdfText(null, edited(r, 'スマホで直した。'), day(11)), edited(r, 'スマホで同じ日に。'), day(12, 18))
    const merged = mergePdfTexts(pc, phone)
    expect(merged.list.map((t) => t.at)).toEqual([day(12, 18).toISOString(), day(11).toISOString(), day(10).toISOString()])
    expect(mergePdfTexts(pc, { ...phone, studentId: '00ZZ9999' })).toBe(pc)
    expect(mergePdfTexts(pc, null)).toBe(pc)
  })

  it('読み戻し：文字でも中身でも読める。形が違うものは null、壊れた1回分は捨てる', () => {
    const r = sampleReport()
    const t = addPdfText(null, r, day(10))
    expect(parsePdfTexts(JSON.stringify(t))).toEqual(t)
    expect(parsePdfTexts(t)).toEqual(t)
    expect(parsePdfTexts('{')).toBeNull()
    expect(parsePdfTexts({ version: 2, list: [] })).toBeNull()
    expect(parsePdfTexts({ version: 1, studentId: 'x', list: [{ at: 'いつか', texts: {} }, { at: day(9).toISOString(), texts: { a: 1 } }, t.list[0]] })?.list).toEqual([t.list[0]])
  })
})
