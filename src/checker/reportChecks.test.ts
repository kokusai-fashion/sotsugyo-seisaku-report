import { describe, expect, it } from 'vitest'
import { currentConfig } from '../config'
import * as ops from '../editor/reportOps'
import type { LayoutInfo } from '../layout/measure'
import { demoReport } from '../model/demoReport'
import { typedHeading } from '../model/headingText'
import { abstractOpening } from '../model/template'
import type { Report } from '../model/types'
import { abstractCapacity, abstractCharCount, checkReport, checkReportDetailed, countedBodyPages, typedHeadingNumber } from './reportChecks'

const layout = (over: Partial<LayoutInfo> = {}): LayoutInfo => ({
  kinds: [],
  bodyPages: 5,
  abstractPages: 1,
  abstractLines: 18,
  tocPageNumbers: {},
  figuresPerBodyPage: [],
  pageBreaks: [],
  ...over,
})

const ids = (r: Report, l?: LayoutInfo) => checkReport(r, currentConfig, l).map((f) => f.ruleId)

/** 画像や参照などを満たした「指摘のない」報告書 */
function cleanReport(): Report {
  let r = demoReport()
  r = ops.setText(r, 'p1', '筆者が担当したのは、主人公の衣装である。')
  r = ops.setText(r, 'p2', 'デザインを考えた（図1）。')
  // 本文の「表1」は、確定すると表へのつながりになる（見本のデータは文字のままなので、書いて確定したときと同じにする）
  r = ops.setText(r, 'p3', '表1に使用した素材をまとめる。')
  r = ops.setText(r, 'p4', '前身頃には金のブレードを縫い付けた。')
  // 抄録の文（下）は、本文から抜き出したもの（本文にない文は「本文にない内容かもしれない文がある」になる：abstractSource.ts）
  r = ops.setText(r, 'p5', `袖口には細かいピンタックを施した。${'あ'.repeat(84)}である。`)
  r = {
    ...r,
    // 抄録は704字（1文は88字。150字より長い文は「1文が長すぎる」の指摘になる）
    abstract: { paragraphs: [{ type: 'paragraph', id: 'a1', content: [{ type: 'text', text: ('あ'.repeat(84) + 'である。').repeat(8) }] }] },
    body: r.body.map((c) => ({
      ...c,
      blocks: c.blocks.map((b) =>
        b.type === 'figureRow'
          ? { ...b, figures: b.figures.map((f) => ({ ...f, imageId: 'img1' })) }
          : b.type === 'table'
            ? { ...b, rows: b.rows.map((row, i) => (i === 0 ? row : { ...row, cells: row.cells.map((c, k) => (k === 2 ? { ...c, imageId: 'sw' } : c)) })) }
            : b,
      ),
    })),
    workPhotos: [{ layout: 2, imageIds: ['ph1', 'ph2'] }],
  }
  return r
}

