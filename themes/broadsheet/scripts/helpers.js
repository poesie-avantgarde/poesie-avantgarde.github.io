'use strict';

const DEFAULT_SUMMARY = 'New writing is on the way.';
const PATTERN_LABELS = {
  article: 'Article',
  listicle: 'Listicle',
  roundup: 'Roundup',
  simple: 'Simple Blog',
  freeform: 'Freeform',
};

function stripMarkup(input = '') {
  return String(input)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashSeed(input = '') {
  return String(input)
    .split('')
    .reduce((total, char) => total + char.charCodeAt(0), 0);
}

function wrapEditorialSections(input = '') {
  const html = String(input).trim();

  if (!html) return '';

  const firstHeadingIndex = html.search(/<h[2-4][^>]*>/i);

  if (firstHeadingIndex === -1) {
    return `<section class="article-section-block article-section-intro">${html}</section>`;
  }

  const sections = [];
  const intro = html.slice(0, firstHeadingIndex).trim();

  if (intro) {
    sections.push(`<section class="article-section-block article-section-intro">${intro}</section>`);
  }

  const remaining = html.slice(firstHeadingIndex);
  const chunks = remaining
    .split(/(?=<h[2-4][^>]*>)/i)
    .map(chunk => chunk.trim())
    .filter(Boolean);

  chunks.forEach(chunk => {
    sections.push(`<section class="article-section-block">${wrapSectionLead(chunk)}</section>`);
  });

  return sections.join('\n');
}

function wrapSectionLead(input = '') {
  return String(input).replace(
    /^(\s*<h[2-4][^>]*>[\s\S]*?<\/h[2-4]>\s*)(<p[\s\S]*?<\/p>)/i,
    '<div class="article-section-lead">$1$2</div>'
  );
}

hexo.extend.helper.register('editorial_summary', function (post, length = 180) {
  const source = post.description || post.excerpt || post.content || '';
  const text = stripMarkup(source);

  if (!text) return DEFAULT_SUMMARY;
  if (text.length <= length) return text;

  return `${text.slice(0, length).replace(/\s+\S*$/, '')}...`;
});

hexo.extend.helper.register('editorial_cover', function (post) {
  const explicit =
    post.hero_image ||
    post.cover ||
    post.thumbnail ||
    post.banner ||
    (Array.isArray(post.photos) && post.photos.length ? post.photos[0] : '');

  if (explicit) return explicit;

  const contentMatch = String(post.content || '').match(/<img[^>]+src=["']([^"']+)["']/i);
  if (contentMatch) return contentMatch[1];

  const theme = this.theme || {};
  const fallbacks = theme.fallback_images || [];

  if (!fallbacks.length) return '';

  const seed = hashSeed(post.slug || post.title || post.path || post._id || '');
  return fallbacks[seed % fallbacks.length];
});

hexo.extend.helper.register('editorial_pattern', function (page) {
  return page.pattern || page.article_pattern || 'freeform';
});

hexo.extend.helper.register('editorial_pattern_label', function (page) {
  const pattern = page.pattern || page.article_pattern || 'freeform';
  return PATTERN_LABELS[pattern] || PATTERN_LABELS.freeform;
});

hexo.extend.helper.register('editorial_render_body', function (page) {
  const pattern = page.pattern || page.article_pattern || 'freeform';

  if (pattern === 'article') {
    return wrapEditorialSections(page.content || '');
  }

  return String(page.content || '');
});

hexo.extend.helper.register('editorial_body_class', function (page) {
  const pattern = page.pattern || page.article_pattern || 'freeform';

  switch (pattern) {
    case 'article':
      return 'article-body pattern-article article-columns';
    case 'listicle':
      return 'article-body pattern-listicle';
    case 'roundup':
      return 'article-body pattern-roundup';
    case 'simple':
      return 'article-body pattern-simple';
    default:
      return 'article-body pattern-freeform';
  }
});

// 「第三回研究会」のような見出しから回数を取り出す（なければ null）
const KANJI_NUMBERS = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

hexo.extend.helper.register('seance_number', function (post) {
  const match = String((post && (post.kicker || post.title)) || '').match(/第\s*([一二三四五六七八九十]|\d+)\s*回/);
  if (!match) return null;
  return KANJI_NUMBERS[match[1]] || parseInt(match[1], 10) || null;
});

// 題字を一打ずつ <span> に分ける（app.css の .masthead .k で、活字の癖とインクのむらを付ける）。
// k-xx は文字コード（同じ字には同じ癖）、nN は何打めか（一打ごとのむら）。タグと空白はそのまま通す。
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

hexo.extend.helper.register('frappe', function (html) {
  let strike = 0;
  return String(html).replace(/<[^>]*>|&#\d+;|&#x[0-9a-f]+;|&[a-z]+;|\s+|[^<\s]/giu, (piece) => {
    if (piece[0] === '<' || /^\s+$/.test(piece)) return piece;
    let char = piece;
    if (piece.length > 1 && piece[0] === '&') {
      const name = piece.slice(1, -1);
      if (name[0] === '#') {
        char = String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10));
      } else {
        char = ENTITIES[name.toLowerCase()] || piece;
      }
    }
    const code = char.codePointAt(0).toString(16);
    return `<span class="k k-${code} n${strike++}">${piece}</span>`;
  });
});

// 題字の欄の右下の角に、タイプライターで打った扇（タイプストラクト）を置く。
// 題字の語を角から放射状に打ち、題字のほうへ行くほど字に解けて間があいていく。
// 字はすべて題字のもの。乱数は種を決めてあるので、毎回同じ図になる（app.css の .rayons）。
function typoRandom(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function escapeTypo(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const TYPO_WORDS = ['LETTRISME', 'AVANT-GARDES', "d'après-GUERRE"];

// 扇：原点から放射する行。語を二度打ち、そこから先は字に解けて間があいていく。
// len 字まで打ったあと、別の乱数で extend 字まで打ち足す（打ち足しても、それまでの並びは変わらない）
function fan(seed, { n, from, to, len, extend = len, lead = 0, loosen = 0.45, drop = 90 }) {
  const r = typoRandom(seed);
  const r2 = typoRandom(seed + 7);
  const rays = [];
  for (let j = 0; j < n; j++) {
    const angle = from + j * ((to - from) / (n - 1)) + (r() - 0.5) * 2.2;
    const w = TYPO_WORDS[(j * 5 + Math.floor(r() * 2)) % TYPO_WORDS.length];
    let s = ' '.repeat(lead) + w + (j % 4 === 2 ? ' & ' : ' ') + w + ' ';
    let k = 0;
    let gap = 1;
    const strike = (rand, limit) => {
      while (s.length < limit) {
        const ch = w[k % w.length];
        k++;
        if (rand() < 0.15 + (s.length - lead) / drop) { s += ' '; continue; }
        s += ch + ' '.repeat(gap);
        if (rand() < loosen) gap++;
      }
    };
    strike(r, len);
    strike(r2, extend);
    rays.push(`<span style="--a:${angle.toFixed(1)}deg">${escapeTypo(s.trimEnd())}</span>`);
  }
  return rays.join('');
}

const RAYONS = '<span class="rayons" aria-hidden="true">'
  + fan(1974, { n: 15, from: 182, to: 268, len: 64, extend: 96, loosen: 0.3, drop: 150 })
  + '</span>';

hexo.extend.helper.register('rayons', function () {
  return RAYONS;
});

// 2桁・3桁のゼロ埋め（ショパンの本のノンブルにならう）
hexo.extend.helper.register('pad_number', function (value, width = 2) {
  return String(value).padStart(width, '0');
});
