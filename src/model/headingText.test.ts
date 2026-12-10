import { describe, expect, it } from 'vitest'
import { headingFromText, isReferencesTitle, markedLine, numberedLine, subheadingTitle, typedHeading } from './headingText'

describe('段落に打った見出しの形（typedHeading）', () => {
  it('大見出し：「Ⅲ．まとめ」、英字の「I.」「II.」、全角の英字の「Ｉ．」。番号は除き、名前だけにする', () => {
    expect(typedHeading('Ⅲ．まとめ')).toEqual({ level: 1, title: 'まとめ' })
    expect(typedHeading('Ⅴ.仕上げと確認')).toEqual({ level: 1, title: '仕上げと確認' })
    expect(typedHeading('I. 企画・立案')).toEqual({ level: 1, title: '企画・立案' })
    expect(typedHeading('II.制作過程')).toEqual({ level: 1, title: '制作過程' })
    expect(typedHeading('Ｉ．企画・立案')).toEqual({ level: 1, title: '企画・立案' })
    expect(typedHeading('ＩＩ．制作過程')).toEqual({ level: 1, title: '制作過程' })
    // 番号のあとが空白だけ（Word の見出しと同じ）
    expect(typedHeading('Ⅱ　制作過程')).toEqual({ level: 1, title: '制作過程' })
    // 英字のローマ数字でも、空白のあとが日本語の短い行なら見出し（Word の読み込みの試し 2026-11-04：「III まとめ」が前の章にまぎれた）
    expect(headingFromText('III まとめ')).toEqual({ level: 1, title: 'まとめ' })
    expect(headingFromText('II　制作過程')).toEqual({ level: 1, title: '制作過程' })
    expect(headingFromText('ii デザイン説明')).toEqual({ level: 2, title: 'デザイン説明' })
    // 空白のあとが英数字（英語の文）・文（「。」で終わる）・長い行は、見出しにしない
    for (const t of ['I am a student', 'V neck', 'III まとめとして、帯の結び目が大きく早替えに時間がかかったことを反省した。', 'II ' + 'あ'.repeat(31)]) expect(headingFromText(t), t).toBeNull()
  })

  it('中見出し：「ⅱ．袖の刺繍」、英字の「i.」「ii.」', () => {
    expect(typedHeading('ⅱ．袖の刺繍')).toEqual({ level: 2, title: '袖の刺繍' })
    expect(typedHeading('i. 担当衣装のキャラクター')).toEqual({ level: 2, title: '担当衣装のキャラクター' })
    expect(typedHeading('ii.デザイン説明')).toEqual({ level: 2, title: 'デザイン説明' })
    expect(typedHeading('ｉｉｉ．使用素材')).toEqual({ level: 2, title: '使用素材' })
  })

  it('算用数字の形も見出しにする（「第4章」は大見出し、ほかは中見出し。番号は除く。依頼者の選択 2026-10-24 mockups/v53 ② 案B）', () => {
    expect(typedHeading('3．スカート')).toEqual({ level: 2, title: 'スカート' })
    expect(typedHeading('3.スカート')).toEqual({ level: 2, title: 'スカート' })
    expect(typedHeading('1. はじめに')).toEqual({ level: 2, title: 'はじめに' })
    expect(typedHeading('１２）縫製')).toEqual({ level: 2, title: '縫製' })
    expect(typedHeading('2-1 仮縫い')).toEqual({ level: 2, title: '仮縫い' })
    expect(typedHeading('第4章　考察')).toEqual({ level: 1, title: '考察' })
    expect(typedHeading('第十章 考察')).toEqual({ level: 1, title: '考察' })
  })

  it('「（1）」「①」の形は小見出し。「■」などの印は見出しにしない（依頼者の選択 2026-11-04。前は箇条書きの印として見出しにしなかった）', () => {
    expect(typedHeading('（1）素材について')).toEqual({ level: 3, title: '素材について' })
    expect(typedHeading('(2) 素材')).toEqual({ level: 3, title: '素材' })
    expect(typedHeading('（１）　素材')).toEqual({ level: 3, title: '素材' })
    expect(typedHeading('①素材')).toEqual({ level: 3, title: '素材' })
    expect(typedHeading('⑳素材')).toEqual({ level: 3, title: '素材' })
    for (const t of ['■まとめ', '●まとめ', '★ポイント']) expect(typedHeading(t), t).toBeNull()
    // 文は見出しにしない（中見出しの「3．」と同じ決まり）
    for (const t of ['（1）生地を裁断した', '①まず、生地を選ぶ', '（1）素材について書いた。']) expect(typedHeading(t), t).toBeNull()
  })

  it('見出しの欄に貼ったとき・「中見出しにする」で外す番号（numberedLine）は、「（1）」「①」「■」も外す', () => {
    expect(numberedLine('（1）素材について')?.title).toBe('素材について')
    expect(numberedLine('①素材')?.title).toBe('素材')
    expect(numberedLine('■まとめ')?.title).toBe('まとめ')
    expect(numberedLine('Ⅱ．制作過程')?.title).toBe('制作過程')
    expect(numberedLine('2-1 仮縫い')?.title).toBe('仮縫い')
    expect(numberedLine('素材について')).toBeNull()
    expect(subheadingTitle('（1）素材')).toBe('素材')
    expect(subheadingTitle('①素材')).toBe('素材')
    expect(subheadingTitle('素材')).toBe('素材')
  })

  it('算用数字などで始まる文は見出しにしない（長い・「、」がある・文の終わりの形・数字の続き・英字の番号）', () => {
    for (const t of ['1．袖を大きく膨らませた。', '1．袖を大きく膨らませた', '2.5cm短くした', '3．素材は、綿を使う', `1．${'あ'.repeat(21)}`, '①生地を裁つ', '■布が重いです', 'A. 素材', '10cm短くした', '（1）']) expect(typedHeading(t), t).toBeNull()
  })

  it('番号だけ（名前がない）は見出しにしない', () => {
    for (const t of ['Ⅲ．', 'Ⅲ', 'ⅱ．', 'II.', 'Ⅲ．．', 'ⅡⅢ', 'Ⅲ．（）']) expect(typedHeading(t), t).toBeNull()
  })

  it('文（「。」「！」「？」で終わる）・長い行は見出しにしない', () => {
    expect(typedHeading('Ⅲ．まとめとして、今回の制作を振り返る。')).toBeNull()
    expect(typedHeading('ⅰ．布を裁つ！')).toBeNull()
    expect(typedHeading(`Ⅲ．${'あ'.repeat(41)}`)).toBeNull()
    expect(typedHeading(`Ⅲ．${'あ'.repeat(40)}`)).toEqual({ level: 1, title: 'あ'.repeat(40) })
  })

  it('ふつうの文は見出しにしない（英字の「I」で始まる文なども）', () => {
    for (const t of ['I think so.', 'In this report', '筆者が担当したのは、', 'いろいろ試した', 'Vネックにした']) expect(typedHeading(t), t).toBeNull()
  })

  it('英字のローマ数字に「．」がなくても、すぐ後ろが日本語なら見出しにする（「iiiスカート」。学生の試し 2026-10-23）', () => {
    expect(typedHeading('iiiスカート')).toEqual({ level: 2, title: 'スカート' })
    expect(typedHeading('ivデザイン画')).toEqual({ level: 2, title: 'デザイン画' })
    expect(typedHeading('ｉｉｉスカート')).toEqual({ level: 2, title: 'スカート' })
    expect(typedHeading('IIIまとめ')).toEqual({ level: 1, title: 'まとめ' })
    // 服の言葉・英字の言葉・文は見出しにしない
    for (const t of ['Vネックにした', 'Iラインのスカート', 'Xライン', 'iPhoneで撮った', 'XLサイズ', 'iiスカートを縫った。', 'Ivスカート']) expect(typedHeading(t), t).toBeNull()
  })

  it('前後の空白は除く', () => {
    expect(typedHeading('  Ⅲ．まとめ  ')).toEqual({ level: 1, title: 'まとめ' })
  })

  it('Word から読み込むときの見分け方（headingFromText）は、今までどおり（「Ⅲ．」だけでも見出しの形とみなす）', () => {
    expect(headingFromText('Ⅰ．企画・立案')).toEqual({ level: 1, title: '企画・立案' })
    expect(headingFromText('Ⅲ．まとめとして、今回の制作を振り返る。')).toEqual({ level: 1, title: 'まとめとして、今回の制作を振り返る。' })
  })
})