describe('checkReport', () => {
  it('条件を満たした報告書には指摘がない', () => {
    expect(checkReport(cleanReport(), currentConfig, layout())).toEqual([])
  })

  it('架空の見本の誤りを見つける（文章のルールには紙面上の位置が付く）', () => {
    const findings = checkReport(demoReport(), currentConfig, layout())
    const firstPerson = findings.find((f) => f.ruleId === 'first-person')
    expect(firstPerson).toMatchObject({ area: 'body', blockId: 'p1', severity: 'error' })
    expect(findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['digit-fullwidth', 'desu-masu', 'seisaku', 'choon-dash', 'figure-image', 'photos-required']))
  })

  it('表紙の未入力の項目とコースを指摘する', () => {
    const r = { ...cleanReport(), basicInfo: { studentId: '', name: '', courseId: 'none', subtitleInput: '' } }
    expect(ids(r, layout()).filter((x) => x === 'required-field')).toHaveLength(4)
  })

  it('サブタイトルを使わないコースは、サブタイトルが空でも指摘しない。はみ出し・決まり文句の打ち込みも見ない（依頼者の選択 2026-11-09）', () => {
    const r = cleanReport()
    const config = { ...currentConfig, courses: currentConfig.courses.map((c) => (c.id === r.basicInfo.courseId ? { ...c, noSubtitle: true } : c)) }
    const empty = { ...r, basicInfo: { ...r.basicInfo, subtitleInput: '' } }
    expect(checkReport(empty, config, layout()).filter((f) => f.blockId === 'basic:subtitleInput')).toEqual([])
    const over = layout({ coverSubtitle: { fontPt: 11, ratio: 1.1, chars: 32, fitChars: 29 } })
    expect(checkReport(r, config, over).filter((f) => f.blockId === 'basic:subtitleInput')).toEqual([])
    // 使うコースは、今までどおり空なら指摘する
    expect(checkReport(empty, currentConfig, layout()).filter((f) => f.blockId === 'basic:subtitleInput').map((f) => f.ruleId)).toEqual(['required-field'])
  })

  it('表紙のサブタイトルが、いちばん小さい文字でも枠からはみ出すときはエラー（組んだ紙面で測った結果から判定する）', () => {
    const r = cleanReport()
    const over = layout({ coverSubtitle: { fontPt: 11, ratio: 1.1, chars: 32, fitChars: 29 } })
    const f = checkReport(r, currentConfig, over).find((x) => x.ruleId === 'cover-subtitle-fit')
    expect(f).toMatchObject({ severity: 'error', source: 'guide', area: 'cover', blockId: 'basic:subtitleInput', start: 0, end: r.basicInfo.subtitleInput.length })
    expect(f?.title).toBe('サブタイトルが長く、表紙の1行に入りません')
    expect(f?.detail).toContain('いちばん小さい文字（11pt）にしても、枠からはみ出します（今 32字・29字くらいまで入ります）')
    // 題目は申告書と同じにするので、「短くする」とは言わない
    expect(f?.detail).toContain('申告書')
    expect(f?.detail).not.toContain('短く')
    // 入っている（測った誤差くらいのはみ出しは見ない）・組版の結果がない
    expect(ids(r, layout({ coverSubtitle: { fontPt: 17.5, ratio: 0.98, chars: 16, fitChars: 16 } }))).not.toContain('cover-subtitle-fit')
    expect(ids(r, layout({ coverSubtitle: { fontPt: 22, ratio: 1.001, chars: 10, fitChars: 10 } }))).not.toContain('cover-subtitle-fit')
    expect(ids(r)).not.toContain('cover-subtitle-fit')
  })

  it('氏名に数字や「学籍番号」が入っていたらエラー（2行ぶんを氏名の欄に貼り付けたときなど）', () => {
    const withName = (name: string) => ({ ...cleanReport(), basicInfo: { ...cleanReport().basicInfo, name } })
    const f = checkReport(withName('文化　花子学籍番号　00ZZ0123'), currentConfig, layout()).find((x) => x.ruleId === 'name-text')
    expect(f).toMatchObject({ severity: 'error', area: 'cover', blockId: 'basic:name', title: '氏名に数字や「学籍番号」が入っている' })
    expect(ids(withName('文化　花子１'), layout())).toContain('name-text')
    expect(ids(withName('文化　花子　学 籍 番 号'), layout())).toContain('name-text')
    expect(ids(withName('文化　花子'), layout())).not.toContain('name-text')
  })

  it('表紙の学籍番号・氏名が、欄（下線の幅）からはみ出すときはエラー（組んだ紙面で測った結果から判定する）', () => {
    const r = cleanReport()
    const over = layout({ coverFields: { name: { ratio: 1.4, chars: 20, fitChars: 13 }, studentId: { ratio: 0.6, chars: 8, fitChars: 13 } } })
    const found = checkReport(r, currentConfig, over).filter((x) => x.ruleId === 'cover-field-fit')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'error', area: 'cover', blockId: 'basic:name', title: '表紙の氏名が長く、欄に入りません', start: 0, end: r.basicInfo.name.length })
    expect(found[0].detail).toContain('今 20字・13字くらいまで入ります')
    const idOver = layout({ coverFields: { studentId: { ratio: 1.2, chars: 14, fitChars: 11 } } })
    expect(checkReport(r, currentConfig, idOver).find((x) => x.ruleId === 'cover-field-fit')?.title).toBe('表紙の学籍番号が長く、欄に入りません')
    // 測った誤差くらいのはみ出し・組版の結果がないときは見ない
    expect(ids(r, layout({ coverFields: { name: { ratio: 1.001, chars: 5, fitChars: 5 } } }))).not.toContain('cover-field-fit')
    expect(ids(r)).not.toContain('cover-field-fit')
  })

  it('氏名の姓と名の間が半角の空白なら、全角にするように知らせる', () => {
    const r = { ...cleanReport(), basicInfo: { ...cleanReport().basicInfo, name: '文化 花子' } }
    const f = checkReport(r, currentConfig, layout()).find((x) => x.ruleId === 'name-space')
    expect(f).toMatchObject({ blockId: 'basic:name', start: 2, end: 3, detail: '半角の空白 → 全角の空白（例：文化　花子）' })
    expect(ids({ ...r, basicInfo: { ...r.basicInfo, name: '文化　花子' } }, layout())).not.toContain('name-space')
    // 全角の空白が2つ続いた・英字の名前（半角の空白のまま）
    expect(checkReport({ ...r, basicInfo: { ...r.basicInfo, name: '文化　　花子' } }, currentConfig, layout()).find((x) => x.ruleId === 'name-space')).toMatchObject({ start: 2, end: 4, detail: '空白は1つにする（例：文化　花子）' })
    expect(ids({ ...r, basicInfo: { ...r.basicInfo, name: 'Emma Smith' } }, layout())).not.toContain('name-space')
  })

  it('学籍番号の形：年度の設定に形がなければ、アカウントと同じ形（数字2桁＋英字2〜3字＋数字3〜4桁）で確かめる', () => {
    const withId = (studentId: string) => ({ ...cleanReport(), basicInfo: { ...cleanReport().basicInfo, studentId } })
    const noPattern = { ...currentConfig, studentIdPattern: null }
    const idsOf = (studentId: string) => checkReport(withId(studentId), noPattern, layout()).map((f) => f.ruleId)
    expect(idsOf('あ')).toContain('student-id-format')
    expect(idsOf('22-ZZ-0123')).toContain('student-id-format')
    expect(idsOf('23BK0456')).not.toContain('student-id-format')
    expect(idsOf('00ZZ901')).not.toContain('student-id-format')
    expect(idsOf('')).not.toContain('student-id-format')
  })

  it('氏名の姓と名の間に空白がなければ、全角の空白を入れるように知らせる（英字・空の欄には出さない）', () => {
    const withName = (name: string) => ({ ...cleanReport(), basicInfo: { ...cleanReport().basicInfo, name } })
    expect(checkReport(withName('文化花子'), currentConfig, layout()).find((x) => x.ruleId === 'name-no-space')).toMatchObject({ severity: 'warning', blockId: 'basic:name', title: '姓と名の間に全角の空白を入れる' })
    expect(ids(withName('文化　花子'), layout())).not.toContain('name-no-space')
    expect(ids(withName('EmmaSmith'), layout())).not.toContain('name-no-space')
    expect(ids(withName(''), layout())).not.toContain('name-no-space')
  })

  it('抄録の字数・行数・ページ数を判定する', () => {
    const r = cleanReport()
    expect(abstractCharCount(r)).toBe(704)
    const short = { ...r, abstract: { paragraphs: [{ type: 'paragraph' as const, id: 'a1', content: [{ type: 'text' as const, text: '短い。' }] }] } }
    const finding = checkReport(short, currentConfig, layout()).find((f) => f.ruleId === 'abstract-length')
    expect(finding?.detail).toBe('現在 3字。あと597字')
    // 行数の上限はなく、1ページに入っていればよい（2026-10-31。前は 15〜23行で、24行は直すところだった）
    expect(ids(r, layout({ abstractLines: 24 }))).not.toContain('abstract-lines')
    expect(ids(r, layout({ abstractLines: 12 }))).toContain('abstract-lines')
    expect(ids(r, layout({ abstractPages: 2 }))).toContain('abstract-one-page')
  })

  it('抄録に図表の番号（「図1」「（表２）」）があれば、書き直してもらう（要確認。本文は見ない。書き始める前は見ない）', () => {
    const r = cleanReport()
    expect(ids(r, layout())).not.toContain('abstract-figure-ref')
    const text = '図1に示すように袖を膨らませた。素材は表にまとめた（表２）。地図1枚を参考にした。'
    const withRefs = { ...r, abstract: { paragraphs: [{ type: 'paragraph' as const, id: 'a1', content: [{ type: 'text' as const, text }] }] } }
    const found = checkReport(withRefs, currentConfig, layout()).filter((f) => f.ruleId === 'abstract-figure-ref')
    expect(found.map((f) => [text.slice(f.start, f.end), f.severity, f.area, f.detail])).toEqual([
      ['図1', 'warning', 'abstract', '抄録には図表を入れません。「図1」の入った文を書き直してください'],
      ['（表２）', 'warning', 'abstract', '抄録には図表を入れません。「表2」の入った文を書き直してください'],
    ])
    expect(ids({ ...withRefs, abstract: { ...withRefs.abstract, started: false } }, layout())).not.toContain('abstract-figure-ref')
  })

  it('本文が5ページ未満ならエラー。組版の結果がなければページ数は判定しない', () => {
    expect(ids(cleanReport(), layout({ bodyPages: 4 }))).toContain('body-pages')
    expect(ids(cleanReport())).not.toContain('body-pages')
  })

  it('図が本文で出てくる順に並んでいなければ、エラー（後ろの図を指す。依頼者の要望 2026-10-24）', () => {
    // 2章に図2（f9）を足し、1章の最初の段落で図2を先に出す
    let r = ops.insertAfter(cleanReport(), 'p4', { type: 'figureRow', id: 'r9', figures: [{ id: 'f9', imageId: 'img1', caption: '後ろ姿' }] })
    r = ops.setText(r, 'p4', '前身頃には金のブレードを縫い付けた（図2）。')
    expect(ids(r, layout())).not.toContain('figure-order')
    const ref = (id: string) => ({ type: 'ref' as const, targetId: id, withParens: true })
    r = { ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === 'p1' && b.type === 'paragraph' ? { ...b, content: [{ type: 'text' as const, text: '筆者が担当した衣装である' }, ref('f9'), { type: 'text' as const, text: '。' }] } : b)) })) }
    const found = checkReport(r, currentConfig, layout()).find((f) => f.ruleId === 'figure-order')
    expect(found).toMatchObject({ severity: 'error', blockId: 'f9', title: '図1と図2を、本文で出てくる順に並べる' })
    expect(found?.detail).toContain('本文では「（図2）」が「（図1）」より先に出てきます')
  })

  it('図が、本文で指した段落と違う見出しの下にあれば要確認（このままにできる。2026-11-10）', () => {
    // 図1（r1）を、ⅱ．デザイン説明（（図1）を書いた段落 p2）から、ⅲ．使用素材の段落 p3 のあとへ動かす
    const moved = (r: Report): Report => {
      const fig = r.body[0].blocks.find((b) => b.id === 'r1')!
      const blocks = r.body[0].blocks.filter((b) => b.id !== 'r1')
      blocks.splice(blocks.findIndex((b) => b.id === 'p3') + 1, 0, fig)
      return { ...r, body: r.body.map((c, i) => (i === 0 ? { ...c, blocks } : c)) }
    }
    const r = moved(cleanReport())
    const found = checkReport(r, currentConfig, layout()).find((f) => f.ruleId === 'figure-section')
    expect(found).toMatchObject({ severity: 'warning', source: 'supplementary', blockId: 'f1', title: '図1が、本文で指した段落と違う見出しの下にある' })
    expect(found?.detail).toBe('本文で指しているのは「ⅱ．デザイン説明」の段落ですが、図1は「ⅲ．使用素材」の下にあります。パソコンで図を押し、「段落の下へ移す」で、指した段落のすぐ下へ移します')
    // 「段落の下へ移す」：（図1）の段落 p2 のすぐ下へ戻り、要確認は消える
    expect(ops.figurePlacement(r, 'f1')).toMatchObject({ misplaced: true, toParagraph: true, toSectionEnd: false })
    const back = ops.moveFigureRow(r, 'f1', 'paragraph')
    const order = back.body[0].blocks.map((b) => b.id)
    expect(order.indexOf('r1')).toBe(order.indexOf('p2') + 1)
    expect(ids(back, layout())).not.toContain('figure-section')
    expect(ops.figurePlacement(back, 'f1').misplaced).toBe(false)
    // 同じ見出しの下の段落でも指していれば、出さない
    const ref = { type: 'ref' as const, targetId: 'f1', withParens: true }
    const again = { ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === 'p3' && b.type === 'paragraph' ? { ...b, content: [...b.content, ref] } : b)) })) }
    expect(ids(again, layout())).not.toContain('figure-section')
    // 「このままにする」で外せる
    expect(ids({ ...r, acknowledged: [found!.key!] }, layout())).not.toContain('figure-section')
    // もとの場所なら出さない
    expect(ids(cleanReport(), layout())).not.toContain('figure-section')
  })

  it('大見出しを越えて違う所にある図も、要確認になり、「段落の下へ移す」で戻せる', () => {
    // 図1（r1）を、Ⅱ．の中見出し s4 のすぐ下へ動かす（（図1）は Ⅰ．の ⅱ．デザイン説明の段落 p2）
    const base = cleanReport()
    const fig = base.body[0].blocks.find((b) => b.id === 'r1')!
    const r: Report = {
      ...base,
      body: base.body.map((c, i) => {
        if (i === 0) return { ...c, blocks: c.blocks.filter((b) => b.id !== 'r1') }
        if (i !== 1) return c
        const blocks = [...c.blocks]
        blocks.splice(blocks.findIndex((b) => b.id === 's4') + 1, 0, fig)
        return { ...c, blocks }
      }),
    }
    const found = checkReport(r, currentConfig, layout()).find((f) => f.ruleId === 'figure-section')
    expect(found?.detail).toContain('「ⅱ．デザイン説明」の段落ですが、図1は「ⅰ．ジャケット」の下にあります')
    const back = ops.moveFigureRow(r, 'f1', 'paragraph')
    const first = back.body[0].blocks.map((b) => b.id)
    expect(first.indexOf('r1')).toBe(first.indexOf('p2') + 1)
    expect(back.body[1].blocks.some((b) => b.id === 'r1')).toBe(false)
    expect(ids(back, layout())).not.toContain('figure-section')
  })

  it('本文から参照されていない図表を指摘する', () => {
    const r = ops.setText(cleanReport(), 'p2', 'デザインを考えた。')
    expect(ids(r, layout())).toContain('figure-unreferenced')
    expect(ids(r, layout())).not.toContain('table-unreferenced')
  })

  it('参照していない図表の指摘は、直し方（「図1に示す」のように書く）を言う', () => {
    const fig = checkReport(ops.setText(cleanReport(), 'p2', 'デザインを考えた。'), currentConfig, layout()).find((f) => f.ruleId === 'figure-unreferenced')
    expect(fig?.detail).toBe('図の前の段落に「図1に示す」のように書く')
    const table = checkReport(ops.setText(cleanReport(), 'p3', '使用した素材をまとめる。'), currentConfig, layout()).find((f) => f.ruleId === 'table-unreferenced')
    expect(table?.detail).toBe('表の前の段落に「表1に示す」のように書く')
  })

  it('存在しない図の番号を指摘する', () => {
    const r = ops.setText(cleanReport(), 'p4', '縫い付けた（図9）。')
    const finding = checkReport(r, currentConfig, layout()).find((f) => f.ruleId === 'reference-missing')
    expect(finding).toMatchObject({ blockId: 'p4', start: 5, end: 9 })
  })

  it('引用・参考文献の未入力の項目を指摘する', () => {
    const r = { ...cleanReport(), references: [{ type: 'web' as const, id: 'w', siteTitle: 'サイト', url: '', accessedOn: '' }] }
    expect(ids(r, layout()).filter((x) => x === 'reference-field')).toHaveLength(2)
  })

  it('出版年が西暦の4桁にならないときは指摘する（和暦は西暦に直せるので指摘しない）', () => {
    const book = (year: string) => ({ ...cleanReport(), references: [{ type: 'book' as const, id: 'b', author: '著者', title: '書名', publisher: '出版社', year, pages: '' }] })
    expect(ids(book('2019'), layout())).not.toContain('reference-year')
    expect(ids(book('令和3年'), layout())).not.toContain('reference-year')
    expect(ids(book('19'), layout())).toContain('reference-year')
    expect(ids(book('R3'), layout())).toContain('reference-year')
  })

  it('画像の枚数（1ページあたりの目安）は確かめない（依頼者の判断 2026-10-27）', () => {
    expect(ids(cleanReport(), layout({ bodyPages: 0 }))).not.toContain('figures-per-page')
  })
})

