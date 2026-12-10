import { describe, expect, it } from 'vitest'
import type { Chapter } from '../model/types'
import { buildBodyDocument, chapterLabel, figureCaption, numberFiguresAndTables, rowSizes, subheadingLabel } from './bodyHtml'

const options = {
  imageSrc: (id: string) => `img/${id}`,
  figureSize: () => ({ widthMm: 50, heightMm: 40 }),
}

const chapters: Chapter[] = [
  {
    id: 'c1',
    title: '企画・立案',
    blocks: [
      { type: 'subheading', id: 's1', title: 'デザイン説明' },
      {
        type: 'paragraph',
        id: 'p1',
        content: [
          { type: 'text', text: 'デザインを考えた' },
          { type: 'ref', targetId: 'f1', withParens: true },
          { type: 'text', text: '。' },
        ],
      },
      { type: 'figureRow', id: 'r1', figures: [{ id: 'f1', imageId: 'i1', caption: 'デザイン画' }] },
      { type: 'table', id: 't1', caption: '使用素材表', widths: 'equal', heights: 'auto', rows: [] },
    ],
  },
  {
    id: 'c2',
    title: '制作過程',
    blocks: [
      { type: 'subheading', id: 's2', title: 'ジャケット' },
      {
        type: 'figureRow',
        id: 'r2',
        figures: [
          { id: 'f2', imageId: 'i2', caption: 'ジャケット前' },
          { id: 'f3', imageId: 'i3', caption: 'ジャケット後ろ' },
        ],
      },
    ],
  },
]

describe('番号付け', () => {
  it('大見出しと中見出しはテンプレートの形式', () => {
    expect(chapterLabel(0)).toBe('Ⅰ．')
    expect(chapterLabel(2)).toBe('Ⅲ．')
    expect(subheadingLabel(0)).toBe('ⅰ．')
    expect(subheadingLabel(7)).toBe('ⅷ．')
  })

  it('図表のタイトルは手順書の形式', () => {
    expect(figureCaption('図', 1, 'デザイン画')).toBe('図1.デザイン画')
    expect(figureCaption('表', 1, '使用素材表')).toBe('表1.使用素材表')
  })

  it('図は本文全体で通し番号、表は別に数える（重複は起こらない）', () => {
    const numbers = numberFiguresAndTables(chapters)
    expect(numbers.get('f1')).toBe(1)
    expect(numbers.get('f2')).toBe(2)
    expect(numbers.get('f3')).toBe(3)
    expect(numbers.get('t1')).toBe(1)
  })
})

