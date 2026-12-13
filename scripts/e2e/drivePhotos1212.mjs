// 別の端末ではじめてログインしたとき、ドライブの原稿の写真を4枚ずつ同時に受け取る（前は1枚ずつで、写真の多い原稿を
// 別の端末ではじめて開くと時間がかかっていた：依頼者 2026-12-12）。これだけを流すときは node scripts/e2e/run.mjs drivePhotos1212
// - 偽物のドライブ（fakeGoogle.mjs）に、写真12枚の原稿を置いておく。ドライブの返事には、1回ごとに 300ms かかることにする
// - スマホでログインすると、写真を受け取っている間は「写真 n / 12 枚」が出て、同時に受け取るのは4枚まで。12枚とも、この端末に入る
// - 1枚ずつ受け取るより速い（12枚 × 300ms＝3.6秒かかっていたところが、その3分の1ほど）
// - Safari のように、写真の Blob をしまうのを断るブラウザ（「Error preparing Blob/File data to be stored in object store」）でも、
//   ログインのあとに先へ進め（前は「ログインのあとでつまずいた」で止まっていた：エラーの記録 2026-12-08〜13）、読み込み直しても写真が出る
import { readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { fakeDrive, routeGoogle } from './fakeGoogle.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const CONFIG = JSON.parse(readFileSync(new URL('./config-fixture.json', import.meta.url), 'utf8'))
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const RTT = 300
const COUNT = 12
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await f()) return true
    await wait(50)
  }
  return false
}
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const quiet = async (page) => {
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('sotsugyo-seisaku-report-tour', 'done')
      localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done')
    } catch {}
  })
}

