// Kiểm thử local cho scripts/seo-guard.mjs. Chạy sau khi build: node --test tests/seo-guard.test.mjs
// Mỗi ca dựng một bản sao tối thiểu của .astro-dist (16 trang chủ lực + sitemap), cố ý làm hỏng 1 điểm,
// rồi xác nhận chốt chặn báo lỗi đúng chỗ. Không chạm tới bản build thật.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, '.astro-dist');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'seo-guard.json'), 'utf8'));

function miniDist(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-guard-'));
  for (const p of CFG.pages) {
    fs.mkdirSync(path.join(dir, p.path), { recursive: true });
    fs.copyFileSync(path.join(DIST, p.path, 'index.html'), path.join(dir, p.path, 'index.html'));
  }
  fs.copyFileSync(path.join(DIST, 'sitemap.xml'), path.join(dir, 'sitemap.xml'));
  if (mutate) mutate(dir);
  return dir;
}
const edit = (dir, rel, fn) => { const f = path.join(dir, rel); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
const run = (dir) => spawnSync(process.execPath, ['scripts/seo-guard.mjs'], { cwd: ROOT, env: { ...process.env, SEO_GUARD_DIST: dir }, encoding: 'utf8' });
const PT = '/vi/tours/tour-phan-thiet-2n1d/index.html';
const XE = '/vi/cho-thue-xe/index.html';

test('G1 bản build hiện tại đạt', () => {
  const r = run(miniDist());
  assert.equal(r.status, 0, r.stderr);
});

test('G2 tiêu đề kiểu 26/10 ("2N1Đ", mất cụm "2 ngày 1 đêm") bị chặn', () => {
  const r = run(miniDist((d) => edit(d, PT, (h) => h.replace(/<title>[^<]*<\/title>/, '<title>Tour Phan Thiết 2N1Đ từ Đồng Nai: Mũi Né, Bàu Trắng</title>'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /thiếu cụm bắt buộc/);
  assert.match(r.stderr, /tiêu đề đã đổi so với mốc/);
});

test('G3 đổi tiêu đề nhưng vẫn giữ từ khóa vẫn bị chặn (chống thay tiêu đề hàng loạt chưa duyệt)', () => {
  const r = run(miniDist((d) => edit(d, PT, (h) => h.replace(/<title>[^<]*<\/title>/, '<title>Tour Phan Thiết 2 ngày 1 đêm giá rẻ</title>'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tiêu đề đã đổi so với mốc/);
  assert.doesNotMatch(r.stderr, /thiếu cụm bắt buộc/);
});

test('G4 trang thuê xe mất cụm "45 chỗ" trong tiêu đề bị chặn', () => {
  const r = run(miniDist((d) => edit(d, XE, (h) => h.replace(/<title>[^<]*<\/title>/, '<title>Thuê xe du lịch Đồng Nai | TodayTourist</title>'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /thiếu cụm "45 chỗ"/);
});

test('G5 noindex trên trang chủ lực bị chặn', () => {
  const r = run(miniDist((d) => edit(d, XE, (h) => h.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, follow">'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /robots = "noindex/);
});

test('G6 canonical trỏ sang trang khác bị chặn', () => {
  const r = run(miniDist((d) => edit(d, PT, (h) => h.replace(/(<link rel="canonical" href=")[^"]+/, '$1https://todaytourist.com/vi/tours/tour-phan-thiet-3n2d/'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /canonical =/);
});

test('G7 trang thật bị thay bằng trang chuyển hướng meta refresh (kiểu thuê xe 05/11) bị chặn', () => {
  const r = run(miniDist((d) => edit(d, XE, (h) => h.replace('<head>', '<head><meta http-equiv="refresh" content="0;url=/vi/">'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /trang chuyển hướng meta refresh/);
});

test('G8 trang chủ lực bị rút khỏi sitemap bị chặn', () => {
  const r = run(miniDist((d) => edit(d, 'sitemap.xml', (x) => x.replace('<loc>https://todaytourist.com/vi/tours/tour-phan-thiet-2n1d/</loc>', ''))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /không có trong sitemap/);
});

test('G9 thiếu H1 bị chặn', () => {
  const r = run(miniDist((d) => edit(d, PT, (h) => h.replace(/<h1(\s|>)/g, '<h2$1').replace(/<\/h1>/g, '</h2>'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /0 thẻ H1/);
});

test('G10 robots đổi khỏi mốc (index, follow → index, nofollow) bị chặn', () => {
  const r = run(miniDist((d) => edit(d, XE, (h) => h.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="index, nofollow">'))));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /robots đã đổi so với mốc/);
});
