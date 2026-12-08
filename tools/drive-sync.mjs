// Google ドライブの原稿（drive/bundle.json）から、Hexo の記事とページを書き出す。
//
//   node tools/drive-sync.mjs [bundle.json]
//
// bundle.json は Apps Script（tools/apps-script/Code.gs）が作り、リポジトリに送る。
// 形式: { docs: [{ id, title, folder, modifiedTime, markdown }] }
//   folder は「研究会」「お知らせ」「ページ」のいずれか。
//
// 書き出し先（どちらも .gitignore 済み。原稿の正本はドライブ側）
//   記事   → source/_posts/<URL>.md
//   ページ → source/<URL>/index.md
//   トップ → source/_data/home.json（ページで URL を top にした原稿）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { marked } from 'marked';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = path.resolve(process.argv[2] || path.join(root, 'drive', 'bundle.json'));
const postsDir = path.join(root, 'source', '_posts');
const sourceDir = path.join(root, 'source');
const dataDir = path.join(root, 'source', '_data');

const POST_FOLDERS = ['研究会', 'お知らせ'];
const PAGE_FOLDER = 'ページ';
const RESERVED = new Set(['_posts', '_data', 'css', 'js', 'images', 'categories', 'tags', 'archives', 'page']);

const warnings = [];
const warn = (doc, msg) => warnings.push(`「${doc.title}」: ${msg}`);

// ---------- 原稿の読み取り ----------

const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => cleanInline(c));

// 書き出し時に付く装飾を外す（**太字**、エスケープ）
function cleanInline(s) {
  return s.trim().replace(/^\*\*(.*)\*\*$/, '$1').replace(/\\([\\`*_{}\[\]()#+\-.!|>~<])/g, '$1').trim();
}

// 冒頭の表を「項目 → 内容」として読み、残りを本文として返す
function splitMeta(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const meta = {};
  while (i < lines.length && lines[i].trim().startsWith('|')) {
    const row = cells(lines[i]);
    i++;
    if (row.every(c => /^:?-+:?$/.test(c))) continue; // 区切り行
    if (row.length >= 2 && row[0]) meta[row[0]] = row.slice(1).join(' ').trim();
  }
  return { meta, body: lines.slice(i).join('\n') };
}

function parseDate(s) {
  if (!s) return null;
  const t = s.replace(/[（(][^）)]*[）)]/g, ' ');
  const m = t.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (!m) return null;
  const hm = t.match(/(\d{1,2})[:：](\d{2})/);
  const pad = n => String(n).padStart(2, '0');
  return `${m[1]}-${pad(m[2])}-${pad(m[3])} ${hm ? `${pad(hm[1])}:${hm[2]}` : '12:00'}:00`;
}

const list = s => (s || '').split(/[、,，]\s*|\s{2,}/).map(x => x.trim()).filter(Boolean);
const yes = s => /^(はい|yes|true|○|◯|する)$/i.test((s || '').trim());

function slugOf(doc, meta) {
  const raw = (meta['URL'] || '').trim().replace(/^\/+|\/+$/g, '');
  if (raw && /^[a-z0-9][a-z0-9-]*$/i.test(raw)) return raw.toLowerCase();
  if (raw) warn(doc, `URL「${raw}」は半角英数字とハイフンだけにしてください。仮の URL を使います。`);
  return `doc-${doc.id.slice(0, 8).toLowerCase()}`;
}

// ---------- 本文の整形 ----------

function tidyBody(body) {
  let lines = body.replace(/\r\n?/g, '\n').split('\n');
  // 箇条書きが引用（> ）に入ってしまう書き出しを戻す
  lines = lines.map(l => (/^>\s*([*-]|\d+\.)\s/.test(l) ? l.replace(/^>\s*/, '') : l));
  // 見出しを丸ごと太字にした書き出しを戻す
  lines = lines.map(l => l.replace(/^(#{1,6})\s+\*\*(.+)\*\*\s*$/, '$1 $2'));
  // 行末の改行用スペースを落とす
  lines = lines.map(l => l.replace(/[ \t]+$/, ''));
  // 本文の見出しは h2 から始める（h1 はページの題に使う）
  lines = lines.map(l => l.replace(/^#\s/, '## '));
  // サイト内へのリンク：相対リンクは書き出しで docs.google.com のものに化けるので戻す
  lines = lines.map(l => l.replace(/\]\((https?:\/\/[^)\s]+)\)/g, (all, url) => `](${siteLink(url)})`));
  // ドキュメントの段落は一行ずつで出てくるので、段落の間を空ける
  const plain = l => l.trim() && !/^(\s*[|#>*<-]|\s*\d+\.\s|```)/.test(l);
  lines = lines.flatMap((l, i) => (plain(l) && plain(lines[i + 1] || '') ? [l, ''] : [l]));
  return tables(exposeLists(lines)).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// サイト自身の URL（_config.yml の url）へのリンクも相対にする
const SITE_HOSTS = (() => {
  try {
    const url = yaml.load(fs.readFileSync(path.join(root, '_config.yml'), 'utf8')).url;
    return [new URL(url).hostname];
  } catch { return []; }
})();
const GOOGLE_APPS = /^\/(document|spreadsheets|presentation|forms|drawings|file|drive|open)\b/;
function siteLink(url) {
  let u;
  try { u = new URL(url); } catch { return url; }
  const internal = (u.hostname === 'docs.google.com' && !GOOGLE_APPS.test(u.pathname)) || SITE_HOSTS.includes(u.hostname);
  return internal ? decodeURI(u.pathname) + u.search + u.hash : url;
}

// 本文の表は「項目｜内容」の二列なら左を見出しに、それ以外は一行目を見出しにする
function tables(lines) {
  const out = [];
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim().startsWith('|')) { out.push(lines[i++]); continue; }
    const rows = [];
    while (i < lines.length && lines[i].trim().startsWith('|')) {
      const raw = lines[i++].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      if (!raw.every(c => /^:?-+:?$/.test(c))) rows.push(raw);
    }
    const cell = (tag, c) => `<${tag}>${marked.parseInline(c)}</${tag}>`;
    const two = rows.every(r => r.length === 2);
    out.push('<table class="fiche">');
    rows.forEach((r, n) => out.push('  <tr>' + r.map((c, k) => cell((two ? k === 0 : n === 0) ? 'th' : 'td', c)).join('') + '</tr>'));
    out.push('</table>', '');
  }
  return out;
}