describe('改ページ', () => {
  it('改ページでページの半分以上が空いていると注意を出す（半分より少なければ出さない）', () => {
    const report = demoReport()
    expect(ids(report, layout({ pageBreaks: [{ id: 'pb1', page: 4, emptyRatio: 0.7 }] }))).toContain('page-break-gap')
    expect(ids(report, layout({ pageBreaks: [{ id: 'pb1', page: 4, emptyRatio: 0.3 }] }))).not.toContain('page-break-gap')
  })

  it('ひな形の改ページで、その前にまだ書いていないひな形の段落があるうちは出さない（書いたら出す）', () => {
    const base = demoReport()
    const chapter = base.body[0]
    const withBreak = (text: string): Report => ({
      ...base,
      body: [
        {
          ...chapter,
          blocks: [
            ...chapter.blocks,
            { type: 'paragraph', id: 'tp1', hint: '工夫した点を書く', content: text ? [{ type: 'text', text }] : [] },
            { type: 'pageBreak', id: 'pb1' },
          ],
        },
        ...base.body.slice(1),
      ],
    })
    const gap = layout({ pageBreaks: [{ id: 'pb1', page: 4, emptyRatio: 0.7 }] })
    expect(ids(withBreak(''), gap)).not.toContain('page-break-gap')
    expect(ids(withBreak('袖の刺繍を工夫した。'), gap)).toContain('page-break-gap')
  })
})

