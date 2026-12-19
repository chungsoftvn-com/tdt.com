import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// V298: public news, testimonials and data files must not promote tours to Bình Ba or
// Hòn Chút – Bình Hưng, and must not link to the tours / articles that were hidden for that reason.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../content/vi');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const BANNED = /b[ìi]nh\s*ba|b[ìi]nh\s*h[ưu]ng|h[òo]n\s*ch[úu]t|binh-ba|binh-hung|hon-chut|b[ãa]i\s*n[ồo]m|b[ãa]i\s*ch[ưu][ởo]ng/i;

const A1 = ['tour-binh-hung', 'tour-binh-hung-2-ngay-2-dem', 'tour-binh-hung-3-ngay-2-dem', 'bai-kinh-binh-hung'];
// The only public page allowed to name the island: a real customer trip report (history is kept).
const TESTIMONIAL_KEPT = 'hanh-trinh-binh-hung-2n2d-07-26';

const newsDir = path.join(root, 'news');
const news = fs.readdirSync(newsDir).filter((f) => f.endsWith('.json')).map((f) => read(path.join(newsDir, f)));
const visibleNews = news.filter((n) => n.hidden !== true);
const toursDir = path.join(root, 'tours');
const tours = fs.readdirSync(toursDir).filter((f) => f.endsWith('.json')).map((f) => ({ slug: f.slice(0, -5), ...read(path.join(toursDir, f)) }));
const hiddenTours = tours.filter((t) => t.hidden === true).map((t) => t.slug);
const visibleTours = new Set(tours.filter((t) => t.hidden !== true).map((t) => t.slug));
const visibleNewsSlugs = new Set(visibleNews.map((n) => n.slug));

test('the 4 direct-promotion articles are hidden and not listed in news.json', () => {
  for (const s of A1) {
    const n = news.find((x) => x.slug === s);
    assert.ok(n, `${s}.json must be kept`);
    assert.equal(n.hidden, true, `${s} must be hidden`);
  }
  const order = read(path.join(root, 'news.json')).order;
  assert.deepEqual(order.filter((s) => A1.includes(s)), []);
});

test('no visible news article names Bình Ba / Bình Hưng / Hòn Chút (title, summary, body, image alt)', () => {
  const bad = visibleNews.filter((n) => BANNED.test(JSON.stringify(n))).map((n) => n.slug);
  assert.deepEqual(bad, []);
});

test('SEO title and description of visible news do not name these destinations', () => {
  const seo = read(path.join(root, 'seo.json'));
  const bad = [];
  for (const n of visibleNews) {
    const e = seo[`tin-tuc/${n.slug}`];
    if (e && BANNED.test(`${e.title ?? ''} ${e.description ?? ''}`)) bad.push(n.slug);
  }
  assert.deepEqual(bad, []);
});

