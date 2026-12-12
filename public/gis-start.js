/*
 * ページを開いてすぐ、Google のログインの部品（gsi/client）を読み込み始める（エラーの記録 2026-12-07〜11：
 * 開いて1〜4秒でログインのボタンを押すと「数秒待ってから、もう一度押してください」になっていた。前は、プログラムが
 * 動き始めて画面ができてから読み込み始めていたため、ボタンが出てもまだ読み込み中のことが多かった）。
 * 読み終えたか・読めなかったかを window.sotsugyoGis に残し、プログラム（src/drive/driveApi.ts の loadGis）が引き継ぐ（同じ部品を2回読まない）。
 * index.html の、プログラムより前に読む。古いブラウザでも止まらないよう、この中は古い書き方（ES5）だけで書く。
 * お試し（?trial=1）・原稿の写し（?copy=1）・ひな形を作る画面（?template=1）はドライブにつながないので読まない（src/model/scope.ts・src/main.tsx）。
 * 古いブラウザ（public/old-browser.js）も読まない
 */
;(function () {
  try {
    if (window.sotsugyoOldBrowser) return
    if (/[?&](trial|copy|template)(=|&|$)/.test(location.search)) return
    var script = document.createElement('script')
    var state = { script: script, state: 'loading', since: Date.now() }
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.setAttribute('data-early', '1')
    script.onload = function () {
      state.state = 'loaded'
    }
    script.onerror = function () {
      state.state = 'failed'
    }
    window.sotsugyoGis = state
    document.head.appendChild(script)
  } catch (e) {
    // 読み始められなくても、プログラムが今までどおり読み込む
  }
})()