describe('手で書いた図表の番号', () => {
  it('図とつながっていない（図n）はエラー。その番号の図があれば、打ち直すとつながる（直し方を detail に書く）', () => {
    // 前の版で保存した原稿など、文字のまま残っている（図１）
    const base = demoReport()
    const r: Report = { ...base, body: base.body.map((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === 'p1' && b.type === 'paragraph' ? { ...b, content: [{ type: 'text' as const, text: '袖を大きくした（図１）。' }] } : b)) })) }
    const f = checkReport(r, currentConfig).find((x) => x.ruleId === 'manual-ref')
    expect(f?.severity).toBe('error')
    expect(f?.detail).toBe('この段落を押して書き終えると（Esc・ほかの所を押す）、図1とつながります。「図1」の形でないときは「（図1）」と打ち直します（つながると、番号が自動でそろいます）')
    // 書き直すと（全角の数字のままでも）、図へのつながりになる（2026-10-24 から）
    const fixed = ops.setText(r, 'p1', '袖を大きくした（図１）。')
    expect(fixed.body.flatMap((c) => c.blocks).find((b) => b.id === 'p1')).toMatchObject({ content: expect.arrayContaining([expect.objectContaining({ type: 'ref' })]) })
    expect(checkReport(fixed, currentConfig).some((x) => x.ruleId === 'manual-ref' && x.blockId === 'p1')).toBe(false)
  })

  it('ない番号の（図n）は「図がない」と知らせ、図を入れるよう案内する', () => {
    const r = ops.setText(demoReport(), 'p1', '袖を大きくした（図9）。')
    const findings = checkReport(r, currentConfig).filter((x) => x.blockId === 'p1')
    const missing = findings.find((x) => x.ruleId === 'reference-missing')
    expect(missing?.detail).toContain('図を入れる')
    expect(missing?.replacement).toBeUndefined()
    expect(findings.some((x) => x.ruleId === 'manual-ref')).toBe(false)
  })
})

describe('確認済み（補助の指摘を、学生がこのままにする）', () => {
  it('補助のチェックの要確認だけに目印が付き、確認済みにすると数えない（手順書のルール・赤いエラー・全角の英字などは外せない。依頼者の判断 2026-10-29）', () => {
    // 機種依存文字（補助の要確認）・文末の「。」がない（補助のエラー）・全角の英字（補助の要確認だが、そのままにしてよい場面がほぼない）・「です」（手順書のルール）
    const r = ops.setText(demoReport(), 'p1', '衣装のＤＥＳＩＧＮは㎝の形で作ったのです')
    const before = checkReport(r, currentConfig).filter((f) => f.blockId === 'p1')
    const machine = before.find((f) => f.ruleId === 'machine-dependent')
    expect(machine?.key).toBe('machine-dependent|p1|㎝')
    expect(before.find((f) => f.ruleId === 'sentence-end')?.key).toBeUndefined()
    expect(before.find((f) => f.ruleId === 'fullwidth-alpha')?.key).toBeUndefined()
    expect(before.find((f) => f.ruleId === 'desu-masu')?.key).toBeUndefined()
    // 前に確認済みにした赤いエラーの目印が残っていても、隠れずに数える
    const acked = { ...r, acknowledged: [machine!.key!, 'sentence-end|p1|す'] }
    const { findings, acknowledged } = checkReportDetailed(acked, currentConfig)
    expect(findings.some((f) => f.ruleId === 'machine-dependent' && f.blockId === 'p1')).toBe(false)
    expect(findings.some((f) => f.ruleId === 'sentence-end' && f.blockId === 'p1')).toBe(true)
    expect(findings.some((f) => f.ruleId === 'desu-masu' && f.blockId === 'p1')).toBe(true)
    expect(acknowledged.map((f) => f.ruleId)).toEqual(['machine-dependent'])
  })

  it('書き間違えやすい語のエラーは「このままにする」にできない（前に確認済みにしていても隠れず、エラーに数える）。注意の語はできる', () => {
    const config = {
      ...currentConfig,
      wordChecks: [
        { wrong: '見頃', right: '身頃', severity: 'error' as const },
        { wrong: '記事', right: '生地', severity: 'warning' as const },
      ],
    }
    const r = ops.setText(demoReport(), 'p1', '前見頃の記事を選んだ。')
    const before = checkReport(r, config).filter((f) => f.blockId === 'p1')
    const error = before.find((f) => f.ruleId === 'word-見頃')
    const warning = before.find((f) => f.ruleId === 'word-記事')
    expect(error).toMatchObject({ severity: 'error', source: 'supplementary', replacement: '身頃' })
    expect(error?.key).toBeUndefined()
    expect(error).not.toHaveProperty('locked')
    expect(warning?.key).toBe('word-記事|p1|記事')
    // 前の版で「確認済み」にした目印（同じ形）が原稿に残っていても、エラーの語は隠れない
    const acked = { ...r, acknowledged: ['word-見頃|p1|見頃', warning!.key!] }
    const { findings, acknowledged } = checkReportDetailed(acked, config)
    expect(findings.filter((f) => f.blockId === 'p1' && f.ruleId.startsWith('word-')).map((f) => f.ruleId)).toEqual(['word-見頃'])
    expect(acknowledged.map((f) => f.ruleId)).toEqual(['word-記事'])
    expect(checkReport(acked, config).some((f) => f.ruleId === 'word-見頃' && f.severity === 'error')).toBe(true)
  })
})

