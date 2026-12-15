/**
 * 年度ごとの設定。毎年の更新は教員用の管理ページで行い、ツールは公開中の設定を読み込む。
 * src/config/2026.json は、管理ページの設定を読み込めないときに使う初期値。
 * 値の根拠は「卒業制作報告書 作成の手順について」（手順書）。
 */
/** 書き間違えやすい語（学生のセルフチェックで指摘し、正しい語を示す。直すのは学生自身） */
export interface WordCheck {
  wrong: string
  right: string
  /** 説明（任意。指摘の詳しい説明に出す） */
  note?: string
  /** error：ほぼ確実に誤り。warning：文脈によっては正しいこともある */
  severity: 'error' | 'warning'
}

/** ページの余白（mm）。side は左と右（同じ） */
export interface PageMargins {
  top: number
  bottom: number
  side: number
}

export interface YearConfig {
  fiscalYear: number
  /** 書き間違えやすい語の一覧。省略したら、ツールに入っている一覧（DEFAULT_WORD_CHECKS）を使う */
  wordChecks?: WordCheck[]
  reportName: string
  /** 最終締切（YYYY-MM-DD） */
  deadline: string
  university: string
  faculty: string
  department: string
  /** 全員共通の題目（学生は編集できない） */
  commonTitle: string
  cover: {
    /** 表紙の大見出し（例: 卒業制作） */
    heading: string
    /** 題目の見出し（例: 制作題目） */
    titleLabel: string
  }
  abstract: {
    heading: string
    /** 抄録の入力欄に薄く表示する書き出し例 */
    openingExample: string
    minChars: number
    maxChars: number
    /** 抄録の行数の最少。上限はなく、1ページに収める（入る行数は余白から：layout/documentCss.ts の abstractLineCapacity） */
    minLines: number
    /** 前の年度の設定に残っている行数の上限（使わない。依頼者の判断 2026-10-31：上限は要らず、1ページに収めればよい） */
    maxLines?: number
  }
  body: {
    /** 本文の最低ページ数（引用・参考文献のページは含めない） */
    minPages: number
  }
  workPhotos: {
    /**
     * 作品写真のページ数の上限（1ページは4枚まで。多いときは学生がページを足す）。null は上限なし（依頼者の判断：何枚でも。mockups/v38）。
     * 前の版の設定の maxImages（枚数の上限）は使わない（読み込むときに外す：validate.ts の repairConfig）
     */
    maxPages: number | null
  }
  /**
   * 本文・抄録・目次のページの余白（mm。左右は同じ）。省略は 上下 25mm・左右 30mm（layout/pageGeometry.ts。依頼者の判断 2026-10-27：mockups/v69）。
   * 変えても 1ページ38字×38行のまま（字の間と行の間で合わせる）
   */
  margins?: PageMargins
  /** 学籍番号の形式（正規表現）。未確定の間は null とし、形式チェックを行わない */
  studentIdPattern: string | null
  courses: Course[]
  /**
   * 標準のひな形（ひな形を作っていないコースに出す）。管理者だけが「詳細設定」のいちばん下の欄で直す（依頼者 2026-11-06：mockups/v116 案B のあと、いちばん下に）。
   * 省略・空・形が崩れているときは、ツールに入っている標準のひな形（model/template.ts の DEFAULT_TEMPLATE）
   */
  standardTemplate?: TemplateBlock[]
  /**
   * 学生のドライブ保存。省略・required はログイン必須（ふだん）。off は止める（Google の障害や大学の設定変更で、
   * 学生がログインできないとき。学生はログインせずに書け、原稿はその端末にだけ保存される）
   */
  driveSave?: 'required' | 'off'
  /** その年度の手順書へのリンク（任意） */
  handbookUrl?: string
  /** 使い方を AI に聞く（NotebookLM のノートブック）へのリンク（任意。入れると、使い方とメニューに「使い方を AI に聞く」が出る。mockups/v86 案A・B） */
  aiHelpUrl?: string
}

