# レトリスムと戦後前衛研究会 公式サイト

[Hexo](https://hexo.io/) と、[Broadsheet](https://github.com/Lame-Fortuna/broadsheet) テーマ（MIT）を研究会向けに改造したもので作っています。

## しくみ

記事とページの原稿は、Google ドライブの「レトリスムと戦後前衛研究会 サイト原稿」フォルダにある Google ドキュメントです。

```
サイト原稿/
├─ 公開/
│   ├─ 研究会/    … 研究会の記録（開催記録に並ぶ）
│   ├─ お知らせ/  … お知らせ（トップの「お知らせ」欄に並ぶ）
│   └─ ページ/    … 研究会について・メンバー・刊行物・トップの紹介文（題は使わない）
└─ 下書き/        … ここに置いたものは公開されない
```

1. 「公開」の中のドキュメントを編集する
2. Apps Script（`tools/apps-script/Code.gs`）の画面で `publishNow` を選んで実行する。全ドキュメントが Markdown にまとめられ、`drive/bundle.json` としてこのリポジトリに送られる
3. GitHub Actions が `tools/drive-sync.mjs` で記事に変換し、サイトを作り直して公開する

自動では送りません。`publishNow` を実行してから公開まで、2〜3分ほどです。

ドキュメントの書き方は、ドライブの「書き方」ドキュメントにまとめてあります。

`source/_posts/`、`source/*/index.md`、`source/_data/home.json` は `drive/bundle.json` から作るものなので、直接編集しないでください（Git にも入れていません）。

### 原稿とコードの分担

- **文章の正本は Google ドキュメントだけ**です。記事やページの文面を直すときは、誰が直す場合もドキュメントを編集し、`publishNow` で送ります。
- `drive/bundle.json` は `publishNow` だけが書き換えます。手で編集したり、手元から push したりしません。`publishNow` は毎回すべてのドキュメントの最新の状態を送るので、先に誰かが送った内容が古いまま残ることはありません。
- 見た目やしくみ（`themes/`、`tools/`、`_config.yml` など）は Git で直して push します。`drive/bundle.json` には触れないので、原稿の送信とぶつかりません。手元で作業するときは、始める前に `git pull` で `publishNow` からの更新を取り込みます。

## 手元で見る

```sh
npm ci
npm run server     # http://localhost:4000
```

`npm run server` と `npm run build` は、最初に `drive/bundle.json` から記事を書き出します。最新の原稿で見るときは、先に `git pull` してください。

## 最初の設定（一度だけ）

### 1. GitHub

1. Organization `poesie-avantgarde` に `poesie-avantgarde.github.io` という名前のリポジトリを作り、このフォルダの中身を push する
2. リポジトリの Settings → Pages → Source を「GitHub Actions」にする
3. `_config.yml` の `url` が `https://poesie-avantgarde.github.io` になっていることを確かめる
4. Apps Script から送るための鍵を作る：GitHub の Settings → Developer settings → Fine-grained personal access tokens → Generate new token
   - Resource owner：Organization
   - Repository access：このリポジトリだけ
   - Permissions：Contents を「Read and write」
   - Organization の設定で fine-grained token が許可されていない場合は、先に許可する

### 2. Apps Script

1. ドライブのフォルダの持ち主のアカウントで [script.google.com](https://script.google.com/) を開き、新しいプロジェクトを作る
2. `tools/apps-script/Code.gs` の中身を貼り付ける
3. プロジェクトの設定で「appsscript.json マニフェスト ファイルをエディタで表示する」をオンにし、`tools/apps-script/appsscript.json` の中身を貼り付ける
4. プロジェクトの設定 → スクリプト プロパティに次を入れる

   | プロパティ | 値 |
   |---|---|
   | `FOLDER_ID` | 「公開」フォルダの ID（ドライブでフォルダを開いたときの URL の `folders/` の後ろ） |
   | `GITHUB_REPO` | `poesie-avantgarde/poesie-avantgarde.github.io` |
   | `GITHUB_TOKEN` | 上で作った鍵 |
   | `GITHUB_BRANCH` | `main`（省略可） |

5. エディタで `publishNow` を選んで実行し、権限を許可する。その場で一度送られる

### 3. 編集する人

「サイト原稿」フォルダを、編集を許可する人にだけ「編集者」として共有します。リンクを知っている全員に公開する設定にはしないでください。

## 見た目の設定

メニュー、題字、トップの見出しラベル、フッターの文などは `themes/broadsheet/_config.yml` にあります。
