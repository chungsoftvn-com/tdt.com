// V313-D: script đồng bộ chính sách Tết 2027 không được phá nội dung SEO đã biên tập
// (seo_title, title, H1 = name/hero_title, meta = desc, tiêu đề H2/H3) và phải bỏ qua trang đang khóa.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncTet2027, seoViolations } from '../scripts/sync-tet-2027-policy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../content/vi');
const realLocks = path.resolve(here, '../scripts/tet-2027-seo-locks.json');
const policy = JSON.parse(fs.readFileSync(path.join(src, 'tet-2027-policy.json'), 'utf8'));
const TOUR_SEO = ['seo_title', 'name', 'desc', 'slug', 'price', 'departure', 'duration', 'image', 'region', 'region_name', 'hidden'];
const HUB_SEO = ['title', 'hero_title', 'hero_kicker', 'menu_label', 'news_heading', 'groups'];

/** Bản sao 12 tour + Hub + chính sách vào thư mục tạm (không đụng content/ thật). */
function sandbox() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tet2027-'));
  fs.mkdirSync(path.join(d, 'tours'));
  fs.copyFileSync(path.join(src, 'tet-2027-policy.json'), path.join(d, 'tet-2027-policy.json'));
  fs.copyFileSync(path.join(src, 'tour-tet-2027.json'), path.join(d, 'tour-tet-2027.json'));
  for (const s of policy.slugs) fs.copyFileSync(path.join(src, 'tours', `${s}.json`), path.join(d, 'tours', `${s}.json`));
  return d;
}
const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const noLocks = (d) => { const f = path.join(d, 'locks.json'); fs.writeFileSync(f, '{"locks":{}}'); return f; };
const tourFile = (d, s) => path.join(d, 'tours', `${s}.json`);
const headingTexts = (o) => o.content.filter((b) => /^h[123]$/.test(b.type)).map((b) => b.text);

test('Dữ liệu thật đã đồng bộ: chạy thử trên 12 tour + Hub không có thay đổi, không ghi', () => {
  const r = syncTet2027({ dir: src, locksFile: realLocks });
  assert.equal(r.pages.length, 13);
  assert.equal(r.write, false);
  for (const p of r.pages) {
    assert.deepEqual(p.changed, [], `${p.id}: còn thay đổi chưa đồng bộ`);
    assert.equal(p.written, false);
  }
});

test('Tệp khóa SEO phủ đủ 12 tour + Hub, ngày hợp lệ', () => {
  const locks = rd(realLocks).locks;
  for (const id of [...policy.slugs, 'hub']) {
    assert.match(String(locks[id] || ''), /^\d{4}-\d{2}-\d{2}$/, `${id}: thiếu ngày khóa`);
  }
});

test('Ghi đồng bộ không đổi seo_title, H1, title, meta, tiêu đề H2/H3 dù có chữ "đời mới"/"giá tham khảo"', () => {
  const d = sandbox();
  const bait = ' xe đời mới, giá tham khảo 990.000đ';
  const seeded = {};
  for (const s of policy.slugs) {
    const f = tourFile(d, s);
    const t = rd(f);
    t.seo_title = (t.seo_title || t.name) + bait;
    t.name += bait;
    t.desc += bait;
    const h = t.content.find((b) => (b.type === 'h2' || b.type === 'h3') && b.text !== policy.policy_heading);
    h.text += bait;
    // Nội dung thân trang có lỗi cũ -> script phải sửa.
    t.content.push({ type: 'p', text: 'Xe đời mới đưa đón.' });
    fs.writeFileSync(f, JSON.stringify(t, null, 2));
    seeded[s] = t;
  }
  const hf = path.join(d, 'tour-tet-2027.json');
  const hub = rd(hf);
  for (const k of ['title', 'hero_title']) hub[k] += bait;
  hub.content.find((b) => b.type === 'h2').text += bait;
  hub.hero_text += ' Xe đời mới.';
  fs.writeFileSync(hf, JSON.stringify(hub, null, 2));

  const r = syncTet2027({ dir: d, locksFile: noLocks(d), write: true });
  assert.equal(r.pages.filter((p) => p.written).length, 13);

  for (const s of policy.slugs) {
    const after = rd(tourFile(d, s));
    for (const k of TOUR_SEO) assert.deepEqual(after[k], seeded[s][k], `${s}: trường ${k} bị đổi`);
    const want = headingTexts(seeded[s]).filter((x) => x !== policy.policy_heading);
    assert.deepEqual(headingTexts(after).filter((x) => x !== policy.policy_heading), want, `${s}: tiêu đề bị đổi`);
    assert.ok(after.content.some((b) => b.text === 'Xe du lịch đưa đón.'), `${s}: nội dung thân trang chưa được chuẩn hóa`);
    assert.ok(JSON.stringify(after.content).includes(policy.deposit_item), `${s}: thiếu dòng đặt cọc`);
  }
  const ha = rd(hf);
  for (const k of HUB_SEO) assert.deepEqual(ha[k], hub[k], `hub: trường ${k} bị đổi`);
  assert.deepEqual(headingTexts(ha).filter((x) => x !== policy.hub.policy_h2), headingTexts(hub).filter((x) => x !== policy.hub.policy_h2));
  assert.equal(ha.intro_cta.title, hub.intro_cta.title);
  assert.ok(ha.hero_text.endsWith(' Xe du lịch.'), 'hub: đoạn giới thiệu chưa được chuẩn hóa');
});

