// デザイン案 v137：管理ページから、学生の「原稿の写し」を見るだけで開く（依頼者 2026-12-08「見本を作って」）。
// PDF ではなく、ツールの原稿（文・見出し・改ページ・図の位置と大きさ）を写しで見て、崩れの理由を確かめるため。
// 管理ページの点検表（dist-e2e・試験用の保存）と、「学生の画面を試す」の見本の原稿を撮り、案ごとの形を仮に入れる（ツール本体は変えない）。
//   node scripts/mockup-v137-draft-copy.mjs [--raw：仮の形を入れずに撮る] [--page-only] → mockups/v137/screens/*.png と mockups/v137/v137-draft-copy.png
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
process.env.EDGE_PORT ??= '9381'
const { withEdge } = await import('./poc/edge.mjs')
const { serveBuilt } = await import('./e2e/serveBuilt.mjs')

const OUT = 'mockups/v137'
mkdirSync(`${OUT}/screens`, { recursive: true })
const RAW = process.argv.includes('--raw')
const PAGE_ONLY = process.argv.includes('--page-only')
const server = await serveBuilt(resolve('dist-e2e'), 4174)
const APP = 'http://localhost:4174'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const FILM = 'film-stage-costume'
const GROUPS = ['①グループ', '②グループ', '③グループ']
const fixture = JSON.parse(readFileSync('scripts/e2e/config-fixture.json', 'utf8'))
const config = { ...fixture, courses: fixture.courses.map((c) => (c.id === FILM ? { ...c, groups: GROUPS } : c)) }

async function openAdmin(browser) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror:', e.message))
  page.on('dialog', (d) => void d.accept())
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  await page.goto(`${APP}/admin.html`, { waitUntil: 'networkidle0', timeout: 120000 })
  await page.evaluate((config) => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('sotsugyo-admin')) localStorage.removeItem(key)
    sessionStorage.clear()
    localStorage.setItem('sotsugyo-admin-mock', JSON.stringify({ years: [{ year: config.fiscalYear, status: '公開中', config, updatedAt: new Date().toISOString(), updatedBy: 'admin@example.ac.jp' }], history: [] }))
    localStorage.setItem('sotsugyo-admin-mock-checksheets', JSON.stringify({ [`${config.fiscalYear}:film-stage-costume`]: 'about:blank#sheet' }))
  }, config)
  await page.goto(`${APP}/admin.html?view=check`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.admin .side-nav button', { timeout: 60000 })
  await wait(600)
  return { context, page }
}


// ---- 管理ページ：入口の案 ----
const DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5z"/><path d="M14 3.5V8h4.5M9.5 12h5M9.5 15.5h5"/></svg>'
const ADMIN_CSS = `
  .v137-draft { display: inline-flex; align-items: center; gap: 3px; margin-left: 10px; padding: 1px 8px 1px 6px; border: 1px solid #c8d2df; border-radius: 6px; background: #fff; color: #2f5d73; font-size: 12px; font-weight: 600; white-space: nowrap; vertical-align: -1px; }
  .v137-draft svg { width: 14px; height: 14px; }
  .v137-col { display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px 2px 8px; border: 1px solid #c8d2df; border-radius: 7px; background: #fff; color: #2f5d73; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .v137-col svg { width: 15px; height: 15px; }
  .v137-none { color: #9aa1ac; }
  .v137-panelbtn { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 8px; padding: 9px 12px; border: 1px solid #c8d2df; border-radius: 10px; background: #f4f8fa; color: #2f5d73; font-size: 14px; font-weight: 700; text-align: left; }
  .v137-panelbtn svg { width: 20px; height: 20px; flex: none; }
  .v137-panelbtn small { display: block; font-size: 11.5px; font-weight: 400; color: #6b7280; margin-top: 1px; }
  .v137-hl { outline: 2.5px solid #e8710a; outline-offset: 3px; border-radius: 6px; }
`

