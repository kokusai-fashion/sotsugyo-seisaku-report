import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { currentConfig, type TemplateBlock, type YearConfig } from '../config'
import { validateConfig } from '../config/validate'
import { checkReport } from '../checker/reportChecks'
import { applyCourseTemplate, bodyFromTemplate, bodyWritten, chapterTitles, courseTemplate, DEFAULT_TEMPLATE, isDefaultTemplate, standardTemplate } from './template'
import { backupFileName, BackupFormatError, createBackup, readBackup } from './backup'
import { demoReport } from './demoReport'
import { fitFigureSize, printDpi } from './images'
import { migrateReport, UnsupportedDataError } from './migrate'
import { bodyContentHtml } from '../layout/bodyHtml'
import { createReport } from './newReport'
import { clearAll, keepLeavingCopy, listSnapshots, loadReport, putImage, getImage, saveReport, saveSnapshot, usedImageIds } from './storage'
import { DATA_FORMAT_VERSION } from './types'

describe('createReport', () => {
  it('コースの下書きのひな形で始まり、未入力の項目をチェックが指摘する', () => {
    const report = createReport(currentConfig)
    expect(report.body.map((c) => c.title)).toEqual(['企画・立案', '制作過程', 'まとめ'])
    // コースが1つだけのときは最初から選ばれている
    expect(report.basicInfo.courseId).toBe('film-stage-costume')
    // 書くことの説明・図の枠・素材表がひな形どおりに入る
    const blocks = report.body[0].blocks
    expect(blocks.map((b) => b.type)).toEqual(['subheading', 'paragraph', 'subheading', 'paragraph', 'figureRow', 'subheading', 'paragraph', 'table'])
    expect(blocks[1].type === 'paragraph' && blocks[1].hint).toBe('担当したキャラクターの性格や、物語の中での役割を書く')
    expect(blocks[4].type === 'figureRow' && blocks[4].figures[0]).toMatchObject({ imageId: '', caption: 'デザイン画' })
    expect(report.abstract.paragraphs[0].hint).toContain('本制作報告書は、卒業イベント')
    const ids = checkReport(report, currentConfig).map((f) => f.ruleId)
    expect(ids).toEqual(expect.arrayContaining(['required-field', 'figure-image', 'swatch-image', 'photos-required', 'paragraph-empty']))
    // 抄録は、先生の許可が出てから書く：書き始めるまでは字数を確かめず、まだ書いていないことだけを知らせる
    expect(report.abstract.started).toBe(false)
    expect(ids).toContain('abstract-not-started')
    expect(ids).not.toContain('abstract-length')
    const started = { ...report, abstract: { ...report.abstract, started: true } }
    expect(checkReport(started, currentConfig).map((f) => f.ruleId)).toContain('abstract-length')
  })
})