describe('絵文字・1文の長さ（補助のチェック）', () => {
  it('絵文字は、表紙・本文・図のタイトル・引用・参考文献のどこでもエラーにする（確認済みにはできない。依頼者の判断 2026-10-29）', () => {
    let r = ops.setText(cleanReport(), 'p1', '筆者が担当したのは、主人公の衣装である😊。')
    r = ops.setText(r, 'f1', 'デザイン画✨')
    r = { ...r, basicInfo: { ...r.basicInfo, name: '文化　花子🌸' } }
    r = { ...r, references: [{ type: 'web', id: 'ref2', siteTitle: '衣装の歴史👗まとめ', url: 'https://example.com/', accessedOn: '2026-08-18' }] }
    const emoji = checkReport(r, currentConfig, layout()).filter((f) => f.ruleId === 'emoji')
    expect(emoji.every((f) => f.severity === 'error' && f.source === 'supplementary' && f.title === '絵文字は使わない' && !f.key)).toBe(true)
    expect(emoji.map((f) => [f.area, f.blockId, f.detail])).toEqual([
      ['cover', 'basic:name', '「🌸」を消す'],
      ['body', 'p1', '「😊」を消す'],
      ['body', 'f1', '「✨」を消す'],
      ['references', undefined, '1つ目の文献の「👗」を消す'],
    ])
    const acked = { ...r, acknowledged: ['emoji|p1|😊', 'emoji|ref2|👗'] }
    expect(checkReport(acked, currentConfig, layout()).filter((f) => f.ruleId === 'emoji')).toHaveLength(4)
  })

  it('150字より長い文は、段落だけで警告する（見出し・図のタイトルには当てない）', () => {
    const long = `${'あ'.repeat(160)}である。`
    let r = ops.setText(cleanReport(), 'p4', `前身頃には金のブレードを縫い付けた。${long}`)
    r = ops.setText(r, 's1', long)
    r = ops.setText(r, 'f1', long)
    const found = checkReport(r, currentConfig, layout()).filter((f) => f.ruleId === 'long-sentence')
    expect(found).toEqual([
      expect.objectContaining({ severity: 'warning', source: 'supplementary', area: 'body', blockId: 'p4', start: 18, end: 182, title: '1文が長すぎる（164字）。「。」で区切る' }),
    ])
  })
})

describe('書き間違えやすい語', () => {
  it('年度の設定に一覧があればそれを使い、なければツールに入っている一覧を使う', () => {
    const r = ops.setText(demoReport(), 'p1', '前見頃に芯地を貼った。')
    const words = (config: typeof currentConfig) => checkReport(r, config).filter((x) => x.blockId === 'p1' && x.ruleId.startsWith('word-')).map((x) => x.ruleId)
    expect(words({ ...currentConfig, wordChecks: undefined })).toEqual(['word-見頃'])
    expect(words({ ...currentConfig, wordChecks: [{ wrong: '芯地', right: '接着芯', severity: 'warning' }] })).toEqual(['word-芯地'])
    expect(words({ ...currentConfig, wordChecks: [] })).toEqual([])
  })
})

describe('図・表を消したあとの本文（文が崩れたまま0件にしない）', () => {
  it('文の中の参照は「図?」として残り、エラーになる（直すところに残る）', () => {
    // 手で書いた「図1」が図につながってから、図を消した
    const linked = ops.setText(cleanReport(), 'p2', 'デザイン画を図1に示す。')
    const removed = ops.removeFigure(linked, 'f1')
    expect(ops.findEditable(removed, 'p2')?.text).toBe('デザイン画を図?に示す。')
    const missing = checkReport(removed, currentConfig, layout()).find((f) => f.ruleId === 'reference-missing')
    expect(missing).toMatchObject({ severity: 'error', blockId: 'p2', start: 6, end: 8 })
    expect(missing?.detail).toContain('消した図を指していた所')
  })
})