async function adminShots(browser) {
  const { context, page } = await openAdmin(browser)
  await page.addStyleTag({ content: ADMIN_CSS })
  // 表の上の5行が見えるところ（見出しの行から）
  const tableClip = async (width) =>
    page.evaluate((width) => {
      const t = document.querySelector('.ck-ta table').getBoundingClientRect()
      const rows = [...document.querySelectorAll('.ck-ta tbody tr')]
      const last = rows[5].getBoundingClientRect()
      return { x: t.left - 6, y: t.top - 6, width, height: last.bottom - t.top + 12 }
    }, width)
  // 今
  await page.screenshot({ path: `${OUT}/screens/admin-now.png`, clip: await tableClip(640) })
  // 案A：「PDF 12/10」の横に「原稿」
  await page.evaluate((DOC) => {
    for (const a of document.querySelectorAll('.ck-ta tbody td a.ck-pdf')) a.insertAdjacentHTML('afterend', `<a class="v137-draft">${DOC}原稿</a>`)
  }, DOC)
  await page.screenshot({ path: `${OUT}/screens/admin-a.png`, clip: await tableClip(640) })
  // 案B：「最新 PDF」の右に列を足す
  await page.evaluate((DOC) => {
    for (const el of document.querySelectorAll('.v137-draft')) el.remove()
    const th = document.querySelectorAll('.ck-ta thead th')[2]
    th.insertAdjacentHTML('afterend', '<th>原稿の写し</th>')
    for (const tr of document.querySelectorAll('.ck-ta tbody tr')) {
      if (tr.classList.contains('gh')) {
        const td = tr.querySelector('td')
        td.colSpan = td.colSpan + 1
        continue
      }
      const pdfTd = tr.querySelectorAll('td')[2]
      pdfTd.insertAdjacentHTML('afterend', pdfTd.querySelector('a.ck-pdf') ? `<td><a class="v137-col">${DOC}見る</a></td>` : '<td><span class="v137-none">—</span></td>')
    }
  }, DOC)
  await page.screenshot({ path: `${OUT}/screens/admin-b.png`, clip: await tableClip(760) })
  // 案C：カードの見せ方で、学生を押したときの窓にだけ
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.ck-ta', { timeout: 60000 })
  await page.addStyleTag({ content: ADMIN_CSS })
  await page.evaluate(() => [...document.querySelectorAll('.ck button')].find((b) => b.textContent.trim() === 'カード').click())
  await page.waitForSelector('.ck-card', { timeout: 10000 })
  await page.evaluate(() => document.querySelector('.ck-card[data-key="00ZZ0107"]').click())
  await page.waitForSelector('.ck-panel', { timeout: 10000 })
  await page.evaluate((DOC) => {
    for (const c of document.querySelectorAll('.ck-card')) if (c.dataset.key !== '00ZZ0107') c.style.visibility = 'hidden'
    for (const h of document.querySelectorAll('.ck-gb h3')) h.style.visibility = 'hidden'
    const pdfRow = document.querySelector('.ck-panel .ck-pdf').parentElement
    pdfRow.insertAdjacentHTML('beforeend', `<button class="v137-panelbtn">${DOC}<span>原稿の写しを見る<small>12/10 に PDF を作ったときの原稿</small></span></button>`)
  }, DOC)
  await wait(300)
  const clip = await page.evaluate(() => {
    const p = document.querySelector('.ck-panel').getBoundingClientRect()
    return { x: p.left - 10, y: p.top - 10, width: p.width + 20, height: Math.min(p.height, 250) + 20 }
  })
  await page.screenshot({ path: `${OUT}/screens/admin-c.png`, clip })
  await context.close()
}