describe('下書きのひな形', () => {
  const twoCourses: YearConfig = {
    ...currentConfig,
    courses: [
      currentConfig.courses[0],
      { id: 'other', name: 'ほかのコース', advisors: ['文化 太郎'], subtitleTemplate: '―{input}―', template: [{ type: 'chapter', title: '概要' }, { type: 'paragraph', hint: '概要を書く' }] },
      { id: 'plain', name: 'ひな形のないコース', advisors: ['文化 太郎'], subtitleTemplate: '―{input}―' },
    ],
  }

  it('コースが2つ以上なら、コースは未選択で始まる（標準のひな形）', () => {
    const report = createReport(twoCourses)
    expect(report.basicInfo.courseId).toBe('')
    expect(report.body.map((c) => c.title)).toEqual(DEFAULT_TEMPLATE.filter((b) => b.type === 'chapter').map((b) => (b.type === 'chapter' ? b.title : '')))
  })

  it('ひな形のないコースは、標準のひな形を使う', () => {
    expect(courseTemplate(twoCourses, 'plain')).toBe(DEFAULT_TEMPLATE)
    expect(courseTemplate(twoCourses, 'other')).toHaveLength(2)
  })

  it('管理者が標準のひな形を直していれば、ひな形のないコースはそれを使う（崩れていれば、はじめの形：mockups/v116）', () => {
    const standard: TemplateBlock[] = [{ type: 'chapter', title: '制作の概要' }, { type: 'paragraph', hint: '何を作ったかを書く' }]
    expect(courseTemplate({ ...twoCourses, standardTemplate: standard }, 'plain')).toBe(standard)
    expect(courseTemplate({ ...twoCourses, standardTemplate: standard }, 'other')).toHaveLength(2)
    expect(createReport({ ...twoCourses, standardTemplate: standard }).body.map((c) => c.title)).toEqual(['制作の概要'])
    expect(courseTemplate({ ...twoCourses, standardTemplate: [{ type: 'chapter', title: '' }] }, 'plain')).toBe(DEFAULT_TEMPLATE)
    expect(courseTemplate({ ...twoCourses, standardTemplate: [] }, 'plain')).toBe(DEFAULT_TEMPLATE)
    expect(chapterTitles(standardTemplate(currentConfig))).toBe('企画・立案／制作過程／まとめ')
    expect(isDefaultTemplate(JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)))).toBe(true)
    expect(isDefaultTemplate(standard)).toBe(false)
  })

  it('大見出しより前の部品はまとめ、中身のない大見出しには空の段落を入れる', () => {
    const body = bodyFromTemplate([{ type: 'paragraph', hint: 'はじめに' }, { type: 'chapter', title: 'A' }, { type: 'chapter', title: 'B' }, { type: 'paragraph', hint: 'b' }])
    expect(body.map((c) => [c.title, c.blocks.length])).toEqual([['', 1], ['A', 1], ['B', 1]])
  })

  it('ひな形の書き出しの文の「表1」「（図1）」は、ひな形の表・図へのリンクにする（ない番号は文字のまま）', () => {
    const body = bodyFromTemplate([
      { type: 'chapter', title: 'A' },
      { type: 'paragraph', hint: '', text: 'デザイン画を示す（図1）。' },
      { type: 'figure', caption: 'デザイン画' },
      { type: 'paragraph', hint: '', text: '使用した素材を表1にまとめる。表2はない。' },
      { type: 'materialTable', caption: '使用素材表' },
    ])
    const [p1, fig, p2, table] = body[0].blocks
    expect(p1.type === 'paragraph' && p1.content.map((n) => (n.type === 'ref' ? `[${n.targetId === (fig.type === 'figureRow' ? fig.figures[0].id : '')}]` : n.text))).toEqual(['デザイン画を示す', '[true]', '。'])
    expect(p2.type === 'paragraph' && p2.content.map((n) => (n.type === 'ref' ? `[${n.targetId === table.id}]` : n.text))).toEqual(['使用した素材を', '[true]', 'にまとめる。表2はない。'])
  })

  it('ひな形のままなら「書き始めていない」、書き足したら「書き始めた」とみなす', () => {
    const report = createReport(twoCourses, 'other')
    expect(bodyWritten(report, twoCourses)).toBe(false)
    const p = report.body[0].blocks[0]
    const written = { ...report, body: [{ ...report.body[0], blocks: [{ ...p, content: [{ type: 'text' as const, text: '書いた' }] }] }] }
    expect(bodyWritten(written, twoCourses)).toBe(true)
  })

  it('コースを変えると、本文をそのコースのひな形に入れ替え、表紙と書いた抄録は残す', () => {
    const report = { ...createReport(twoCourses, 'other'), basicInfo: { studentId: '00ZZ0001', name: '文化　花子', courseId: 'other', subtitleInput: 'X' } }
    const changed = applyCourseTemplate(report, twoCourses, 'film-stage-costume')
    expect(changed.basicInfo).toMatchObject({ studentId: '00ZZ0001', name: '文化　花子', courseId: 'film-stage-costume' })
    expect(changed.body.map((c) => c.title)).toEqual(['企画・立案', '制作過程', 'まとめ'])
    expect(changed.abstract.paragraphs[0].hint).toContain('卒業イベント')
  })

  it('ひな形の誤り（大見出しから始まらない・名前が空）を、管理ページの入力チェックで指摘する', () => {
    const bad: YearConfig = { ...twoCourses, courses: [{ ...twoCourses.courses[1], template: [{ type: 'subheading', title: '' }] }] }
    const messages = validateConfig(bad).map((p) => p.message)
    expect(messages.some((m) => m.includes('大見出しから始めて'))).toBe(true)
    expect(messages.some((m) => m.includes('名前が空の中見出し'))).toBe(true)
  })
})