test('no public file links to a hidden tour or to a hidden promotion article', () => {
  const files = [
    ...visibleNews.map((n) => [`news/${n.slug}`, JSON.stringify(n)]),
    ...fs.readdirSync(root).filter((f) => f.endsWith('.json') && !['seo.json', 'tours.json'].includes(f))
      .map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]),
    ...tours.filter((t) => t.hidden !== true).map((t) => [`tours/${t.slug}`, JSON.stringify(t)]),
  ];
  const bad = [];
  for (const [name, text] of files) {
    for (const m of text.matchAll(/\/tours\/(tour-[a-z0-9-]+)\//g)) if (hiddenTours.includes(m[1])) bad.push(`${name} -> tour ${m[1]}`);
    for (const m of text.matchAll(/\/tin-tuc\/([a-z0-9-]+)\//g)) if (A1.includes(m[1])) bad.push(`${name} -> news ${m[1]}`);
  }
  assert.deepEqual([...new Set(bad)], []);
});

// The 26 articles rewritten in V298. Other articles are out of scope for this check.
const REWRITTEN = ['bien-ninh-chu', 'dat-tour-ninh-chu', 'du-lich-nha-trang-tong-hop-tour-tu-tphcm-dong-nai', 'gala-dinner-ninh-chu', 'gia-tour-ninh-chu', 'hang-rai', 'lua-trai-ninh-chu', 'ninh-chu-an-gi', 'resort-ninh-chu', 'tau-day-kinh-vinh-hy', 'team-building-ninh-chu', 'thap-po-klong-garai', 'tour-hoc-sinh-ninh-chu', 'tour-lang-gom-bau-truc', 'tour-nha-trang-tu-bien-hoa-dong-nai-to-chuc-don-doan', 'tour-ninh-chu-cho-cong-ty', 'tour-ninh-chu-gia-dinh', 'tour-ninh-chu-tu-dong-nai', 'tour-ninh-chu-vinh-hy-2-ngay-1-dem', 'tour-ninh-chu-vinh-hy-3-ngay-2-dem', 'tour-ninh-chu-vinh-hy', 'tour-vinh-hy', 'trung-son-co-tu', 'vinh-hy-mua-nao-dep', 'vuon-nho-thai-an', 'xe-di-ninh-chu'];

test('internal links inside the 26 rewritten articles point to live tours or live articles', () => {
  assert.equal(REWRITTEN.length, 26);
  const bad = [];
  for (const n of visibleNews.filter((x) => REWRITTEN.includes(x.slug))) {
    const text = JSON.stringify(n);
    for (const m of text.matchAll(/(?:https:\/\/todaytourist\.com)?\/vi\/tours\/(tour-[a-z0-9-]+)\//g)) if (!visibleTours.has(m[1])) bad.push(`${n.slug} -> tour ${m[1]}`);
    for (const m of text.matchAll(/(?:https:\/\/todaytourist\.com)?\/vi\/tin-tuc\/([a-z0-9-]+)\//g)) if (!visibleNewsSlugs.has(m[1])) bad.push(`${n.slug} -> news ${m[1]}`);
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('testimonials: history is kept, only the Bình Hưng trip report may name the island, no link to hidden tours', () => {
  const t = read(path.join(root, 'testimonials.json'));
  const items = t.items;
  assert.equal(Object.keys(items).length, t.order.length, 'no testimonial may be removed');
  for (const slug of ['hanh-trinh-binh-hung-2n2d-07-26', 'hanh-trinh-nha-trang-vinpearland-3n3d-08-04', 'hanh-trinh-nghi-duong-gia-dinh-da-lat-nha-trang']) {
    assert.ok(items[slug], `${slug} must be kept`);
    assert.ok(t.order.includes(slug), `${slug} must stay listed`);
  }
  const kept = items[TESTIMONIAL_KEPT];
  assert.match(kept.feeling, /44 cô, chị Hội Phụ nữ An Viễng/);
  const bad = [];
  for (const [slug, it] of Object.entries(items)) {
    const text = JSON.stringify(it);
    if (slug !== TESTIMONIAL_KEPT && BANNED.test(text)) bad.push(`${slug} names a banned destination`);
    for (const m of text.matchAll(/\/tours\/(tour-[a-z0-9-]+)\//g)) if (hiddenTours.includes(m[1])) bad.push(`${slug} -> ${m[1]}`);
  }
  assert.deepEqual(bad, []);
});

test('home hot_tours only lists visible tours, and is still full', () => {
  const home = read(path.join(root, 'home.json'));
  assert.equal(home.hot_tours.length, 6);
  assert.deepEqual(home.hot_tours.filter((s) => !visibleTours.has(s)), []);
});

test('hidden promotion articles redirect to the Ninh Chữ hub (no loop, live target)', () => {
  const map = read(path.join(here, '../legacy-redirects.json'));
  for (const s of A1) {
    for (const from of [`/vi/tin-tuc/${s}/`, `/tin-tuc/${s}/`]) {
      assert.equal(map[from], '/vi/tour-ninh-chu/', from);
    }
  }
  for (const [from, to] of Object.entries(map)) {
    if (/binh-ba|binh-hung/.test(from)) {
      assert.notEqual(from, to);
      // Old URLs of the kept customer trip report legitimately point to that testimonial.
      if (to === `/vi/y-kien-khach-hang/${TESTIMONIAL_KEPT}/`) continue;
      assert.ok(!BANNED.test(to), `${from} must not redirect to a banned page`);
      assert.ok(!(to in map), `${from} -> ${to}: target is itself redirected (chain)`);
    }
  }
});
