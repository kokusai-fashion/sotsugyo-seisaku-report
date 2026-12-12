// ログインできなかったときも、管理用のシート「エラーの記録」に残す（スマホで最初のログインができない学生 2026-12-07）。これだけを流すときは node scripts/e2e/run.mjs loginLog1207
// - ログインの失敗は、画面に出して受け止めるので、ふつうのエラーと違って自動では届かなかった（どこでつまずいたか分からなかった）
// - 届くもの：どこでつまずいたか（開いたときのログインか、ログインし直しか）・押したときに Google のログインの部品を読み込み終えていたか・
//   Google の返事・端末（LINE などアプリの中の画面で開いていれば、そう書く）・ブラウザの名前・開いてから押すまでの秒数。アドレスは入れない
// - 部品を読み込む前に押したときは、窓を開かずに「数秒待って、もう一度」と知らせる（読み込みを待ってから窓を開くと、ブラウザが窓を止めて
//   「ポップアップを止めています」と出ていた：エラーの記録 2026-12-07）。部品を読み込めなければ、5秒おいて読み込み直す
// - 部品はページを開いてすぐ読み始め（public/gis-start.js）、準備ができるまで、ボタンは「準備しています…」で押せない。読み込めないまま30秒たてば押せて、
//   押すと「つながりを確かめて」と知らせる（開いて1〜4秒で押すと「数秒待って」になっていた：エラーの記録 2026-12-07〜11）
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
  await page.waitForSelector('.login-over .login-btn:not(:disabled)')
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

  // Google のログインの部品を読み込む前に押した（ここでは、読み込んだ部品を一時的に隠してまねる）：窓は開かず、もう一度押してもらう。「読み込み前」と書かれ、別のつまずきとして届く
  const loginsBefore = await page.evaluate(() => window.__logins ?? 0)
  await page.evaluate(() => {
    window.__gisHidden = window.google
    delete window.google
  })
  await page.click('.login-over .login-btn')
  await page.evaluate(() => (window.google = window.__gisHidden))
  await until(() => drive.apiPosts.filter((p) => p.action === 'errorLog').length >= 3)
  const third = drive.apiPosts.filter((p) => p.action === 'errorLog')[2] ?? {}
  check('部品を読み込む前に押した：「Google の部品は読み込み前」と書かれる', !!third.message?.startsWith('開いたときのログインでつまずいた（notReady・Google の部品は読み込み前）：ログインの準備をしています'), third.message?.slice(0, 50))
  const notReady = await page.$eval('.login-over .login-err', (el) => ({ text: el.textContent ?? '', hint: !!el.querySelector('small') }))
  check('部品を読み込む前に押した：窓は開かず、「数秒待って、もう一度」と知らせる（「ポップアップを許可」の一言は出さない）', notReady.text === 'ログインの準備をしています。数秒待ってから、もう一度押してください' && !notReady.hint && (await page.evaluate(() => window.__logins ?? 0)) === loginsBefore, JSON.stringify(notReady))

  // ふつうにログインできれば、記録は増えず、ツールに入れる
  await page.evaluate(() => (window.__fakeLoginError = ''))
  await page.click('.login-over .login-btn')
  const entered = await until(() => page.evaluate(() => !document.querySelector('.login-over')), 60000)
  check('ログインできたときは、記録は増えず、ツールに入れる', entered && drive.apiPosts.filter((p) => p.action === 'errorLog').length === 3)
  await context.close()

  // 部品の読み込みが遅い：読み込み終わるまで、ボタンは「準備しています…」で押せない。読み込み終われば押せて、そのままログインできる
  {
    const slow = fakeDrive('00zz904@bunka-wu.ac.jp')
    slow.gisDelay = 10000
    const ctx = await browser.createBrowserContext()
    const p2 = await ctx.newPage()
    p2.on('pageerror', (e) => console.log('pageerror(loginLog slow):', e.message))
    await p2.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem('sotsugyo-seisaku-report-tour', 'done')
        localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done')
      } catch {}
    })
    await p2.setViewport(PHONE)
    await routeGoogle(p2, slow, CONFIG)
    await p2.goto(APP, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await p2.waitForSelector('.login-over .login-btn', { timeout: 90000 })
    const button = () => p2.$eval('.login-over .login-btn', (el) => ({ text: el.textContent ?? '', disabled: el.disabled, spin: !!el.querySelector('.busy-spin'), google: !!window.google }))
    const preparing = await button()
    check('読み込みが遅い：準備ができるまで、ボタンは回る印と「準備しています…」で押せない', !preparing.google && preparing.text === '準備しています…' && preparing.disabled && preparing.spin, JSON.stringify(preparing))
    await p2.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/loginPreparing.png` : 'loginPreparing.png' }).catch(() => {})
    // 押しても何も起きない（窓も知らせも出ない）
    await p2.click('.login-over .login-btn').catch(() => {})
    await wait(300)
    check('読み込みが遅い：準備している間に押しても、窓も「数秒待って」の知らせも出ない', !(await p2.$('.login-over .login-err')) && !(await p2.evaluate(() => window.__logins ?? 0)))
    // 部品は、ページを開いてすぐ読み始めたもの（public/gis-start.js）だけ
    const scripts = await p2.evaluate(() => [...document.querySelectorAll('script[src^="https://accounts.google.com/gsi/client"]')].map((el) => el.dataset.early ?? ''))
    check('部品は、ページを開いてすぐ読み始め、プログラムはそれを待つ（読み込みは1回だけ）', slow.gisLoads === 1 && scripts.join() === '1', JSON.stringify({ loads: slow.gisLoads, scripts }))
    const enabled = await until(async () => !(await button()).disabled, 20000)
    const after = await button()
    check('読み込みが遅い：読み込み終わると、ボタンが「大学のアカウントでログイン」に戻って押せる', enabled && after.google && after.text === '大学のアカウントでログイン' && !after.spin, JSON.stringify(after))
    await p2.click('.login-over .login-btn')
    const entered2 = await until(() => p2.evaluate(() => !document.querySelector('.login-over')), 60000)
    check('読み込みが遅い：読み込み終わってから押せば、そのままログインできる（つまずきの記録は届かない）', entered2 && (await p2.evaluate(() => window.__logins)) === 1 && !slow.apiPosts.some((p) => p.action === 'errorLog'))
    await ctx.close()
  }

  // 部品を読み込めなかった（電波の具合など）：5秒おいて読み込み直すので、押したときには準備ができている
  {
    const flaky = fakeDrive('00zz905@bunka-wu.ac.jp')
    flaky.gisFail = 1
    const ctx = await browser.createBrowserContext()
    const p3 = await ctx.newPage()
    p3.on('pageerror', (e) => console.log('pageerror(loginLog flaky):', e.message))
    await p3.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem('sotsugyo-seisaku-report-tour', 'done')
        localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done')
      } catch {}
    })
    await p3.setViewport(PHONE)
    await routeGoogle(p3, flaky, CONFIG)
    await p3.goto(APP, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await p3.waitForSelector('.login-over .login-btn', { timeout: 90000 })
    const ready = await until(() => p3.evaluate(() => !!window.google?.accounts?.oauth2), 20000)
    check('読み込めなかった：少しおいて、自分で読み込み直す', ready && flaky.gisLoads === 2, `${flaky.gisLoads}回`)
    await p3.click('.login-over .login-btn')
    const entered3 = await until(() => p3.evaluate(() => !document.querySelector('.login-over')), 60000)
    check('読み込めなかった：読み込み直したあとに押せば、そのままログインできる（つまずきの記録は届かない）', entered3 && !flaky.apiPosts.some((p) => p.action === 'errorLog'))
    await ctx.close()
  }

  // ずっと読み込めない（つながらない・止められている）：ボタンは読み始めてから30秒で押せるようになり、押すと、つながりを確かめるよう知らせる
  {
    const blocked = fakeDrive('00zz906@bunka-wu.ac.jp')
    blocked.gisFail = 100
    const ctx = await browser.createBrowserContext()
    const p4 = await ctx.newPage()
    p4.on('pageerror', (e) => console.log('pageerror(loginLog blocked):', e.message))
    await p4.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem('sotsugyo-seisaku-report-tour', 'done')
        localStorage.setItem('sotsugyo-seisaku-report-zoom-tip', 'done')
      } catch {}
    })
    await p4.setViewport(PHONE)
    await routeGoogle(p4, blocked, CONFIG)
    const opened = Date.now()
    await p4.goto(APP, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await p4.waitForSelector('.login-over .login-btn:disabled', { timeout: 90000 })
    const enabled = await until(() => p4.evaluate(() => !document.querySelector('.login-over .login-btn')?.disabled), 45000)
    const seconds = (Date.now() - opened) / 1000
    check('ずっと読み込めない：ボタンは、読み始めてから30秒ほどで押せるようになる（ずっと「準備しています…」のままにしない）', enabled && seconds >= 29 && seconds < 40, `${seconds.toFixed(1)}秒`)
    await p4.click('.login-over .login-btn')
    await p4.waitForSelector('.login-over .login-err', { timeout: 15000 })
    const shown4 = await p4.$eval('.login-over .login-err', (el) => ({ text: el.textContent ?? '', hint: !!el.querySelector('small') }))
    check('ずっと読み込めない：押すと、つながりを確かめて読み込み直すよう知らせる（「ポップアップを許可」の一言は出さない）', shown4.text.includes('インターネットにつながっているかを確かめて') && !shown4.hint, JSON.stringify(shown4))
    await ctx.close()
  }
})

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} 件 合格`)
if (passed !== results.length) process.exitCode = 1