describe('図表の番号の二重（ツールで書いているときだけの指摘）', () => {
  it('同じ段落に同じ表への参照が2つあると、エラーにする。添えてあるだけの（表1）に下線を引き、それを消すように書く', () => {
    const r = ops.setText(cleanReport(), 'p3', '使用した素材を（表1）に示す（表1）。')
    const f = checkReportDetailed(r, currentConfig, layout()).findings.find((x) => x.ruleId === 'duplicate-ref')
    expect(f).toMatchObject({ severity: 'error', blockId: 'p3', start: 14, end: 18 })
    expect(f?.key).toBeUndefined()
    expect(f).not.toHaveProperty('replacement')
    expect(f?.title).toBe('同じ段落に「表1」が2つある')
    expect(f?.detail).toContain('下線の（表1）を消して1つにします')
    // 学生が、下線の（表1）を消す
    const text = ops.findEditable(r, 'p3')!.text
    const fixed = ops.setText(r, 'p3', text.slice(0, f!.start!) + text.slice(f!.end!))
    expect(ops.findEditable(fixed, 'p3')?.text).toBe('使用した素材を（表1）に示す。')
    expect(checkReportDetailed(fixed, currentConfig, layout()).findings.some((x) => x.ruleId === 'duplicate-ref')).toBe(false)
  })

  it('文の中の「図1」を2回書くのは、書き手が2回指しているので指摘しない。添えた（図1）が重なれば指摘し、確認済みにはできない', () => {
    const twice = ops.setText(cleanReport(), 'p2', '図1の左は袖である。図1の右は帯である（図1）。')
    const f = checkReportDetailed(twice, currentConfig, layout()).findings.find((x) => x.ruleId === 'duplicate-ref')
    expect(f).toBeDefined()
    expect(f?.key).toBeUndefined()
    const plain = ops.setText(cleanReport(), 'p2', '図1の左は袖である。図1の右は帯である。')
    expect(checkReportDetailed(plain, currentConfig, layout()).findings.some((x) => x.ruleId === 'duplicate-ref')).toBe(false)
  })

  it('サブタイトルに決まり文句まで入力していたら、エラーにして、残す部分を detail に書く', () => {
    const r = { ...cleanReport(), basicInfo: { ...cleanReport().basicInfo, subtitleInput: '―海の王女の衣装制作―' } }
    const f = checkReportDetailed(r, currentConfig, layout()).findings.find((x) => x.ruleId === 'subtitle-fixed-text')
    expect(f).toMatchObject({ severity: 'error', area: 'cover', blockId: 'basic:subtitleInput', start: 0, end: 11 })
    expect(f?.detail).toContain('「―〇〇の衣装制作―」')
    expect(f?.detail).toContain('「海の王女」だけを残し')
    const ok = { ...r, basicInfo: { ...r.basicInfo, subtitleInput: '海の王女' } }
    expect(checkReportDetailed(ok, currentConfig, layout()).findings).toEqual([])
  })

  it('提出前チェック（checkReport を直接使う）には、ツールだけの指摘を出さない', () => {
    const r = { ...ops.setText(cleanReport(), 'p3', '素材を（表1）に示す（表1）。'), basicInfo: { ...cleanReport().basicInfo, subtitleInput: '―海の王女の衣装制作―' } }
    const ruleIds = checkReport(r, currentConfig, layout()).map((x) => x.ruleId)
    expect(ruleIds).not.toContain('duplicate-ref')
    expect(ruleIds).not.toContain('subtitle-fixed-text')
  })
})

describe('見出しに手で書いた番号（自動で付く「ⅰ．」と二重になる。ツールで書いているときだけの指摘）', () => {
  const finding = (r: Report, id: string) => checkReportDetailed(r, currentConfig, layout()).findings.find((x) => x.ruleId === 'heading-number' && x.blockId === id)

  it('中見出し・大見出しの初めの「（1）」「1.」「①」「ⅰ．」「Ⅰ．」「第1章」などを警告し、消す番号を detail に書く（下線は後ろの空白まで）', () => {
    for (const [title, rest] of [
      ['（1）担当衣装のキャラクター', '担当衣装のキャラクター'],
      ['(2) デザイン説明', 'デザイン説明'],
      ['1. 使用素材', '使用素材'],
      ['１．使用素材', '使用素材'],
      ['1.2 使用素材', '使用素材'],
      ['①使用素材', '使用素材'],
      ['ⅰ．使用素材', '使用素材'],
      ['ii) 使用素材', '使用素材'],
      ['一、使用素材', '使用素材'],
    ]) {
      const r = ops.setText(cleanReport(), 's1', title)
      const f = finding(r, 's1')
      expect(f, title).toMatchObject({ severity: 'warning', source: 'supplementary', area: 'body', start: 0, title: '中見出しに番号を手で書いている' })
      expect(f?.detail, title).toContain(`「${title.slice(0, f!.end!).trim()}」を消します`)
      // 下線のところを消すと、番号のない見出しになる
      expect(title.slice(f!.end!), title).toBe(rest)
    }
    const chapter = finding(ops.setText(cleanReport(), 'c1', '第1章　企画・立案'), 'c1')
    expect(chapter).toMatchObject({ title: '大見出しに番号を手で書いている', end: 4 })
    expect(chapter?.detail).toContain('「第1章」を消します')
    expect(finding(ops.setText(cleanReport(), 'c1', 'Ⅰ．企画・立案'), 'c1')?.detail).toContain('（Ⅰ．）は自動で付く')
  })

  it('番号ではない数・語の初めは指摘しない（「3.5mm」「100円」「2026年」「CAD」など）', () => {
    for (const title of ['3.5mm のパイピング', '100円ショップの素材', '2026年の公演', '（CAD）で型紙を作る', '1日目の工程', 'Vivid な配色', '使用素材（1）']) {
      expect(finding(ops.setText(cleanReport(), 's1', title), 's1'), title).toBeUndefined()
    }
  })

  it('確認済みにできる。提出前チェック（checkReport を直接使う）には出さない', () => {
    const r = ops.setText(cleanReport(), 's1', '（1）担当衣装のキャラクター')
    const f = finding(r, 's1')!
    expect(finding({ ...r, acknowledged: [f.key!] }, 's1')).toBeUndefined()
    expect(checkReport(r, currentConfig, layout()).some((x) => x.ruleId === 'heading-number')).toBe(false)
  })
})

describe('空の段落（Enter を押して何も書かなかったときなどに残るもの）', () => {
  it('ひな形の説明のない空の段落は「空の段落がある」（「削除」で消すように書く）、説明のある段落は「まだ書いていない段落がある」', () => {
    let r = ops.insertAfter(cleanReport(), 'p4', { type: 'paragraph', id: 'pe', content: [{ type: 'text', text: '' }] })
    r = ops.insertAfter(r, 'pe', { type: 'paragraph', id: 'ph', content: [{ type: 'text', text: '' }], hint: '工夫した点を書く' })
    const found = checkReport(r, currentConfig, layout()).filter((f) => f.ruleId === 'paragraph-empty')
    expect(found.find((f) => f.blockId === 'pe')).toMatchObject({ title: '空の段落がある', detail: '「削除」で、この空の段落を消します' })
    const hinted = found.find((f) => f.blockId === 'ph')
    expect(hinted).toMatchObject({ title: 'まだ書いていない段落がある', detail: '工夫した点を書く' })
  })
})