describe('migrateReport', () => {
  it('小見出し（level 3）と、ひな形の書き出しの文の印を、開き直しても残す（届いた声 1217-001）', () => {
    const raw = {
      formatVersion: 2,
      basicInfo: { name: '文化　花子' },
      body: [
        {
          id: 'c1',
          title: '制作',
          blocks: [
            { type: 'subheading', id: 's1', title: '焚き火' },
            { type: 'subheading', id: 's2', title: '企画立案', level: 3 },
            { type: 'subheading', id: 's3', title: 'ほか', level: 2 },
            { type: 'paragraph', id: 'p1', content: [{ type: 'text', text: '本作品は' }], hint: '何を作ったか', starter: '本作品は' },
          ],
        },
      ],
    }
    const blocks = migrateReport(raw).body[0].blocks
    expect(blocks[0]).toEqual({ type: 'subheading', id: 's1', title: '焚き火' })
    expect(blocks[1]).toEqual({ type: 'subheading', id: 's2', title: '企画立案', level: 3 })
    expect(blocks[2]).toEqual({ type: 'subheading', id: 's3', title: 'ほか' })
    expect(blocks[3]).toMatchObject({ type: 'paragraph', id: 'p1', hint: '何を作ったか', starter: '本作品は' })
    // 保存して読み直しても同じ（2回目で変わらない）
    expect(migrateReport(JSON.parse(JSON.stringify(migrateReport(raw)))).body).toEqual(migrateReport(raw).body)
  })

  it('同じ ID の段落・図が2か所にあれば、2つ目からに新しい ID を付ける（片方だけ消せる・直せる。届いた声 1217-002）', () => {
    const para = { type: 'paragraph', id: 'p5', content: [{ type: 'text', text: '装飾には、ビーズを縫い付けた（' }, { type: 'ref', targetId: 'f1' }, { type: 'text', text: '）。' }] }
    const raw = {
      formatVersion: 2,
      basicInfo: { name: '文化　花子' },
      body: [
        {
          id: 'c1',
          title: '制作過程',
          blocks: [
            para,
            { type: 'figureRow', id: 'g1', figures: [{ id: 'f1', imageId: 'i1', caption: 'スカート' }] },
            { type: 'pageBreak', id: 'pb1' },
            para,
            { type: 'figureRow', id: 'g1', figures: [{ id: 'f1', imageId: 'i1', caption: 'スカート' }] },
          ],
        },
        { id: 'c2', title: 'まとめ', blocks: [{ type: 'paragraph', id: 'p5-2', content: [{ type: 'text', text: '楽しかった。' }] }] },
      ],
    }
    const r = migrateReport(raw)
    const ids = r.body.flatMap((c) => c.blocks.map((b) => b.id))
    expect(ids).toEqual(['p5', 'g1', 'pb1', 'p5-3', 'g1-2', 'p5-2'])
    expect(new Set(ids).size).toBe(ids.length)
    // 図の ID も重ならない。中身・並び・参照はそのまま（参照は1つ目の図を指す）
    const rows = r.body[0].blocks.filter((b) => b.type === 'figureRow')
    expect(rows.map((b) => (b.type === 'figureRow' ? b.figures[0].id : ''))).toEqual(['f1', 'f1-2'])
    expect(r.body[0].blocks[3]).toMatchObject({ type: 'paragraph', content: para.content })
    // 保存して読み直しても同じ（2回目で変わらない）
    expect(migrateReport(JSON.parse(JSON.stringify(r))).body).toEqual(r.body)
    // 同じ ID がない原稿は、そのまま
    const plain = migrateReport({ formatVersion: 2, body: [{ id: 'c1', title: 'a', blocks: [{ type: 'paragraph', id: 'p1', content: [] }] }] })
    expect(plain.body[0].blocks[0].id).toBe('p1')
  })

  it('欠けている項目を既定値で補う', () => {
    const r = migrateReport({ formatVersion: 1, body: [], basicInfo: { name: '文化 花子' } })
    expect(r.basicInfo).toEqual({ studentId: '', name: '文化 花子', courseId: '', subtitleInput: '' })
    expect(r.workPhotos).toEqual([{ layout: 1, imageIds: [] }])
  })

  it('姓・名・ふりがなを残す（文字でないものは捨てる）', () => {
    const r = migrateReport({ formatVersion: 2, body: [], basicInfo: { name: '文化　花子', familyName: '文化', givenName: '花子', familyKana: 'ブンカ', givenKana: 42 } })
    expect(r.basicInfo).toEqual({ studentId: '', name: '文化　花子', familyName: '文化', givenName: '花子', familyKana: 'ブンカ', courseId: '', subtitleInput: '' })
  })

  it('所属と、それを決めた日時を残す（前は落ちていて、読み込み直す・別の端末で開くと、所属をまた選ばされていた）', () => {
    const r = migrateReport({ formatVersion: 2, body: [], basicInfo: { name: '文化　花子', courseId: 'c', group: '制作グループA', groupAt: '2026-11-09T05:00:00.000Z' } })
    expect(r.basicInfo).toMatchObject({ group: '制作グループA', groupAt: '2026-11-09T05:00:00.000Z' })
    // 空・文字でないものは持たない
    const empty = migrateReport({ formatVersion: 2, body: [], basicInfo: { group: '', groupAt: 3 } })
    expect(empty.basicInfo).not.toHaveProperty('group')
    expect(empty.basicInfo).not.toHaveProperty('groupAt')
  })

  it('図の「枠を外す」の印を残す（true のときだけ。mockups/v139）', () => {
    const figures = (noFrame: unknown) => [{ type: 'chapter', id: 'c', title: 'Ⅰ', blocks: [{ type: 'figureRow', id: 'g', figures: [{ id: 'f', imageId: 'i', caption: 'デザイン画', noFrame }] }] }]
    const figureOf = (r: ReturnType<typeof migrateReport>) => (r.body[0].blocks[0] as unknown as { figures: Record<string, unknown>[] }).figures[0]
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures(true) })).noFrame).toBe(true)
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures('yes') }))).not.toHaveProperty('noFrame')
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures(undefined) }))).not.toHaveProperty('noFrame')
  })

  it('図の「小さく」の印を残す（true のときだけ。mockups/v141）', () => {
    const figures = (small: unknown) => [{ type: 'chapter', id: 'c', title: 'Ⅰ', blocks: [{ type: 'figureRow', id: 'g', figures: [{ id: 'f', imageId: 'i', caption: '仮縫い', small }] }] }]
    const figureOf = (r: ReturnType<typeof migrateReport>) => (r.body[0].blocks[0] as unknown as { figures: Record<string, unknown>[] }).figures[0]
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures(true) })).small).toBe(true)
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures(0.75) }))).not.toHaveProperty('small')
    expect(figureOf(migrateReport({ formatVersion: 2, body: figures(undefined) }))).not.toHaveProperty('small')
  })

  it('大見出しの「前に詰める」の印を残す（true のときだけ。mockups/v140）', () => {
    const chapters = (joined: unknown) => [{ type: 'chapter', id: 'c', title: 'Ⅰ', blocks: [], joined }]
    expect(migrateReport({ formatVersion: 2, body: chapters(true) }).body[0].joined).toBe(true)
    expect(migrateReport({ formatVersion: 2, body: chapters(false) }).body[0].joined).toBe(false)
    expect(migrateReport({ formatVersion: 2, body: chapters('yes') }).body[0]).not.toHaveProperty('joined')
    expect(migrateReport({ formatVersion: 2, body: chapters(undefined) }).body[0]).not.toHaveProperty('joined')
  })

  it('「あとで読み込む」の印を残す（true のときだけ。mockups/v135）', () => {
    expect(migrateReport({ formatVersion: 2, body: [], wordLater: true }).wordLater).toBe(true)
    expect(migrateReport({ formatVersion: 2, body: [], wordLater: 'yes' })).not.toHaveProperty('wordLater')
    expect(migrateReport({ formatVersion: 2, body: [] })).not.toHaveProperty('wordLater')
  })

  it('細工したファイルや壊れたファイルでも、形を確かめてから使う（紙面に HTML を入れられない・画面が止まらない）', () => {
    const r = migrateReport({
      formatVersion: 1,
      body: [
        {
          id: 'c1',
          title: 7,
          blocks: [
            { type: 'table', id: 't1', caption: '表', widths: 'x"><img src=x onerror=alert(1)>', rows: [{ id: 'r', cells: [{ id: 'c', text: 5 }] }] },
            { type: 'paragraph', id: 'p1', content: [{ type: 'text', text: null }, { type: 'script', text: 'x' }] },
            { type: 'unknown', id: 'u1' },
          ],
        },
      ],
      abstract: { paragraphs: [{ id: 'a1', content: 'x' }] },
      references: [{ type: 'book', id: 'b1', pages: 3 }],
    })
    const [table, paragraph] = r.body[0].blocks
    expect(r.body[0].title).toBe('')
    expect(r.body[0].blocks).toHaveLength(2)
    expect(table).toMatchObject({ type: 'table', widths: 'equal', rows: [{ cells: [{ text: '', imageId: null }] }] })
    expect(paragraph).toMatchObject({ type: 'paragraph', content: [{ type: 'text', text: '' }] })
    expect(r.abstract.paragraphs[0].content).toEqual([{ type: 'text', text: '' }])
    expect(r.references[0]).toMatchObject({ type: 'book', pages: '' })
    const html = bodyContentHtml(r.body, { imageSrc: () => '', figureSize: () => ({ widthMm: 10, heightMm: 10 }) })
    expect(html).not.toContain('onerror')
  })

  it('新しい版のデータや報告書でないデータは読み込まない', () => {
    expect(() => migrateReport({ formatVersion: DATA_FORMAT_VERSION + 1, body: [] })).toThrow(UnsupportedDataError)
    expect(() => migrateReport({ hello: 1 })).toThrow(UnsupportedDataError)
  })
})