// ---- 学生の画面（別のタブ）：原稿の写しを開いたところ ----
const VIEW_CSS = `
  .trial-band { display: none !important; }
  .v137-band { position: fixed; z-index: 45; left: 0; right: 0; top: 0; height: var(--trial-band); box-sizing: border-box; display: flex; align-items: center; gap: 12px; padding: 0 10px 0 12px; background: #e4eef2; border-bottom: 1px solid #b9cfd8; color: #1f4f63; font-size: 13px; white-space: nowrap; overflow: hidden; }
  .v137-band .tag { padding: 1px 9px; border-radius: 5px; background: #2f5d73; color: #fff; font-size: 12px; font-weight: 700; }
  .v137-band b { font-weight: 700; }
  .v137-band .sub { color: #4b6b78; }
  .v137-band .close { margin-left: auto; flex: none; padding: 3px 16px; border: 1px solid #9fbccb; border-radius: 999px; background: #fff; color: #1f4f63; font-size: 12.5px; }
  .v137-note { margin: 4px 0 0; padding: 12px 14px; border-radius: 10px; background: #e4eef2; color: #1f4f63; font-size: 13px; line-height: 1.65; }
`
const grayPhoto = (w, h) => {
  const f = Math.round(Math.min(w, h) / 9)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#d5d9df"/><rect x="${f / 4}" y="${f / 4}" width="${w - f / 2}" height="${h - f / 2}" fill="none" stroke="#b9bec7" stroke-width="${Math.max(2, f / 12)}" stroke-dasharray="${f / 2} ${f / 3}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="${f}" fill="#7c828d">写真</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

async function viewerShots(browser) {
  const { context, page } = await openAdmin(browser)
  await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find((b) => b.textContent.includes('学生の画面を試す')).click())
  await page.waitForSelector('.trial-open .btn')
  await page.waitForFunction(() => !document.querySelector('.trial-open .btn').disabled)
  const opened = browser.waitForTarget((t) => t.url().includes('trial=1'), { timeout: 30000 })
  await page.click('.trial-open .btn')
  const trial = await (await opened).page()
  trial.on('pageerror', (e) => console.log('pageerror(trial):', e.message))
  await trial.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  await trial.waitForSelector('.trial-band', { timeout: 120000 })
  await wait(2500)
  // 画面の案内は閉じる
  await trial.evaluate(() => [...document.querySelectorAll('.tour button, .tour a')].find((b) => b.textContent.trim() === 'とばす')?.click())
  await wait(500)
  const settle = async () => {
    await wait(600)
    await trial.waitForFunction(() => { const s = window.__editor.getSnapshot(); return !s.rendering && !s.pagesLeft }, { timeout: 60000 })
    await wait(600)
  }
  // 名前を点検表の学生に（架空）
  await trial.evaluate(() => window.__editor.update((r) => ({ ...r, basicInfo: { ...r.basicInfo, name: '青木　美咲', familyName: '青木', givenName: '美咲', studentId: '00ZZ0107' } })))
  await settle()
  // 見出しのすぐ下に改ページを入れる（12/8 に学生の PDF で見つかった形の例）。見本の原稿では「靴」が、試した6つの見出しの中でいちばんページの下に残る
  const candidates = ['靴']
  let best = null
  for (const title of candidates) {
    await trial.evaluate((title) => window.__editor.update((r) => ({ ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.filter((b) => b.id !== 'pb-v137').flatMap((b) => (b.type === 'subheading' && b.title === title ? [b, { type: 'pageBreak', id: 'pb-v137' }] : [b])) })) })), title)
    await settle()
    const m = await trial.evaluate((title) => {
      const pages = [...document.querySelectorAll('[data-vivliostyle-page-container]')]
      for (const [i, pg] of pages.entries()) {
        const h = [...pg.querySelectorAll('h2, h3')].find((e) => e.textContent.includes(title))
        if (!h) continue
        const p = pg.getBoundingClientRect()
        const r = h.getBoundingClientRect()
        return { page: i, ratio: (r.bottom - p.top) / p.height }
      }
      return null
    }, title)
    console.log(title, JSON.stringify(m))
    if (m && (!best || m.ratio > best.ratio)) best = { title, ...m }
  }
  console.log('best', JSON.stringify(best))
  await trial.evaluate((title) => window.__editor.update((r) => ({ ...r, body: r.body.map((c) => ({ ...c, blocks: c.blocks.filter((b) => b.id !== 'pb-v137').flatMap((b) => (b.type === 'subheading' && b.title === title ? [b, { type: 'pageBreak', id: 'pb-v137' }] : [b])) })) })), best.title)
  await settle()
  await trial.evaluate((i) => window.__editor.goToPage(i), best.page)
  await settle()
  // 画面の案内（写しでは出さない）を閉じる
  for (let i = 0; i < 6 && (await trial.$('.tour')); i++) {
    await trial.evaluate(() => [...document.querySelectorAll('.tour button, .tour a')].find((b) => b.textContent.trim() === 'とばす')?.click())
    await wait(400)
    if (await trial.$('.tour')) await trial.keyboard.press('Escape')
    await wait(400)
  }
  // 写しの形：上の帯、写真は灰色の枠、右下は「写し」の知らせ
  await trial.addStyleTag({ content: VIEW_CSS })
  await trial.evaluate(() => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<div class="v137-band" role="note"><span class="tag">見るだけ</span><b>原稿の写し　青木 美咲（00ZZ0107）</b><span>12月10日 14:05 に PDF を作ったときの原稿</span><span class="sub">写真は灰色の枠で出しています</span><button class="close">閉じる</button></div>',
    )
  })
  const grays = await trial.evaluate((fn) => {
    const gray = new Function('return ' + fn)()
    let n = 0
    for (const img of document.querySelectorAll('img')) {
      if (img.naturalWidth < 200) continue
      img.src = gray(img.naturalWidth, img.naturalHeight)
      n++
    }
    return n
  }, grayPhoto.toString())
  console.log('gray', grays)
  await trial.evaluate(() => {
    for (const el of document.querySelectorAll('aside *, .side *')) if (el.children.length === 0 && el.textContent.includes('自動テスト用')) el.closest('section, .notice, .notices, div')?.remove()
    document.querySelector('.chip.saved')?.remove()
    const pdfBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('PDFを書き出す'))
    if (pdfBtn) {
      const box = pdfBtn.parentElement
      box.innerHTML = '<p class="v137-note">これは写しです。ここで書き換えても、学生の原稿には届きません。</p>'
    }
    document.activeElement?.blur()
  })
  await wait(1500)
  await trial.screenshot({ path: `${OUT}/screens/view-pc.png` })
  // 見出しと改ページのところを大きく
  const zoom = await trial.evaluate((title) => {
    const h = [...document.querySelectorAll('[data-vivliostyle-page-container] h2, [data-vivliostyle-page-container] h3')].filter((e) => e.textContent.includes(title)).sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0]
    const pg = h.closest('[data-vivliostyle-page-container]').getBoundingClientRect()
    const r = h.getBoundingClientRect()
    // 下の「1ページ・見開き・拡大」の欄は、この1枚では隠す
    const bar = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '見開き')?.parentElement
    if (bar) bar.style.visibility = bar.parentElement.style.visibility = 'hidden'
    const top = r.top - 80
    return { x: pg.left + 40, y: top, width: pg.width - 80, height: Math.min(pg.bottom - 6, innerHeight) - top }
  }, best.title)
  await trial.screenshot({ path: `${OUT}/screens/view-zoom.png`, clip: zoom })
  console.log('zoom', JSON.stringify(zoom))
  await context.close()
}

try {
  await withEdge(async (browser) => {
    if (!PAGE_ONLY) {
      await adminShots(browser)
      await viewerShots(browser)
    }
    if (!RAW) {
      const p = await browser.newPage()
      await p.setViewport({ width: 1640, height: 900, deviceScaleFactor: 1.5 })
      await p.goto(pathToFileURL(resolve(`${OUT}/index.html`)).href, { waitUntil: 'load' })
      await p.evaluate(() => document.fonts.ready)
      await wait(500)
      await p.screenshot({ path: `${OUT}/v137-draft-copy.png`, fullPage: true })
    }
  })
} finally {
  server.close()
}
console.log(`${OUT}/v137-draft-copy.png`)
