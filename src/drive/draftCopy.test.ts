// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { currentConfig } from '../config'
import { createReport } from '../model/newReport'
import { DEV_TRIAL_SAMPLE } from '../trial/devSample'
import { draftCopyOf, draftCopyText, readDraftCopy, DRAFT_COPY_MAX_CHARS } from './draftCopy'
import { migrateReport } from '../model/migrate'

const sampleReport = () => migrateReport(JSON.parse(JSON.stringify(DEV_TRIAL_SAMPLE.report)))
const AT = new Date('2026-12-08T05:05:00.000Z')

describe('原稿の写し（点検表の「原稿」：mockups/v137）', () => {
  it('原稿と、原稿に使っている写真の大きさだけを入れる（使っていない写真・大きさの分からない写真は入れない）', () => {
    const report = sampleReport()
    const images = [
      { id: 'g-design', widthPx: 900.4, heightPx: 1200 },
      { id: 'g-photo1', widthPx: 1200, heightPx: 800 },
      { id: 'unused', widthPx: 100, heightPx: 100 },
      { id: 'g-broken', widthPx: 0, heightPx: 0 },
    ]
    const copy = draftCopyOf(report, images, 'pdf', AT)
    expect(copy).toMatchObject({ v: 1, kind: 'pdf', at: '2026-12-08T05:05:00.000Z' })
    expect(copy.report).toBe(report)
    expect(copy.images).toEqual([
      { id: 'g-design', w: 900, h: 1200 },
      { id: 'g-photo1', w: 1200, h: 800 },
    ])
  })

  it('文字にして読み戻すと同じ原稿（文字・中身のどちらでも読める）', () => {
    const copy = draftCopyOf(sampleReport(), [{ id: 'g-design', widthPx: 900, heightPx: 1200 }], 'open', AT)
    const text = draftCopyText(copy)!
    expect(readDraftCopy(text)).toEqual(copy)
    expect(readDraftCopy(JSON.parse(text))).toEqual(copy)
    // 確かめ用の PDF を作ったときの写し（kind: check）も読める。知らない種類は読まない
    const check = draftCopyOf(sampleReport(), [], 'check', AT)
    expect(readDraftCopy(draftCopyText(check))).toEqual(check)
    expect(readDraftCopy({ ...check, kind: 'other' })).toBeNull()
  })

  it('大きすぎる写しは送らない（窓口の上限と同じ 300万字）', () => {
    const report = createReport(currentConfig, currentConfig.courses[0].id)
    report.body[0].blocks.push({ type: 'paragraph', id: 'p-big', content: [{ type: 'text', text: 'あ'.repeat(DRAFT_COPY_MAX_CHARS) }] } as never)
    expect(draftCopyText(draftCopyOf(report, [], 'pdf', AT))).toBeNull()
  })

  it('崩れた写しは読まない（版・いつ・写真の ID と大きさ・原稿の形）', () => {
    const good = JSON.parse(draftCopyText(draftCopyOf(sampleReport(), [{ id: 'g-design', widthPx: 900, heightPx: 1200 }], 'pdf', AT))!)
    const broken = [
      { ...good, v: 2 },
      { ...good, kind: 'other' },
      { ...good, at: 'あした' },
      { ...good, images: 'x' },
      { ...good, images: [{ id: '../x', w: 1, h: 1 }] },
      { ...good, images: [{ id: 'g', w: 0, h: 10 }] },
      { ...good, images: [{ id: 'g', w: 20000, h: 10 }] },
      { ...good, report: { body: 'x' } },
      { ...good, report: null },
    ]
    for (const b of broken) expect(readDraftCopy(b), JSON.stringify(b).slice(0, 80)).toBeNull()
    for (const b of [null, 5, '', 'JSON ではない', []]) expect(readDraftCopy(b)).toBeNull()
  })
})