// 「**名前**（所属）　内容」で始まる項目だけの箇条書きを、発表者リストにする
function exposeLists(lines) {
  const out = [];
  for (let i = 0; i < lines.length; ) {
    if (!/^[*-]\s+\*\*/.test(lines[i])) { out.push(lines[i++]); continue; }
    const items = [];
    while (i < lines.length && /^[*-]\s+/.test(lines[i])) items.push(lines[i++].replace(/^[*-]\s+/, ''));
    const parsed = items.map(it => it.match(/^\*\*(.+?)\*\*\s*(?:[（(]([^）)]*)[）)])?[\s　:：]*(.*)$/));
    if (parsed.some(p => !p)) { items.forEach(it => out.push(`- ${it}`)); continue; }
    out.push('<ul class="exposes">');
    for (const [, who, aff, what] of parsed) {
      out.push(`  <li><span class="qui">${marked.parseInline(who)}${aff ? `<small>${marked.parseInline(aff)}</small>` : ''}</span>` +
        (what ? `<span class="quoi">${marked.parseInline(what)}</span>` : '') + '</li>');
    }
    out.push('</ul>', '');
  }
  return out;
}

// 冒頭の段落を要約の代わりに使う
function firstParagraph(body) {
  const p = body.split(/\n\s*\n/).map(s => s.trim()).find(s => s && !/^[#<|>*-]/.test(s));
  return p ? cleanInline(p.replace(/\*\*/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')).slice(0, 140) : '';
}

// ---------- 書き出し ----------

const frontMatter = data => `---\n${yaml.dump(data, { lineWidth: -1, quotingType: '"' })}---\n\n`;

function readFrontMatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  try { return m ? yaml.load(m[1]) || {} : {}; } catch { return {}; }
}

// 前回ドライブから書き出したもの（drive_id 付き）を消す
function removeGenerated() {
  if (fs.existsSync(postsDir)) {
    for (const f of fs.readdirSync(postsDir)) {
      const p = path.join(postsDir, f);
      if (f.endsWith('.md') && readFrontMatter(p).drive_id) fs.rmSync(p);
    }
  }
  // source/ は中身がすべて書き出し物なので、git には残らず、まっさらな checkout ではまだないことがある
  const entries = fs.existsSync(sourceDir) ? fs.readdirSync(sourceDir, { withFileTypes: true }) : [];
  for (const d of entries) {
    if (!d.isDirectory() || d.name.startsWith('_')) continue;
    const p = path.join(sourceDir, d.name, 'index.md');
    if (fs.existsSync(p) && readFrontMatter(p).drive_id) {
      fs.rmSync(p);
      if (!fs.readdirSync(path.dirname(p)).length) fs.rmdirSync(path.dirname(p));
    }
  }
  const home = path.join(dataDir, 'home.json');
  if (fs.existsSync(home)) fs.rmSync(home);
}

function main() {
  if (!fs.existsSync(bundlePath)) {
    console.log(`drive-sync: ${path.relative(root, bundlePath)} がないので、何もしません。`);
    return;
  }
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  const docs = (bundle.docs || []).slice().sort((a, b) => a.id.localeCompare(b.id));
  removeGenerated();
  fs.mkdirSync(postsDir, { recursive: true });

  const used = new Map();
  let posts = 0, pages = 0;

  for (const doc of docs) {
    const { meta, body: rawBody } = splitMeta(doc.markdown || '');
    const body = tidyBody(rawBody);
    const slug = slugOf(doc, meta);
    const isPage = doc.folder === PAGE_FOLDER;

    if (!isPage && !POST_FOLDERS.includes(doc.folder)) { warn(doc, `フォルダ「${doc.folder}」は対象外なので飛ばします。`); continue; }

    const key = `${isPage ? 'page' : 'post'}:${slug}`;
    if (used.has(key)) { warn(doc, `URL「${slug}」が「${used.get(key)}」と重なっているので飛ばします。`); continue; }
    used.set(key, doc.title);

    if (isPage && slug === 'top') {
      const paras = body.split(/\n\s*\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))
        .map(s => cleanInline(s.replace(/\n/g, '')));
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'home.json'), JSON.stringify({ deck: paras }, null, 2) + '\n');
      pages++;
      continue;
    }

    const fm = { title: doc.title };
    if (meta['見出し']) fm.kicker = meta['見出し'];
    fm.description = meta['要約'] || firstParagraph(body);

    if (isPage) {
      if (RESERVED.has(slug)) { warn(doc, `URL「${slug}」は使えないので飛ばします。`); continue; }
      fm.pattern = 'freeform';
      if (meta['サイドバー'] && /^(なし|いいえ|no)$/i.test(meta['サイドバー'])) fm.sidebar = false;
      fm.drive_id = doc.id;
      const dir = path.join(sourceDir, slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'index.md'), frontMatter(fm) + body);
      pages++;
      continue;
    }

    const date = parseDate(meta['日付']) || parseDate(meta['開催日時']);
    if (!date) warn(doc, '日付が読めないので、最終更新日を使います。');
    fm.date = date || (doc.modifiedTime || '').slice(0, 10) + ' 12:00:00';
    fm.categories = [doc.folder];
    const tags = list(meta['タグ']);
    if (tags.length) fm.tags = tags;
    if (yes(meta['注目'])) fm.featured = true;
    if (meta['開催日時'] || meta['会場'] || meta['登壇']) {
      fm.seance = {};
      if (meta['開催日時']) fm.seance.date = meta['開催日時'];
      if (meta['会場']) fm.seance.place = meta['会場'];
      if (meta['形式']) fm.seance.format = meta['形式'];
      if (meta['登壇']) fm.seance.speakers = list(meta['登壇']);
    }
    fm.drive_id = doc.id;
    fs.writeFileSync(path.join(postsDir, `${slug}.md`), frontMatter(fm) + body);
    posts++;
  }

  console.log(`drive-sync: 記事 ${posts} 件、ページ ${pages} 件を書き出しました。`);
  for (const w of warnings) console.warn(`  注意 ${w}`);
}

main();