export interface Course {
  id: string
  /** コース名（「コース」は含めない。例: 映画・舞台衣装デザイナー） */
  name: string
  /** 抄録に載せる指導教員 */
  advisors: string[]
  /** サブタイトルの「指定の内容」。{input} が学生の入力に置き換わる */
  subtitleTemplate: string
  /**
   * サブタイトルを使わない（表紙・抄録にサブタイトルの行を出さず、学生にも入れさせない。セルフチェックでも数えない）。
   * 形式（subtitleTemplate）は残しておき、使うに戻したときに使う。管理者もコースの先生も切り替えられる（依頼者の選択 2026-11-09）
   */
  noSubtitle?: boolean
  /**
   * 学生のコースの選択肢に出さない。公開した後のコースは、選んでいた学生のデータが宙に浮かないよう、
   * 削除せずに非表示にする（ID は変えない）
   */
  hidden?: boolean
  /** 下書きのひな形（学生が最初に見る本文の組み立て）。ないときは標準のひな形を使う */
  template?: TemplateBlock[]
  /** 抄録の書き出し例（学生の抄録の欄に薄く出す）。ないときは年度の設定の openingExample を使う */
  abstractExample?: string
  /** このコースの学生へのお知らせ（学生のツールの右の欄に出す。任意。管理者と先生が書く） */
  notice?: string
  /**
   * 表の使わない行は、空のままでよい（どこかの行を書いた表の、まるごと空の行を、セルフチェックで数えない：model/table.ts の unusedRows）。
   * ひな形で枠を用意し、少なければ空欄の行のままでよいコース（映画・舞台衣装デザイナーコース）。コースによって決まりが違うので、コースごとに決める
   * （依頼者の選択 2026-10-22 案1）。ない・false は、空の行も「空いている所」に数える
   */
  blankRowsOk?: boolean
  /**
   * 本文の図の写真に、細い線の枠をつける（学生は図ごとに外せる：Figure.noFrame）。作品写真のページと、表の中の写真には付けない。
   * 管理者もコースの先生も切り替えられる（ほかのコースの先生の依頼から。依頼者の選択 2026-12-09 mockups/v139。線は限りなく黒に近い灰色 0.5pt）。
   * ない・false は、枠なし（今までどおり）
   */
  figureFrame?: boolean
  /**
   * 大見出し（2番目から）を改ページせず、前の大見出しのページに続けて組む。学生は大見出しごとに「次のページへ」で、新しいページから始められる（Chapter.joined: false）。
   * 管理者もコースの先生も切り替えられる（届いた声 1210-001 から。はじめは学生が「前に詰める」を押した大見出しだけ詰めていたが、
   * プロデューサー・ジャーナリストコースの先生の希望で、はじめから詰める形にした：依頼者 2026-12-10）。
   * ない・false は、大見出しはいつも新しいページから（今までどおり）
   */
  joinChapters?: boolean
  /**
   * 学生が、前に「すべてのページ」で作った PDF から直したところに色を付けた、確かめ用の PDF を作れるようにする（pdf/changeMarks.ts）。
   * 色は赤い字と下線。管理者もコースの先生も切り替えられる（プロデューサー・ジャーナリストコースの先生の依頼から。依頼者の選択 2026-12-15 mockups/v144 ② イ）。
   * ない・false は、PDF の窓に色を付ける所を出さない
   */
  changeMarks?: boolean
  /**
   * 先生の許可を使う（依頼者の選択 2026-11-04。docs/設計_許可の仕組み.md）。管理者もそのコースの先生も切り替えられる。
   * abstract：抄録は、先生が点検表で許可してから書ける（学生の「先生の許可が出た」ボタンはなくなる）。
   * final：提出用の PDF は、先生が点検表で「最終提出可」にしてから作れる（それまでの PDF は「点検用」の印入り）。
   * ない・false は今のまま
   */
  permission?: { abstract?: boolean; final?: boolean }
  /**
   * 所属（制作グループなど）の名前。先生が登録しておき、学生は、はじめて使うときに、この中から自分の所属を選ぶ（氏名のあと。
   * 依頼者の選択 2026-11-09 mockups/v119）。先生の点検表は、この並びの所属ごとに並ぶ。ない・空はグループなし（今のまま）。
   * 管理者もそのコースの先生も登録できる
   */
  groups?: string[]
  /** 先生の点検表を、学籍番号順に並べる（ない・false は五十音順＝ふりがなの順。所属があれば、所属の中の順） */
  checkById?: boolean
  /** 先生の点検表を、人数が多くてもいつも縦1列にする（ない・false は今のまま：26人からは2列） */
  checkOneColumn?: boolean
  /**
   * 所属を学生に選ばせず、点検表の並びを上から N 等分して班（1班・2班…）にする（2〜6。所属を登録したコースでは使わない。
   * 人数が変わったら分け直す。担当の割り振りに使う：依頼者の選択 2026-11-09）
   */
  checkSplit?: number
}

/**
 * 下書きのひな形の部品。並べた順に本文になる（最初は大見出し）。
 * 段落の hint は「ここに何を書くか」の説明で、空の段落に薄く出す（画面だけ。PDF には出ない）。
 * 段落の text は「書き出しの文」で、学生の本文にそのまま字として入る（学生が直せる。空でなければ hint は使わない。
 * 依頼者の判断 2026-10-27：mockups/v70 案C）。
 * 改ページ（pageBreak）と、ふつうの表（table）は mockups/v44 で足した（先生は見出しの行を書き、中身は学生が書く）
 */
export type TemplateBlock =
  | { type: 'chapter'; title: string }
  | { type: 'subheading'; title: string; level?: 3 }
  | { type: 'paragraph'; hint: string; text?: string }
  | { type: 'figure'; caption: string }
  | { type: 'materialTable'; caption: string }
  | { type: 'pageBreak' }
  | TemplateTable

/**
 * ひな形のふつうの表。header は見出しの行の字（列ごと。空でもよい）。中身の行は学生が書くので、ひな形には行の数だけを持つ。
 * rows：見出しの行の下の行の数（省略は1）。widths・colWidths・heights・labelColumn は、学生の表と同じ（model/types.ts の TableBlock。省略は「そろえる」・中身に合わせる）
 */
export interface TemplateTable {
  type: 'table'
  caption: string
  header: string[]
  rows?: number
  widths?: 'equal' | 'auto' | 'custom'
  colWidths?: number[]
  heights?: 'equal' | 'auto' | 'photo'
  labelColumn?: boolean
}
