import { describe, expect, it } from 'vitest'
import type { PageKind } from '../layout/measure'
import { chosenText, describePages, parsePageChoice } from './pageChoice'

// 表紙・抄録・目次・本文6ページ・引用・参考文献1ページ・作品写真2ページ（位置 0〜11）
const KINDS: PageKind[] = ['cover', 'abstract', 'toc', 'body', 'body', 'body', 'body', 'body', 'body', 'references', 'photos', 'photos']
const NONE = new Set<number>()
const pick = (text: string, skipped: ReadonlySet<number> = NONE) => {
  const r = parsePageChoice(text, KINDS, skipped)
  return r.ok ? { indices: r.pages.indices, label: chosenText(r.pages), tag: r.pages.tag } : { error: r.error }
}

describe('parsePageChoice（PDF にするページを番号・言葉で選ぶ）', () => {
  it('番号は紙面の番号（本文の1ページめが 1）。「1, 3」は本文の1ページと3ページ', () => {
    expect(pick('1, 3')).toEqual({ indices: [3, 5], label: '本文 1ページ・本文 3ページ（2ページ）', tag: '本文1・3ページ' })
  })
  it('「5-7」は続いたページ。引用・参考文献のページは本文の続きの番号', () => {
    expect(pick('5-7')).toEqual({ indices: [7, 8, 9], label: '本文 5〜6ページ・参考文献 7ページ（3ページ）', tag: '本文5-6ページ・参考文献7ページ' })
  })
  it('言葉もまぜられる（「目次, 1-2」）。紙面の順に並ぶ', () => {
    expect(pick('1-2, 目次')).toEqual({ indices: [2, 3, 4], label: '目次・本文 1〜2ページ（3ページ）', tag: '目次・本文1-2ページ' })
  })
  it('全角の数字・読点・「〜」・「ページ」・「本文」付きでも読める', () => {
    expect(pick('１、３〜４ページ')).toEqual(pick('1,3-4'))
    expect(pick('本文 2ページ')).toEqual(pick('2'))
    expect(pick('2ー3')).toEqual(pick('2-3'))
    expect(pick('3p')).toEqual(pick('3'))
  })
  it('逆の順（「4-2」）・重なり（「1-3, 2」）もそろえる', () => {
    expect(pick('4-2')).toEqual(pick('2-4'))
    expect(pick('1-3, 2').indices).toEqual([3, 4, 5])
  })
  it('作品写真：「作品写真」はすべて、「作品写真 2」は2ページめ', () => {
    expect(pick('作品写真')).toEqual({ indices: [10, 11], label: '作品写真 1・作品写真 2（2ページ）', tag: '作品写真1・作品写真2' })
    expect(pick('作品写真 2')).toEqual({ indices: [11], label: '作品写真 2（1ページ）', tag: '作品写真2' })
  })
  it('ない番号・分からない言葉・0 は、作らずに知らせる', () => {
    expect(pick('1, 9')).toEqual({ error: 'ページの番号は 7 までです（「9」）' })
    expect(pick('0')).toEqual({ error: 'ページの番号は 1 から入れます' })
    expect(pick('あとがき')).toEqual({ error: '「あとがき」は分かりません（番号か、表紙・抄録・目次・作品写真で入れます）' })
  })
  it('PDF に入らないページ（書き始める前の抄録・写真のない作品写真）は選べない', () => {
    expect(pick('抄録', new Set([1]))).toEqual({ error: '抄録のページは、まだ PDF に入りません' })
    expect(pick('作品写真 2', new Set([11]))).toEqual({ error: '「作品写真2」のページは、PDF に入りません' })
    expect(pick('作品写真', new Set([11])).indices).toEqual([10])
  })
  it('何も入れていないときは、知らせの字なし（作るボタンは押せない）', () => {
    expect(pick('')).toEqual({ error: '' })
    expect(pick(' 、 ')).toEqual({ error: '' })
  })
})

describe('describePages（いま開いているページの名前）', () => {
  it('作品写真が1ページだけなら「作品写真」', () => {
    expect(describePages([3], ['cover', 'toc', 'body', 'photos'])).toEqual({ indices: [3], label: '作品写真', tag: '作品写真' })
    expect(describePages([2], ['cover', 'toc', 'body', 'photos'])).toEqual({ indices: [2], label: '本文 1ページ', tag: '本文1ページ' })
  })
})
