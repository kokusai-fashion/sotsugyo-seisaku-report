/*
 * ページを開いてすぐ、Google のログインの部品（gsi/client）を読み込み始める（エラーの記録 2026-12-07〜11：
 * 開いて1〜4秒でログインのボタンを押すと「数秒待ってから、もう一度押してください」になっていた。前は、プログラムが
 * 動き始めて画面ができてから読み込み始めていたため、ボタンが出てもまだ読み込み中のことが多かった）。
 * 読み終えたか・読めなかったかを window.sotsugyoGis に残し、プログラム（src/drive/driveApi.ts の loadGis）が引き継ぐ（同じ部品を2回読まない）。
 * index.html の head のいちばん上で async で読む（ツールのファイル・見た目の設定を受け取り終わるのを待たない）。
 * 古いブラウザでも止まらないよう、この中は古い書き方（ES5）だけで書く（古いブラウザで部品を読んでも、ツールは動き始めないので何もしない）。
 * お試し（?trial=1）・原稿の写し（?copy=1）・ひな形を作る画面（?template=1）はドライブにつながないので読まない（src/model/scope.ts・src/main.tsx）。
 * async なので、まれにプログラムが先に部品を読み始めていることがある。そのときは何もしない（同じ部品を2回読まない）
 */
;(function () {
  try {
    if (/[?&](trial|copy|template)(=|&|$)/.test(location.search)) return
    if ((window.google && window.google.accounts) || document.querySelector('script[src^="https://accounts.google.com/gsi/client"]')) return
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
