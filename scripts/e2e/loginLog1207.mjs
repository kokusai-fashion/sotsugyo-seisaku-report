// ログインできなかったときも、管理用のシート「エラーの記録」に残す（スマホで最初のログインができない学生 2026-12-07）。これだけを流すときは node scripts/e2e/run.mjs loginLog1207
// - ログインの失敗は、画面に出して受け止めるので、ふつうのエラーと違って自動では届かなかった（どこでつまずいたか分からなかった）
// - 届くもの：どこでつまずいたか（開いたときのログインか、ログインし直しか）・押したときに Google のログインの部品を読み込み終えていたか・
//   Google の返事・端末（LINE などアプリの中の画面で開いていれば、そう書く）・ブラウザの名前・開いてから押すまでの秒数。アドレスは入れない
//   （部品を読み込む前に押すと、読み込みを待ってから窓を開くので、iPhone の Safari が窓を止めることがある：エラーの記録 2026-12-07）
// - 偽物の Google（fakeGoogle.mjs）で、ログインの窓が閉じられたことにして確かめる。本物の Google には一切つながない
import { readFileSync } from 'node:fs'
import { withEdge } from '../poc/edge.mjs'
import { fakeDrive, routeGoogle } from './fakeGoogle.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const CONFIG = JSON.parse(readFileSync(new URL('./config-fixture.json', import.meta.url), 'utf8'))
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const UA_LINE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await f()) return true
    await wait(100)
  }
  return false
}
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}

await withEdge(async (browser) => {
  const drive = fakeDrive('00zz903@bunka-wu.ac.jp')
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror(loginLog):', e.message))
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('sotsugyo-seisaku-report-tour', 'done')
      localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done')
    } catch {}
    // ログインの窓が閉じられたことにする（Google の画面にエラーが出て、学生が閉じたときと同じ）
    window.__fakeLoginError = 'popup_closed'
  })
  await page.setUserAgent(UA_LINE)
  await page.setViewport(PHONE)
  await routeGoogle(page, drive, CONFIG)
  await page.goto(APP, { waitUntil: 'networkidle0', timeout: 90000 })
  await page.waitForSelector('.login-over .login-btn')
  await page.waitForFunction(() => window.__editor?.getSnapshot()?.layout, { timeout: 90000 })

  // ログインの窓が閉じられた
  await page.click('.login-over .login-btn')
  await page.waitForSelector('.login-over .login-err', { timeout: 15000 })
  const shown = await page.$eval('.login-over .login-err', (el) => el.textContent ?? '')
  check('ログインの窓が閉じられた：今までどおり、画面に知らせる', shown.includes('ログインの窓が閉じられました'), shown.slice(0, 40))
  const logged = await until(() => drive.apiPosts.some((p) => p.action === 'errorLog'))
  const log = drive.apiPosts.find((p) => p.action === 'errorLog') ?? {}
  check('ログインの窓が閉じられた：エラーの記録に、どこでつまずいたかと Google の返事が届く', logged && log.message?.startsWith('開いたときのログインでつまずいた（closed・Google の部品は読み込み済み）：ログインの窓が閉じられました') && log.stack?.startsWith('popup_closed fake'), JSON.stringify({ message: log.message?.slice(0, 50), stack: log.stack?.slice(0, 20) }))
  check('「くわしく」の欄に、開いてから押すまでの秒数が入る', /\n開いてから \d+ 秒\n/.test(log.stack ?? ''), JSON.stringify(log.stack?.split('\n')[1]))
  check('端末の欄に、LINE のアプリの中の画面で開いていることが書かれる', log.device === 'スマホの画面・iPhone・LINE のアプリの中（画面 390×844）', log.device)
  check('「くわしく」の欄に、ブラウザの名前が入る（アプリの中の画面か、どのアプリかが分かる）', !!log.stack?.includes('Line/14.19.0'))
  check('アドレスは送らない', !JSON.stringify(drive.apiPosts.filter((p) => p.action === 'errorLog')).includes('@'))

  // 同じ画面でもう一度つまずいても、同じものは1回だけ送る
  await page.click('.login-over .login-btn')
  await wait(1500)
  check('同じつまずきは、同じ画面では1回だけ送る', drive.apiPosts.filter((p) => p.action === 'errorLog').length === 1, `${drive.apiPosts.filter((p) => p.action === 'errorLog').length}件`)

  // 窓を開けなかった（ポップアップが止められた）：別のつまずきとして届く
  await page.evaluate(() => (window.__fakeLoginError = 'popup_failed_to_open'))
  await page.click('.login-over .login-btn')
  await until(() => drive.apiPosts.filter((p) => p.action === 'errorLog').length >= 2)
  const second = drive.apiPosts.filter((p) => p.action === 'errorLog')[1] ?? {}
  check('窓を開けなかった：別のつまずきとして届く', !!second.message?.startsWith('開いたときのログインでつまずいた（popup・Google の部品は読み込み済み）：ログインの窓を開けませんでした'), second.message?.slice(0, 50))

  // Google のログインの部品を読み込む前に押した（ここでは、読み込んだ部品を一時的に隠してまねる）：「読み込み前」と書かれ、別のつまずきとして届く
  await page.evaluate(() => {
    window.__gisHidden = window.google
    delete window.google
  })
  await page.click('.login-over .login-btn')
  await page.evaluate(() => (window.google = window.__gisHidden))
  await until(() => drive.apiPosts.filter((p) => p.action === 'errorLog').length >= 3)
  const third = drive.apiPosts.filter((p) => p.action === 'errorLog')[2] ?? {}
  check('部品を読み込む前に押した：「Google の部品は読み込み前」と書かれる', !!third.message?.startsWith('開いたときのログインでつまずいた（popup・Google の部品は読み込み前）：'), third.message?.slice(0, 50))

  // ふつうにログインできれば、記録は増えず、ツールに入れる
  await page.evaluate(() => (window.__fakeLoginError = ''))
  await page.click('.login-over .login-btn')
  const entered = await until(() => page.evaluate(() => !document.querySelector('.login-over')), 60000)
  check('ログインできたときは、記録は増えず、ツールに入れる', entered && drive.apiPosts.filter((p) => p.action === 'errorLog').length === 3)
  await context.close()
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