test('Trang đang khóa SEO bị bỏ qua, tệp giữ nguyên từng byte; tới ngày mở khóa mới ghi', () => {
  const d = sandbox();
  const slug = policy.slugs[0];
  const f = tourFile(d, slug);
  const t = rd(f);
  t.content.push({ type: 'p', text: 'Xe đời mới đưa đón.' });
  fs.writeFileSync(f, JSON.stringify(t, null, 2));
  const raw = fs.readFileSync(f, 'utf8');
  const locks = path.join(d, 'locks.json');
  fs.writeFileSync(locks, JSON.stringify({ locks: { [slug]: '2026-12-29' } }));

  const r1 = syncTet2027({ dir: d, locksFile: locks, write: true, today: '2026-12-28' });
  const p1 = r1.pages.find((p) => p.id === slug);
  assert.equal(p1.locked, '2026-12-29');
  assert.equal(p1.written, false);
  assert.equal(fs.readFileSync(f, 'utf8'), raw, 'trang khóa vẫn bị ghi');

  const r2 = syncTet2027({ dir: d, locksFile: locks, write: true, today: '2026-12-29' });
  assert.equal(r2.pages.find((p) => p.id === slug).written, true);
  assert.ok(fs.readFileSync(f, 'utf8').includes('Xe du lịch đưa đón.'));
});

test('Chạy thử mặc định không ghi tệp nào', () => {
  const d = sandbox();
  const f = tourFile(d, policy.slugs[1]);
  const t = rd(f);
  t.content.push({ type: 'p', text: 'Xe đời mới đưa đón.' });
  fs.writeFileSync(f, JSON.stringify(t, null, 2));
  const raw = fs.readFileSync(f, 'utf8');
  const r = syncTet2027({ dir: d, locksFile: noLocks(d) });
  assert.deepEqual(r.pages.find((p) => p.id === policy.slugs[1]).changed, ['content']);
  assert.equal(fs.readFileSync(f, 'utf8'), raw);
});

test('Bộ kiểm tra phát hiện mọi thay đổi trường SEO và tiêu đề', () => {
  const before = { name: 'A', desc: 'B', seo_title: 'C', content: [{ type: 'h2', text: 'H' }, { type: 'p', text: 'x' }] };
  assert.deepEqual(seoViolations(before, { ...before, content: [{ type: 'h2', text: 'H' }, { type: 'p', text: 'y' }] }, 'tour', new Set()), []);
  assert.deepEqual(seoViolations(before, { ...before, name: 'A2' }, 'tour', new Set()), ['name']);
  assert.deepEqual(seoViolations(before, { ...before, desc: 'B2', seo_title: 'C2' }, 'tour', new Set()), ['desc', 'seo_title']);
  assert.deepEqual(seoViolations(before, { ...before, content: [{ type: 'h2', text: 'H2' }] }, 'tour', new Set()), ['content: tiêu đề H1/H2/H3']);
});

test('V313-E: tệp khóa thật chặn ghi cả 13 trang trước 29/12; sau mở khóa giá, lịch trình giữ nguyên, chính sách đúng 1 lần', () => {
  const d = sandbox();
  const pf = path.join(d, 'tet-2027-policy.json');
  const p = rd(pf);
  p.deposit_item = p.deposit_item.replace('30%', '30% (bản thử)');
  fs.writeFileSync(pf, JSON.stringify(p, null, 2));
  const ids = [...policy.slugs.map((s) => [s, tourFile(d, s)]), ['hub', path.join(d, 'tour-tet-2027.json')]];
  const raw0 = Object.fromEntries(ids.map(([id, f]) => [id, fs.readFileSync(f, 'utf8')]));

  const r1 = syncTet2027({ dir: d, locksFile: realLocks, write: true, today: '2026-12-28' });
  assert.equal(r1.pages.filter((x) => x.changed.length).length, 13, 'phải có thay đổi chờ ghi ở 13 trang');
  assert.equal(r1.pages.filter((x) => x.written).length, 0, 'trang khóa bị ghi');
  for (const [id, f] of ids) assert.equal(fs.readFileSync(f, 'utf8'), raw0[id], `${id}: tệp khóa bị đổi`);

  const r2 = syncTet2027({ dir: d, locksFile: realLocks, write: true, today: '2026-12-29' });
  assert.equal(r2.pages.filter((x) => x.written).length, 13);
  const prices = (s) => (s.match(/\d{1,3}(?:\.\d{3})+\s?đ/g) || []).sort();
  for (const [id, f] of ids) {
    const b = JSON.parse(raw0[id]), a = rd(f), s = JSON.stringify(a);
    assert.deepEqual(prices(s), prices(JSON.stringify(b)), `${id}: giá đổi`);
    for (const k of ['price', 'departure', 'duration', 'itinerary']) assert.deepEqual(a[k], b[k], `${id}: ${k} đổi`);
    for (const it of p.policy_items) assert.equal(s.split(JSON.stringify(it).slice(1, -1)).length - 1, 1, `${id}: mục chính sách lặp/thiếu`);
    assert.ok(s.includes(JSON.stringify(p.deposit_item).slice(1, -1)), `${id}: thiếu dòng cọc mới`);
  }
});