describe('作品写真が何ページかあるときの指摘（mockups/v38 案A）', () => {
  const photoFindings = (workPhotos: Report['workPhotos']) =>
    checkReport({ ...cleanReport(), workPhotos }, currentConfig).filter((f) => f.area === 'photos').map((f) => ({ ruleId: f.ruleId, detail: f.detail, photoPage: f.photoPage }))

  it('空いている枠は、写真の入っているページごとに「2ページ目：4枚の配置に3枚」。写真のないページは「作品写真の2ページ目が空」', () => {
    expect(photoFindings([{ layout: 4, imageIds: ['a', 'b', 'c'] }, { layout: 4, imageIds: [] }, { layout: 2, imageIds: ['x', 'y'] }])).toEqual([
      { ruleId: 'photos-empty-slot', detail: '1ページ目：4枚の配置に3枚', photoPage: 0 },
      { ruleId: 'photos-empty-page', detail: '写真を入れるか、このページを消す（空のページは PDF に入りません）', photoPage: 1 },
    ])
  })

  it('1ページだけなら今までどおり（ページの番号を付けない）。どのページにも写真がなければ「作品写真を入れる」だけ', () => {
    expect(photoFindings([{ layout: 4, imageIds: ['a'] }])).toEqual([{ ruleId: 'photos-empty-slot', detail: '4枚の配置に1枚', photoPage: undefined }])
    expect(photoFindings([{ layout: 4, imageIds: [] }, { layout: 1, imageIds: [] }]).map((f) => f.ruleId)).toEqual(['photos-required'])
  })
})


describe('本文の段落に、見出しの形で打っている途中（「Ⅲ．まとめ」。Enter・書き終えると見出しになる）', () => {
  /**
   * 段落 id を text にしたときの「機種依存文字を使わない」の字。
   * typing：その段落を書いている途中（見出しになるときの名前は typedHeading。'declined' は「戻す」を押した後で、見出しにならない）。false は書き終えた後
   */
  const machine = (typed: string, typing: boolean | 'declined' = true, id = 'p5') => {
    const r = ops.setText(cleanReport(), id, typed)
    // 原稿の文字（書く欄の文字と同じ。reportEditor.ts の runChecks）
    const text = ops.findEditable(r, id)?.text ?? ''
    const t = typing ? { id, text, heading: typing === 'declined' ? null : typedHeading(text) } : null
    return checkReportDetailed(r, currentConfig, layout(), t)
      .findings.filter((f) => f.ruleId === 'machine-dependent' && f.blockId === id)
      .map((f) => text.slice(f.start, f.end))
  }

  it('行の頭の番号（Ⅲ・ⅱ）には「機種依存文字を使わない」を出さない（見出しになると、番号は組版で付く）', () => {
    expect(machine('Ⅲ．まとめ')).toEqual([])
    expect(machine('ⅱ．袖の刺繍')).toEqual([])
    expect(machine('　Ⅳ　制作を終えて')).toEqual([])
    // 名前を打ち始める前（番号と区切りだけ）も、打っている途中なので出さない
    expect(machine('Ⅲ')).toEqual([])
    expect(machine('Ⅲ．')).toEqual([])
    expect(machine('ⅱ')).toEqual([])
  })

  it('番号のほかの機種依存文字・見出しにならない文は、打っている途中でも指摘する', () => {
    expect(machine('Ⅲ．㎝の工程')).toEqual(['㎝'])
    // 丸数字（①〜⑳）は指摘しない（使うことがある：依頼者の判断 2026-10-31）
    expect(machine('①の工程で、②の布を使った。')).toEqual([])
    // 見出しの名前に入る2つ目の番号（見出しになっても消えない）
    expect(machine('Ⅲⅱ．まとめ')).toEqual(['ⅱ'])
    expect(machine('Ⅲ．これは見出しではなく、文として書いたものである。')).toEqual(['Ⅲ'])
    expect(machine('工程はⅢ段階に分けた。')).toEqual(['Ⅲ'])
    // 見出しにしたのを「戻す」で段落に戻した文は、もう見出しにならない
    expect(machine('Ⅲ．まとめ', 'declined')).toEqual(['Ⅲ'])
  })

  it('書き終えても段落のままなら・抄録の段落・提出前チェック（Word）は、今までどおり指摘する', () => {
    expect(machine('Ⅲ．まとめ', false)).toEqual(['Ⅲ'])
    expect(machine('Ⅲ．', false)).toEqual(['Ⅲ'])
    expect(machine('Ⅲ．まとめ', true, 'a1')).toEqual(['Ⅲ'])
    const r = ops.setText(cleanReport(), 'p5', 'Ⅲ．まとめ')
    expect(checkReport(r, currentConfig, layout()).filter((f) => f.ruleId === 'machine-dependent').map((f) => f.blockId)).toEqual(['p5'])
  })

  it('見出しになると消える番号の終わりの位置（typedHeadingNumber）', () => {
    expect(typedHeadingNumber('Ⅲ．まとめ', typedHeading('Ⅲ．まとめ'))).toBe(2)
    expect(typedHeadingNumber('　Ⅳ　制作を終えて　', typedHeading('　Ⅳ　制作を終えて　'))).toBe(3)
    expect(typedHeadingNumber('Ⅲ．', null)).toBe(2)
    expect(typedHeadingNumber('Ⅲ．ま', null)).toBeNull()
    expect(typedHeadingNumber('Ⅱⅱ', null)).toBeNull()
  })
})

describe('学生の試し 2回目（2026-10-29）の直し', () => {
  it('抄録の行が多すぎて1ページに収まらないときは、1ページに入る行数と何行多いかを書いた1件だけ（行数の上限はない：2026-10-31）', () => {
    const r = cleanReport()
    const capacity = abstractCapacity(currentConfig)
    expect(capacity).toBe(24)
    const over = checkReport(r, currentConfig, layout({ abstractLines: 26, abstractPages: 2 }))
    expect(over.filter((f) => f.ruleId.startsWith('abstract-')).map((f) => f.ruleId)).toEqual(['abstract-one-page'])
    expect(over.find((f) => f.ruleId === 'abstract-one-page')?.detail).toBe('現在 26行（1ページは24行まで）。2行多い。文を短くするか、段落をまとめて減らします')
    expect(checkReport(r, currentConfig, layout({ abstractLines: 12 })).find((f) => f.ruleId === 'abstract-lines')?.detail).toBe('現在 12行。あと3行以上')
  })

  it('学籍番号の形の要確認に、どの形が正しいかを書く', () => {
    const r = cleanReport()
    const bad = { ...r, basicInfo: { ...r.basicInfo, studentId: 'あいう' } }
    expect(checkReport(bad, currentConfig, layout()).find((f) => f.ruleId === 'student-id-format')?.detail).toBe('大学のメールアドレスの @ の前と同じ形（数字2けた＋英字2〜3字＋数字3〜4けた）か確かめます')
  })

  it('抄録の書き出しの文（「本制作報告書は、」）が入ったままの段落には「文末に「。」」を言わない（続きを書いて「。」がなければ言う）', () => {
    const r = cleanReport()
    const a1 = r.abstract.paragraphs[0]
    const withText = (text: string) => ({ ...r, abstract: { ...r.abstract, paragraphs: [{ ...a1, content: [{ type: 'text' as const, text }] }, ...r.abstract.paragraphs.slice(1)] } })
    const end = (text: string) => checkReport(withText(text), currentConfig, layout()).some((f) => f.ruleId === 'sentence-end' && f.blockId === a1.id)
    const opening = abstractOpening(currentConfig, r.basicInfo.courseId)
    expect(end(opening)).toBe(false)
    expect(end(`${opening}卒業イベントの衣装について`)).toBe(true)
  })

  it('「：」「…」で終えた段落には「文末に「。」」を言わない', () => {
    const r = cleanReport()
    const p = r.body[0].blocks.find((b) => b.type === 'paragraph')!
    for (const end of ['使った材料は次のとおり：', 'そして…']) {
      const ended = { ...r, body: r.body.map((c, i) => (i === 0 ? { ...c, blocks: c.blocks.map((b) => (b.id === p.id ? { ...b, content: [{ type: 'text' as const, text: end }] } : b)) } : c)) }
      expect(checkReport(ended, currentConfig, layout()).some((f) => f.ruleId === 'sentence-end' && f.blockId === p.id)).toBe(false)
    }
  })
})