describe('バックアップ', () => {
  it('報告書と写真を書き出して、元どおりに読み込める', async () => {
    const report = demoReport()
    const blob = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/jpeg' })
    const text = await createBackup(report, [{ id: 'img1', blob, widthPx: 10, heightPx: 20 }], '2026-10-05T00:00:00Z')
    const restored = readBackup(text)
    expect(restored.report).toEqual(report)
    expect(restored.savedAt).toBe('2026-10-05T00:00:00Z')
    expect(restored.images[0]).toMatchObject({ id: 'img1', widthPx: 10, heightPx: 20 })
    expect([...new Uint8Array(await restored.images[0].blob.arrayBuffer())]).toEqual([1, 2, 3, 250])
  })

  it('別のファイルは読み込まない', () => {
    expect(() => readBackup('not json')).toThrow(BackupFormatError)
    expect(() => readBackup('{"kind":"other"}')).toThrow(BackupFormatError)
  })

  it('ファイル名に学籍番号と日時が入る', () => {
    expect(backupFileName(demoReport(), new Date(2026, 9, 5, 14, 32))).toBe('卒業制作報告書_バックアップ_00ZZ0123_20261005-1432.json')
  })
})

describe('自動保存（IndexedDB）', () => {
  it('報告書と写真を保存して読み込める', async () => {
    const report = demoReport()
    await saveReport(report)
    expect(await loadReport()).toEqual(report)
    await putImage({ id: 'x', blob: new Blob(['a']), widthPx: 1, heightPx: 1 })
    expect((await getImage('x'))?.widthPx).toBe(1)
  })

  it('控えは新しい順に最大20件残る', async () => {
    for (let i = 0; i < 22; i++) await saveSnapshot(demoReport(), `2026-10-05T00:00:${String(i).padStart(2, '0')}Z`)
    const snapshots = await listSnapshots()
    expect(snapshots).toHaveLength(20)
    expect(snapshots[0].savedAt).toBe('2026-10-05T00:00:21Z')
  })

  it('入れ替える前の原稿の控え（選ばなかった原稿など）は、10分ごとの控えに押し出されない', async () => {
    await saveSnapshot({ ...demoReport(), title: '選ばなかった原稿' } as never, '2026-10-04T00:00:00Z', true)
    for (let i = 0; i < 25; i++) await saveSnapshot(demoReport(), `2026-10-06T00:00:${String(i).padStart(2, '0')}Z`)
    const snapshots = await listSnapshots()
    expect(snapshots.some((s) => s.savedAt === '2026-10-04T00:00:00Z' && s.keep)).toBe(true)
    expect(snapshots.filter((s) => !s.keep)).toHaveLength(20)
  })

  it('報告書で使っている写真の ID を集める（作品写真は、どのページの写真も）', () => {
    const report = { ...demoReport(), workPhotos: [{ layout: 2 as const, imageIds: ['ph1'] }, { layout: 1 as const, imageIds: ['ph2'] }] }
    expect(usedImageIds(report)).toEqual(['ph1', 'ph2'])
  })

  it('控えに名前を付けられる（「Word を読み込む前」。バックアップの控えの一覧に出す）', async () => {
    await saveSnapshot(demoReport(), '2026-10-07T00:00:00Z', true, 'Word を読み込む前')
    expect((await listSnapshots()).find((s) => s.savedAt === '2026-10-07T00:00:00Z')).toMatchObject({ keep: true, label: 'Word を読み込む前' })
  })

  it('閉じる直前の写し（localStorage）が、保存した原稿より新しければ、それを保存して使う（書いてすぐ読み込み直したとき）', async () => {
    const memory = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) })
    try {
      const saved = { ...demoReport(), updatedAt: '2026-10-17T00:00:00.000Z' }
      await saveReport(saved)
      const typed = { ...saved, basicInfo: { ...saved.basicInfo, name: '最後に書いた名前' }, updatedAt: '2026-10-17T00:00:01.000Z' }
      keepLeavingCopy(typed)
      expect((await loadReport())?.basicInfo.name).toBe('最後に書いた名前')
      // 写しは IndexedDB に保存して消す（次からは保存した原稿を読む）
      expect(memory.size).toBe(0)
      expect((await loadReport())?.basicInfo.name).toBe('最後に書いた名前')
      // 保存した原稿の方が新しいときは、古い写しを使わずに消す
      keepLeavingCopy(saved)
      expect((await loadReport())?.basicInfo.name).toBe('最後に書いた名前')
      expect(memory.size).toBe(0)
      // この端末から原稿を消すと、写しも消える
      keepLeavingCopy(typed)
      await clearAll()
      expect(memory.size).toBe(0)
      expect(await loadReport()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('写真の大きさ', () => {
  it('縦横比を保って 100mm 四方に収める', () => {
    expect(fitFigureSize({ widthPx: 1200, heightPx: 1600 }, 100)).toEqual({ widthMm: 75, heightMm: 100 })
    expect(fitFigureSize({ widthPx: 1600, heightPx: 800 }, 100)).toEqual({ widthMm: 100, heightMm: 50 })
  })

  it('印刷したときの解像度を計算する', () => {
    expect(Math.round(printDpi({ widthPx: 1181, heightPx: 1181 }, 100, 100))).toBe(300)
  })
})
