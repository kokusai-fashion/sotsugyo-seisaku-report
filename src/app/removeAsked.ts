import type { ReportEditor } from '../editor/reportEditor'
import type { Ask } from './ask'

/**
 * 書いている段落・見出しの「削除」（左の道具・スマホの下の道具）。
 * 中に何か書いてある大見出しは、見出しだけ消す（中身は前の章の続きになる）か、中身もすべて消すかを選んでもらう
 * （前は中身もすべて消すしかなく、章立てを直すときに大見出しだけを消せなかった：届いた声 1230-001。依頼者の選択 2026-12-30 mockups/v146 案B）。
 * いちばん前の大見出しは、続ける前の章がないので、今までどおり確かめるだけ。undo：戻し方の言葉（パソコンとスマホで違う）
 */
export async function removeBlockAsked(editor: ReportEditor, ask: Ask, id: string, undo: string): Promise<void> {
  if (editor.getSnapshot().editingKind !== 'chapter' || !editor.chapterWritten(id)) return editor.removeBlock(id)
  if (!editor.canRemoveChapterTitle(id)) {
    if (await ask.confirm(`大見出しを削除すると、その中の中見出し・段落・図表もすべて消えます。削除しますか？\n（${undo}で戻せます）`, { ok: '削除する', danger: true })) editor.removeBlock(id)
    return
  }
  const how = await ask.choose(`大見出しを消しますか？\nどちらも、${undo}で戻せます。`, [
    { key: 'title', label: '見出しだけ消す', note: '文章や図は残り、前の章の続きになります。' },
    { key: 'all', label: '中身もすべて消す', note: 'この章の中見出し・段落・図・表も消えます。', danger: true },
  ])
  if (how === 'title') editor.removeChapterTitle(id)
  else if (how === 'all') editor.removeBlock(id)
}

/** 戻し方の言葉 */
export const UNDO_WORDS = { pc: '「元に戻す」', phone: '画面の上の「戻す」' }