describe('番号・印で始まる行（markedLine：文末の「。」を自動で付けない・貼った行をつながない）', () => {
  it('「1．ミシン」「（1）素材」「①素材」「■まとめ」。ローマ数字・「第4章」は含めない', () => {
    for (const line of ['1．ミシン', '2.アイロン', '（1）素材', '①素材', '■まとめ']) expect(markedLine(line), line).toBe(true)
    for (const line of ['Ⅲ．まとめ', 'ⅱ．袖の刺繍', 'iiiスカート', '第4章 考察', '本文の段落である。']) expect(markedLine(line), line).toBe(false)
  })
})

describe('「2-1 仮縫い」の形（学生の試し 2回目 2026-10-29）', () => {
  it('章-節の番号の行は、打って Enter で中見出しにする。「2.5cm」などの文はしない', () => {
    expect(typedHeading('2-1 パターンと仮縫い')).toEqual({ level: 2, title: 'パターンと仮縫い' })
    expect(typedHeading('2.1　仮縫い')).toEqual({ level: 2, title: '仮縫い' })
    expect(typedHeading('2-1パターン')).toEqual({ level: 2, title: 'パターン' })
    expect(typedHeading('2.5cm短くした')).toBeNull()
    expect(typedHeading('2-3cm幅のテープ')).toBeNull()
    expect(headingFromText('2-1 パターンと仮縫い')).toBeNull()
  })
})

describe('参考文献の題（isReferencesTitle）', () => {
  it('語のつなぎ方が違っても、文献を表す語だけの題なら参考文献とみなす（プロデューサー・ジャーナリストコースの先生から 2026-12-10）', () => {
    for (const t of ['参考文献', '引用・参考文献', '引用文献、参考文献', '引用文献，参考文献', '引用文献/参考文献', '引用文献 参考文献', '引用文献及び参考文献', '参考文献と参考URL', '参考文献・参考サイト', '参考文献・Webサイト', '【引用・参考文献】', '参考文献一覧', '参考資料', '出典', '文献']) {
      expect(isReferencesTitle(t), t).toBe(true)
    }
  })

  it('文の形の題や、ほかの語の入った題、「資料」「URL」だけの題は当てない', () => {
    for (const t of ['参考にした資料', '文献調査', '資料', 'URL', '引用', '参考文献を読んで考えたこと', '制作の参考', 'まとめと参考文献の整理']) {
      expect(isReferencesTitle(t), t).toBe(false)
    }
  })
})