await withEdge(async (browser) => {
  // ---- 置いておく原稿と写真を作る（ドライブにつながない画面で、原稿の形と JPEG を作ってもらう） ----
  const maker = await browser.createBrowserContext()
  const mp = await maker.newPage()
  await quiet(mp)
  await mp.goto(`${APP}/?nodrive`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await mp.waitForFunction(() => window.__editor?.getSnapshot()?.report, { timeout: 90000 })
  const made = await mp.evaluate(async (count) => {
    const photos = []
    for (let i = 0; i < count; i++) {
      const canvas = new OffscreenCanvas(1200, 900)
      const g = canvas.getContext('2d')
      g.fillStyle = `hsl(${(i * 30) % 360} 50% 60%)`
      g.fillRect(0, 0, 1200, 900)
      g.fillStyle = '#222'
      g.font = '200px sans-serif'
      g.fillText(String(i + 1), 450, 520)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let bin = ''
      for (const b of bytes) bin += String.fromCharCode(b)
      photos.push({ id: `seedimg${i}`, base64: btoa(bin) })
    }
    return { report: window.__editor.getSnapshot().report, photos }
  }, COUNT)
  await maker.close()

  const drive = fakeDrive('00zz909@bunka-wu.ac.jp')
  const at = new Date(Date.now() - 3600_000).toISOString()
  const folder = (id, name, parent) => drive.files.set(id, { id, name, mimeType: 'application/vnd.google-apps.folder', parents: [parent], trashed: false, modifiedTime: at, content: Buffer.alloc(0) })
  folder('seed-root', '卒業制作報告書', 'root')
  folder('seed-photos', '写真', 'seed-root')
  for (const p of made.photos) {
    drive.files.set(`seed-${p.id}`, { id: `seed-${p.id}`, name: `${p.id}.jpg`, mimeType: 'image/jpeg', parents: ['seed-photos'], appProperties: { imageId: p.id, widthPx: '1200', heightPx: '900' }, trashed: false, modifiedTime: at, content: Buffer.from(p.base64, 'base64') })
  }
  const ids = made.photos.map((p) => p.id)
  const report = {
    ...made.report,
    basicInfo: { ...made.report.basicInfo, name: '文化　写真子', studentId: '00ZZ909' },
    workPhotos: [0, 4, 8].map((n) => ({ layout: 4, imageIds: ids.slice(n, n + 4) })),
    updatedAt: at,
  }
  drive.files.set('seed-report', {
    id: 'seed-report',
    name: '原稿.json',
    mimeType: 'application/json',
    parents: ['seed-root'],
    appProperties: { writer: 'pc-elsewhere', updatedAt: at },
    trashed: false,
    modifiedTime: at,
    content: Buffer.from(JSON.stringify({ kind: 'sotsugyo-seisaku-report-drive', savedAt: at, device: 'パソコン・Chrome', report })),
  })
  drive.delay = RTT

  // ---- スマホ（別の端末）ではじめてログインする ----
  await loginOnPhone(browser, drive, made, ids, false)
  // ---- Safari のように、写真の Blob をしまうのを断るスマホ（別の端末）で、はじめてログインする ----
  await loginOnPhone(browser, drive, made, ids, true)
})

/** スマホ（新しい端末）でログインして、ドライブの原稿（写真12枚）を開く。refuseBlobs：Safari のまね（写真の Blob をしまうのを断る） */
async function loginOnPhone(browser, drive, made, ids, refuseBlobs) {
  const label = refuseBlobs ? '写真の Blob をしまうのを断るブラウザ（Safari のまね）でも、' : ''
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror(drivePhotos):', e.message))
  await quiet(page)
  if (refuseBlobs) {
    await page.evaluateOnNewDocument(() => {
      const put = IDBObjectStore.prototype.put
      window.__blobRefusals = 0
      IDBObjectStore.prototype.put = function (value, key) {
        if (value && typeof value === 'object' && value.blob instanceof Blob) {
          window.__blobRefusals++
          throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
        }
        return put.call(this, value, key)
      }
    })
  }
  await page.setViewport(PHONE)
  await routeGoogle(page, drive, CONFIG)
  // 写真のファイルを受け取っている数（同時にいくつか）
  let inFlight = 0
  let maxInFlight = 0
  let firstStart = 0
  let lastEnd = 0
  const isPhoto = (r) => /\/drive\/v3\/files\/seed-seedimg\d+\?alt=media/.test(r.url())
  page.on('request', (r) => {
    if (!isPhoto(r)) return
    firstStart ||= Date.now()
    maxInFlight = Math.max(maxInFlight, ++inFlight)
  })
  const finished = (r) => {
    if (!isPhoto(r)) return
    inFlight--
    lastEnd = Date.now()
  }
  page.on('requestfinished', finished)
  page.on('requestfailed', finished)
  await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForSelector('.login-over .login-btn:not(:disabled)', { timeout: 90000 })
  // 写真を受け取っている間の知らせ（「写真 n / 12 枚」）を拾う
  await page.evaluate(() => {
    window.__photoNotes = []
    new MutationObserver(() => {
      const text = document.querySelector('.login-over .login-card')?.textContent ?? ''
      const m = /写真 (\d+) \/ (\d+) 枚/.exec(text)
      if (m && window.__photoNotes.at(-1) !== m[0]) window.__photoNotes.push(m[0])
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  const clicked = Date.now()
  await page.click('.login-over .login-btn')
  const entered = await until(() => page.evaluate(() => !document.querySelector('.login-over')), 60000)
  const inSeconds = (Date.now() - clicked) / 1000
  const name = await page.evaluate(() => window.__editor?.getSnapshot()?.report.basicInfo.name)
  const stuck = await page.evaluate(() => document.querySelector('.login-over')?.textContent ?? '')
  check(`${label}別の端末ではじめてログインすると、ドライブの原稿（写真12枚）が開く`, entered && name === '文化　写真子', JSON.stringify({ entered, name, stuck: stuck.slice(0, 120) }))
  const notes = await page.evaluate(() => window.__photoNotes)
  if (!refuseBlobs) check('写真を受け取っている間は「写真 n / 12 枚」が出て、12枚まで進む', notes.length >= 2 && notes.at(-1) === `写真 ${COUNT} / ${COUNT} 枚`, notes.join('→'))
  if (!refuseBlobs) check('写真は4枚ずつ同時に受け取る（前は1枚ずつ）', maxInFlight === 4, `同時に ${maxInFlight} 枚`)
  const stored = await page.evaluate(async (list) => {
    const { getImage } = await window.__import('model/storage.ts')
    const got = await Promise.all(list.map((id) => getImage(id)))
    return got.map((g) => (g ? { size: g.blob.size, type: g.blob.type, w: g.widthPx } : null))
  }, ids)
  const sizes = made.photos.map((p) => Buffer.from(p.base64, 'base64').length)
  check(`${label}12枚とも、この端末に入る（中身・大きさもそのまま）`, stored.every((s, i) => s && s.size === sizes[i] && s.type === 'image/jpeg' && s.w === 1200), JSON.stringify(stored.filter((s, i) => !s || s.size !== sizes[i]).slice(0, 2)))
  const photoSeconds = (lastEnd - firstStart) / 1000
  if (!refuseBlobs) check(`写真を受け取る時間は、1枚ずつ（12枚 × ${RTT}ms＝${((COUNT * RTT) / 1000).toFixed(1)}秒）の半分より短い`, photoSeconds < (COUNT * RTT) / 1000 / 2, `${photoSeconds.toFixed(1)}秒（押してから書ける画面まで ${inSeconds.toFixed(1)}秒）`)
  if (refuseBlobs) {
    const refusals = await page.evaluate(() => window.__blobRefusals)
    // 同時に受け取っている4枚までは、ほぼ同時に Blob でしまおうとするので、断られるのは4回まで
    check('ブラウザに断られるのは、はじめに同時に受け取った分（4回）まで。そのあとは初めから、断られない形でしまう', refusals >= 1 && refusals <= 4, `断られた回数 ${refusals}`)
    // 読み込み直すと、この端末にしまった写真で開く（ドライブから受け取り直さない）。紙面の写真も出る
    let fetched = 0
    page.on('request', (r) => {
      if (isPhoto(r)) fetched++
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__editor?.getSnapshot()?.layout && !document.querySelector('.login-over'), { timeout: 60000 }).catch(() => {})
    const reopened = await page.evaluate(async () => {
      const over = document.querySelector('.login-over')
      if (over) over.querySelector('.login-btn:not(:disabled)')?.click()
      await new Promise((r) => setTimeout(r, 3000))
      const imgs = [...document.querySelectorAll('.page-viewport img')]
      return { login: !!document.querySelector('.login-over'), shown: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 100).length }
    })
    check('読み込み直しても、この端末にしまった写真で開き、紙面に写真が出る（受け取り直さない）', !reopened.login && reopened.shown > 0 && reopened.loaded === reopened.shown && fetched === 0, JSON.stringify({ ...reopened, fetched }))
  }
  await ctx.close()
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
