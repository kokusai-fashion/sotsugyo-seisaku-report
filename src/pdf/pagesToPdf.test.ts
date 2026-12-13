import { describe, expect, it } from 'vitest'
import { redrawUntilSettled } from './pagesToPdf'

/** 描くたびに、frames の次の絵（特徴と、無地のままの写真の数）になる。Safari が写真を少しずつ読み込む様子をまねる */
function fakeCanvas(frames: { print: string; blank: number }[]) {
  let i = 0
  return {
    draw: () => {
      i = Math.min(i + 1, frames.length - 1)
    },
    look: () => frames[i],
    drawn: () => i,
  }
}

describe('PDF：Safari・Firefox で、写真が描けるまで描き直す（届いた声 1213-001）', () => {
  it('写真の読み込みが遅く、続けて2回同じ絵になっても、写真の所が無地のうちはやめない', async () => {
    // 写真3枚：はじめは無地、2回目と3回目は同じ絵（前の作りは、ここでやめて写真の抜けた PDF になった）、そのあと1枚ずつ入る
    const c = fakeCanvas([
      { print: 'a', blank: 3 },
      { print: 'b', blank: 2 },
      { print: 'b', blank: 2 },
      { print: 'c', blank: 1 },
      { print: 'd', blank: 0 },
      { print: 'd', blank: 0 },
    ])
    const r = await redrawUntilSettled(c.draw, c.look, 1, 2000)
    expect(r).toEqual({ redraws: 5, blank: 0 })
  })

  it('写真のないページは、1回描き直して同じなら終わり（今までと同じ）', async () => {
    const c = fakeCanvas([{ print: 'a', blank: 0 }])
    expect(await redrawUntilSettled(c.draw, c.look, 1, 2000)).toEqual({ redraws: 1, blank: 0 })
  })

  it('写真が入っても、絵がまだ変わっているうちは待つ（書体などがあとから入る）', async () => {
    const c = fakeCanvas([
      { print: 'a', blank: 0 },
      { print: 'b', blank: 0 },
      { print: 'b', blank: 0 },
    ])
    expect(await redrawUntilSettled(c.draw, c.look, 1, 2000)).toEqual({ redraws: 2, blank: 0 })
  })

  it('いつまでも写真の所が無地なら、待つ時間の上限でやめて、無地の数を返す（エラーの記録に残す）', async () => {
    const c = fakeCanvas([{ print: 'a', blank: 2 }])
    const started = performance.now()
    const r = await redrawUntilSettled(c.draw, c.look, 5, 60)
    expect(r.blank).toBe(2)
    expect(r.redraws).toBeGreaterThan(1)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