describe('本文の「参考文献」の見出しの下（届いた声 1208-003：コースによっては、引用・参考文献を本文の大見出しの1つとして書く）', () => {
  const para = (id: string, text: string) => ({ type: 'paragraph' as const, id, content: [{ type: 'text' as const, text }] })
  const BOOK = '文化花子『舞台衣装の歴史』文化出版局、２０１９年'
  const URL = 'https://example.com/costume'
  const withChapter = (title: string): Report => {
    const r = cleanReport()
    return { ...r, body: [...r.body, { id: 'cRefs', title, blocks: [para('r1', BOOK), para('r2', URL)] }] }
  }
  const of = (r: Report, id: string) => checkReport(r, currentConfig, layout()).filter((f) => f.blockId === id).map((f) => f.ruleId)

  it('大見出し「参考文献」の下の段落には、文末の「。」・体言止め・1文の長さを出さない（ほかのルールは出す）', () => {
    for (const title of ['参考文献', '引用・参考文献', '引用文献', '参考URL', 'Ⅺ．参考文献', '引用文献、参考文献', '引用文献・参考文献・参考URL']) {
      const r = withChapter(title)
      expect(of(r, 'r1'), title).not.toContain('sentence-end')
      expect(of(r, 'r1'), title).not.toContain('taigen-dome')
      expect(of(r, 'r2'), title).not.toContain('sentence-end')
      // 全角の数字（２０１９）は、文献の中でも直す
      expect(of(r, 'r1'), title).toContain('digit-fullwidth')
    }
  })

  it('ふつうの大見出しの下なら、今までどおり文末の「。」を出す', () => {
    const r = withChapter('まとめと今後')
    expect(of(r, 'r1')).toContain('sentence-end')
    expect(of(r, 'r2')).toContain('sentence-end')
  })

  it('中見出し「参考文献」の下は、次の中見出しまで', () => {
    const r = cleanReport()
    const blocks = [para('q0', '本文の文である'), { type: 'subheading' as const, id: 's1', title: '参考文献' }, para('q1', BOOK), { type: 'subheading' as const, id: 's2', title: '今後の課題' }, para('q2', '次の作品に生かしたい')]
    const withSub = { ...r, body: [...r.body, { id: 'cEnd', title: 'おわりに', blocks }] }
    expect(of(withSub, 'q0')).toContain('sentence-end')
    expect(of(withSub, 'q1')).not.toContain('sentence-end')
    expect(of(withSub, 'q2')).toContain('sentence-end')
  })
})

describe('countedBodyPages（本文の「参考文献」の大見出しの章のページは、本文のページに数えない。依頼者の選択 2026-12-08）', () => {
  const chapters = (titles: string[]): Report => ({ ...cleanReport(), body: titles.map((title, i) => ({ id: `k${i}`, title, blocks: [] })) })

  it('最後の章が「参考文献」なら、その始まりのページから後ろを数えない', () => {
    const r = chapters(['企画・立案', '制作過程', 'まとめ', '参考文献'])
    const l = layout({ bodyPages: 7, tocPageNumbers: { k0: 1, k1: 3, k2: 5, k3: 6 } })
    expect(countedBodyPages(r, l)).toBe(5)
    // 5ページ以上なので、本文のページの指摘は出ない。4ページになると出る（「現在 4ページ」）
    expect(ids(r, l)).not.toContain('body-pages')
    const short = layout({ bodyPages: 6, tocPageNumbers: { k0: 1, k1: 2, k2: 4, k3: 5 } })
    expect(checkReport(r, currentConfig, short).find((f) => f.ruleId === 'body-pages')?.detail).toBe('現在 4ページ（引用・参考文献のページは含めない）')
  })

  it('「引用文献」「参考文献」の章が2つ続いても、途中にあっても、その章のページだけを除く', () => {
    const two = chapters(['制作過程', 'まとめ', '引用文献', '参考文献'])
    expect(countedBodyPages(two, layout({ bodyPages: 8, tocPageNumbers: { k0: 1, k1: 5, k2: 7, k3: 8 } }))).toBe(6)
    const middle = chapters(['制作過程', '引用文献・参考文献', 'おわりに'])
    expect(countedBodyPages(middle, layout({ bodyPages: 7, tocPageNumbers: { k0: 1, k1: 5, k2: 7 } }))).toBe(5)
  })

  it('前のページに詰めた参考文献の章（コースで詰めるとき）は、始まりのページ（前の章の本文もある）を数える', () => {
    const r = chapters(['企画・立案', '制作過程', 'まとめ', '参考文献'])
    const l = layout({ bodyPages: 6, tocPageNumbers: { k0: 1, k1: 3, k2: 5, k3: 6 } })
    // 詰めないコースは、今までどおり始まりのページから除く
    expect(countedBodyPages(r, l)).toBe(5)
    expect(countedBodyPages(r, l, true)).toBe(6)
    // 「次のページへ」を押した参考文献の章は、新しいページから（始まりのページから除く）
    r.body[3] = { ...r.body[3], joined: false }
    expect(countedBodyPages(r, l, true)).toBe(5)
  })

  it('参考文献の章がなければ、組んだ本文のページ数のまま', () => {
    const r = chapters(['企画・立案', '制作過程', 'まとめ'])
    expect(countedBodyPages(r, layout({ bodyPages: 6, tocPageNumbers: { k0: 1, k1: 3, k2: 5 } }))).toBe(6)
  })
})
