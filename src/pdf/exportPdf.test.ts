import { afterEach, describe, expect, it, vi } from 'vitest'
import { pdfSettings } from './exportPdf'

const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.1 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.1 Safari/605.1.15',
}

const onDevice = (userAgent: string, maxTouchPoints = 0) => vi.stubGlobal('navigator', { userAgent, maxTouchPoints })

afterEach(() => vi.unstubAllGlobals())

describe('PDF の細かさと画質（2026年12月8日、印刷で文字のまわりに粒が出るという学生の声から）', () => {
  it('パソコン・Android は 200dpi・画質90', () => {
    for (const ua of [UA.windows, UA.android, UA.mac]) {
      onDevice(ua)
      expect(pdfSettings()).toEqual({ dpi: 200, quality: 0.9 })
    }
  })

  it('iPhone・iPad（Mac のふりをしている iPad も）は、前の 150dpi・画質80 のまま（メモリの上限が小さく、実機で試せていない）', () => {
    onDevice(UA.iphone, 5)
    expect(pdfSettings()).toEqual({ dpi: 150, quality: 0.8 })
    onDevice(UA.mac, 5)
    expect(pdfSettings()).toEqual({ dpi: 150, quality: 0.8 })
  })
})
