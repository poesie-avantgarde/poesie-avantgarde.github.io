/**
 * レトリスムと戦後前衛研究会：ドライブの原稿をサイトに送る
 *
 * 「公開」フォルダ（中に「研究会」「お知らせ」「ページ」）の Google ドキュメントを
 * Markdown に書き出して一つにまとめ、GitHub のリポジトリに drive/bundle.json として送る。
 * 送ると GitHub Actions がサイトを作り直して公開する（数分）。
 *
 * 使い方（初回のみ。詳しくはリポジトリの README.md）
 *   1. スクリプトのプロパティに FOLDER_ID / GITHUB_REPO / GITHUB_TOKEN を入れる
 *   2. setup() を一度実行して、5分ごとの自動実行を登録する
 * すぐに反映したいときは publishNow() を実行する。
 */

const FOLDERS = ['研究会', 'お知らせ', 'ページ'];
const BUNDLE_PATH = 'drive/bundle.json';
// 書いている最中のものを途中で出さないよう、最後の編集からこの秒数は待つ
const QUIET_SECONDS = 90;

function setup() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'sync')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  publishNow();
}

function publishNow() {
  run_(true);
}

function sync() {
  run_(false);
}

function run_(force) {
  const props = PropertiesService.getScriptProperties();
  const cfg = {
    folderId: props.getProperty('FOLDER_ID'),
    repo: props.getProperty('GITHUB_REPO'),
    token: props.getProperty('GITHUB_TOKEN'),
    branch: props.getProperty('GITHUB_BRANCH') || 'main',
  };
  if (!cfg.folderId || !cfg.repo || !cfg.token) {
    throw new Error('スクリプトのプロパティ FOLDER_ID / GITHUB_REPO / GITHUB_TOKEN を設定してください。');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const files = listDocs_(cfg.folderId);

    // 何も変わっていなければ、ここで終わる（ドキュメントを開かずに済む）
    const signature = files.map(f => [f.id, f.folder, f.title, f.updated.getTime()].join('|')).sort().join('\n');
    if (!force && signature === props.getProperty('LAST_SIGNATURE')) return;

    // 編集の途中なら、次の回に回す
    const newest = files.reduce((m, f) => Math.max(m, f.updated.getTime()), 0);
    if (!force && Date.now() - newest < QUIET_SECONDS * 1000) return;

    const docs = files.map(f => ({
      id: f.id,
      title: f.title,
      folder: f.folder,
      modifiedTime: f.updated.toISOString(),
      markdown: exportMarkdown_(f.id),
    }));
    docs.sort((a, b) => (a.id < b.id ? -1 : 1));

    // 中身が同じなら送らない（コメントだけ付いた、など）
    const contentHash = hash_(JSON.stringify(docs.map(d => [d.id, d.title, d.folder, d.markdown])));
    if (!force && contentHash === props.getProperty('LAST_CONTENT_HASH')) {
      props.setProperty('LAST_SIGNATURE', signature);
      return;
    }

    const bundle = JSON.stringify({ generated: new Date().toISOString(), docs: docs }, null, 1) + '\n';
    putFile_(cfg, BUNDLE_PATH, bundle, '原稿を更新（Google ドライブから）');

    props.setProperty('LAST_SIGNATURE', signature);
    props.setProperty('LAST_CONTENT_HASH', contentHash);
    console.log('送りました: ' + docs.length + ' 件');
  } finally {
    lock.releaseLock();
  }
}

// 「公開」直下のフォルダごとに、Google ドキュメントを集める
function listDocs_(rootId) {
  const root = DriveApp.getFolderById(rootId);
  const out = [];
  FOLDERS.forEach(name => {
    const it = root.getFoldersByName(name);
    while (it.hasNext()) {
      const folder = it.next();
      const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
      while (files.hasNext()) {
        const f = files.next();
        if (f.isTrashed()) continue;
        out.push({ id: f.getId(), title: f.getName(), folder: name, updated: f.getLastUpdated() });
      }
    }
  });
  return out;
}

function exportMarkdown_(id) {
  const url = 'https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=text%2Fmarkdown';
  const res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('書き出しに失敗しました（' + id + '）: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
  }
  return res.getContentText('UTF-8');
}

// GitHub のファイルを置き換える（Contents API）
function putFile_(cfg, path, text, message) {
  const api = 'https://api.github.com/repos/' + cfg.repo + '/contents/' + path;
  const headers = {
    Authorization: 'Bearer ' + cfg.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  let sha = null;
  const cur = UrlFetchApp.fetch(api + '?ref=' + encodeURIComponent(cfg.branch), { headers: headers, muteHttpExceptions: true });
  if (cur.getResponseCode() === 200) sha = JSON.parse(cur.getContentText()).sha;
  else if (cur.getResponseCode() !== 404) throw new Error('GitHub の読み取りに失敗しました: ' + cur.getResponseCode() + ' ' + cur.getContentText().slice(0, 200));

  const body = {
    message: message,
    content: Utilities.base64Encode(Utilities.newBlob(text, 'application/json').getBytes()),
    branch: cfg.branch,
  };
  if (sha) body.sha = sha;

  const res = UrlFetchApp.fetch(api, {
    method: 'put',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) {
    throw new Error('GitHub への送信に失敗しました: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
  }
}

function hash_(text) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}