describe('buildBodyDocument', () => {
  const html = buildBodyDocument(chapters, options)

  const text = (s: string) => s.replace(/<[^>]+>/g, '')

  it('中見出しの番号は章ごとに振り直す', () => {
    expect(text(html)).toContain('Ⅱ．制作過程')
    expect(text(html)).toContain('ⅰ．ジャケット')
  })

  it('番号と入力部分を分け、入力部分に編集用の目印を付ける', () => {
    expect(html).toMatch(/<h1 class="chapter" id="ch-c2"><span class="num">Ⅱ．<\/span><span data-block-id="c2"[^>]*>制作過程<\/span><\/h1>/)
    expect(html).toMatch(/<figcaption><span class="num">図3.<\/span><span data-block-id="f3"[^>]*>ジャケット後ろ<\/span><\/figcaption>/)
  })

  it('図の参照は番号に置き換わり、句点は括弧の後ろに来る', () => {
    expect(html).toContain('デザインを考えた<span class="fig-ref">（図1）</span>。')
    expect(text(html)).toContain('デザインを考えた（図1）。')
  })

  it('図と表のタイトルが入る', () => {
    expect(text(html)).toContain('図3.ジャケット後ろ')
    expect(text(html)).toContain('表1.使用素材表')
  })

  it('短い表（6行まで）は、ページの終わりで分けない印（keep）を付ける。長い表は分けてよい（学生の試し 7回目 2026-10-30）', () => {
    const table = (id: string, count: number) => ({
      type: 'table' as const,
      id,
      caption: '',
      widths: 'equal' as const,
      heights: 'auto' as const,
      rows: Array.from({ length: count }, (_, i) => ({ id: `${id}r${i}`, cells: [{ id: `${id}c${i}`, text: String(i), imageId: null }] })),
    })
    const doc = buildBodyDocument([{ id: 'c', title: '企画', blocks: [table('short', 6), table('long', 7)] }], options)
    expect(doc).toContain('<div class="data-table keep" data-table-id="short">')
    expect(doc).toMatch(/<div class="data-table( chapter-last)?" data-table-id="long">/)
    expect(doc).toMatch(/\.data-table\.keep\s*\{\s*break-inside: avoid;/)
  })

  it('表のセルの画像：ふつうは全体を入れ、切り抜いた画像は印（crop）と見える位置を付ける（依頼者の選択 2026-10-23 案A）', () => {
    const doc = buildBodyDocument(
      [
        {
          id: 'c',
          title: '企画',
          blocks: [
            {
              type: 'table',
              id: 't',
              caption: '使用素材表',
              widths: 'equal',
              heights: 'photo',
              rows: [
                { id: 'h', cells: [{ id: 'h1', text: '生地見本', imageId: null }] },
                { id: 'r1', cells: [{ id: 'a', text: '', imageId: 'sw1' }] },
                { id: 'r2', cells: [{ id: 'b', text: '', imageId: 'sw2', crop: { x: 20, y: 75 } }] },
              ],
            },
          ],
        },
      ],
      options,
    )
    expect(doc).toContain('<td data-cell-id="a"><img src="img/sw1" alt="">')
    expect(doc).toContain('<td data-cell-id="b"><img src="img/sw2" class="crop" style="object-position:20% 75%" alt="">')
  })

  it('入力の HTML 特殊文字はエスケープする', () => {
    const doc = buildBodyDocument(
      [{ id: 'c', title: 'A&B', blocks: [{ type: 'paragraph', id: 'p', content: [{ type: 'text', text: '<b>x</b>' }] }] }],
      options,
    )
    expect(doc).toContain('A&#38;B')
    expect(doc).not.toContain('<b>x</b>')
  })
})

describe('改ページ', () => {
  it('章の途中の改ページは改ページする。章のいちばん最後の改ページは、印だけで改ページしない（次の章はもう次のページから始まり、空のページができていた）', () => {
    const withBreaks: Chapter[] = [
      { id: 'b1', title: '一', blocks: [{ type: 'paragraph', id: 'q1', content: [{ type: 'text', text: '前' }] }, { type: 'pageBreak', id: 'pb1' }, { type: 'paragraph', id: 'q2', content: [{ type: 'text', text: '後' }] }, { type: 'pageBreak', id: 'pb2' }] },
      { id: 'b2', title: '二', blocks: [{ type: 'paragraph', id: 'q3', content: [{ type: 'text', text: '次' }] }] },
    ]
    const html = buildBodyDocument(withBreaks, options)
    expect(html).toContain('<div class="page-break" data-block-id="pb1"></div>')
    expect(html).toContain('<div class="page-break end" data-block-id="pb2"></div>')
    expect(html).toMatch(/\.page-break\.end\s*\{\s*break-after: auto;/)
  })
})

describe('横に並べる図の大きさ（rowSizes）', () => {
  it('同じ形どうし（縦長と縦長）は、高さをそろえる（今までどおり）', () => {
    expect(rowSizes([{ widthMm: 60, heightMm: 80 }, { widthMm: 30, heightMm: 40 }])).toEqual([{ widthMm: 54, heightMm: 72 }, { widthMm: 54, heightMm: 72 }])
  })
  it('横長と縦長は、見た目の大きさ（面積）をそろえる（依頼者の選択 2026-11-03、mockups/v95 案1）', () => {
    // 4:3 と 3:4 → 72×54 と 54×72（高さをそろえると、縦長は 40.5×54 だった）
    expect(rowSizes([{ widthMm: 80, heightMm: 60 }, { widthMm: 60, heightMm: 80 }])).toEqual([{ widthMm: 72, heightMm: 54 }, { widthMm: 54, heightMm: 72 }])
  })
  it('横長と縦長でも、本文の幅（150mm）に収まる', () => {
    const [a, b] = rowSizes([{ widthMm: 160, heightMm: 90 }, { widthMm: 60, heightMm: 80 }])
    expect(a.widthMm + b.widthMm + 8).toBeLessThanOrEqual(150.1)
    expect(Math.abs(a.widthMm * a.heightMm - b.widthMm * b.heightMm) / (a.widthMm * a.heightMm)).toBeLessThan(0.02)
  })
})

describe('図を小さくする（Figure.small。依頼者の選択 2026-12-10 mockups/v141 案1）', () => {
  const portrait = { imageSrc: (id: string) => `img/${id}`, figureSize: () => ({ widthMm: 60, heightMm: 80 }) }
  const one = (small?: true): Chapter[] => [{ id: 'c', title: '制作', blocks: [{ type: 'figureRow', id: 'g', figures: [{ id: 'f', imageId: 'i', caption: '仮縫い', ...(small ? { small } : {}) }] }] }]
  const sizesIn = (html: string) => [...html.matchAll(/<img src="img\/[^"]*" style="width:([\d.]+)mm;height:([\d.]+)mm"/g)].map((m) => [Number(m[1]), Number(m[2])])

  it('小さくした図は、長い辺 8cm → 6cm（75%）。印がなければ今までどおり', () => {
    expect(sizesIn(buildBodyDocument(one(), portrait))).toEqual([[60, 80]])
    expect(sizesIn(buildBodyDocument(one(true), portrait))).toEqual([[45, 60]])
  })

  it('横に並べた図は、どちらかに印があれば、2枚とも同じ倍率で小さくする（並びのつり合いはそのまま）', () => {
    const pair = (small: boolean): Chapter[] => [
      { id: 'c', title: '制作', blocks: [{ type: 'figureRow', id: 'g', figures: [{ id: 'f1', imageId: 'i1', caption: '前' }, { id: 'f2', imageId: 'i2', caption: '後ろ', ...(small ? { small: true as const } : {}) }] }] },
    ]
    expect(sizesIn(buildBodyDocument(pair(false), portrait))).toEqual([[54, 72], [54, 72]])
    expect(sizesIn(buildBodyDocument(pair(true), portrait))).toEqual([[40.5, 54], [40.5, 54]])
  })
})
