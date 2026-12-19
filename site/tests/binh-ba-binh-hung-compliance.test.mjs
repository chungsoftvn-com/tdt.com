import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// V297: tours to Bình Ba and Hòn Chút – Bình Hưng must not be promoted publicly
// (Quyết định 04/2025/QĐ-TTg and the 2026 guidance of Sở VHTTDL Khánh Hòa).
// A tour that mentions these destinations in any public field must stay `hidden: true`
// (the JSON file is kept; the tour is not listed, not searchable, not in the sitemap).

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, '../../content/vi');
const toursDir = path.join(contentDir, 'tours');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// Destination names and URL slugs. "Bãi Nồm" / "Bãi Chưởng" are beaches of Bình Ba.
export const BANNED = /b[ìi]nh\s*ba|b[ìi]nh\s*h[ưu]ng|h[òo]n\s*ch[úu]t|binh-ba|binh-hung|hon-chut|b[ãa]i\s*n[ồo]m|b[ãa]i\s*ch[ưu][ởo]ng/i;
const PUBLIC_FIELDS = ['slug', 'name', 'desc', 'highlights', 'itinerary', 'content', 'quick_answer'];

const files = fs.readdirSync(toursDir).filter((f) => f.endsWith('.json'));
const tours = files.map((f) => ({ file: f, slug: f.replace(/\.json$/, ''), ...read(path.join(toursDir, f)) }));
const mentions = (t) => PUBLIC_FIELDS.some((k) => t[k] != null && BANNED.test(JSON.stringify(t[k])) ) || BANNED.test(t.slug);
const flagged = tours.filter(mentions);

// Same rule as getTours()/isVisible() in src/lib/content.js (that module needs Astro's import.meta.env,
// so it cannot be imported here): a tour is public only when listed in tours.json and not hidden.
const order = read(path.join(contentDir, 'tours.json')).order;
const publicSlugs = order.filter((s) => tours.find((t) => t.slug === s)?.hidden !== true);

test('all 149 tour files are scanned and match tours.json', (t) => {
  assert.equal(tours.length, 149);
  assert.deepEqual(tours.map((x) => x.slug).sort(), [...order].sort());
  t.diagnostic(`scanned ${tours.length} tour files; ${flagged.length} mention Bình Ba / Bình Hưng / Hòn Chút; hidden: ${flagged.filter((x) => x.hidden === true).length}`);
});

test('every tour that mentions Bình Ba / Bình Hưng / Hòn Chút is hidden', () => {
  assert.ok(flagged.length >= 7, 'the 7 known Bình Ba / Bình Hưng tours must still be detected');
  assert.deepEqual(flagged.filter((x) => x.hidden !== true).map((x) => x.slug), []);
});

test('no public listing or tour page serves these tours', () => {
  const stillListed = flagged.map((x) => x.slug).filter((s) => publicSlugs.includes(s));
  assert.deepEqual(stillListed, []);
  assert.deepEqual(publicSlugs.filter((s) => BANNED.test(s)), []);
  assert.equal(publicSlugs.length, order.length - tours.filter((t) => t.hidden === true).length);
});

test('hidden tour files are kept (not deleted)', () => {
  for (const s of ['tour-binh-ba-nha-trang-3n3d', 'tour-dao-binh-ba-2n2d', 'tour-dao-binh-hung-2n2d']) {
    assert.ok(files.includes(`${s}.json`), `${s}.json must stay in the repository`);
  }
});

test('destination hubs no longer name these destinations', () => {
  for (const hub of ['tour-ninh-chu', 'tour-nha-trang']) {
    const hits = [];
    const walk = (v, p) => {
      if (typeof v === 'string') { if (BANNED.test(v)) hits.push(p); }
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
    };
    walk(read(path.join(contentDir, `${hub}.json`)), hub);
    // The hub groups still hold hidden slugs (filtered out by getTours); only visible copy is checked.
    assert.deepEqual(hits.filter((h) => !/tour_slugs|comparison_tours/.test(h)), []);
  }
});

test('public SEO of hubs does not name these destinations', () => {
  const seo = read(path.join(contentDir, 'seo.json'));
  for (const key of ['tours/khu-vuc/bien-dao', 'tour-nha-trang', 'tour-ninh-chu']) {
    if (!seo[key]) continue;
    assert.ok(!BANNED.test(`${seo[key].title ?? ''} ${seo[key].description ?? ''}`), key);
  }
});

test('old URLs of these tours redirect to a live page, not to another hidden tour', () => {
  const map = read(path.join(here, '../legacy-redirects.json'));
  const hidden = flagged.filter((x) => x.hidden === true).map((x) => x.slug);
  const visible = new Set(publicSlugs);
  for (const s of hidden) {
    for (const from of [`/vi/tours/${s}/`, `/tours/${s}/`]) {
      assert.ok(map[from], `${from} needs a redirect`);
      assert.ok(!BANNED.test(map[from]), `${from} must not redirect to a Bình Ba / Bình Hưng page`);
      const m = /\/tours\/(tour-[^/]+)\/?$/.exec(map[from]);
      if (m) assert.ok(visible.has(m[1]), `${from} redirects to hidden tour ${m[1]}`);
    }
  }
});
