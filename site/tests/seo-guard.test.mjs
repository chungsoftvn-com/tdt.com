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

// ---------- Cập nhật baseline có kiểm soát (--approve-title) ----------
import crypto from 'node:crypto';
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const NEW_PT = 'Tour Phan Thiết 2 ngày 1 đêm từ Biên Hòa, Đồng Nai – Mũi Né, Bàu Trắng';
const setTitle = (t) => (h) => h.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`);
function tmpCfg() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-guard-cfg-'));
  const f = path.join(dir, 'seo-guard.json');
  fs.copyFileSync(path.join(ROOT, 'seo-guard.json'), f);
  return f;
}
const runArgs = (dir, cfg, args) => spawnSync(process.execPath, ['scripts/seo-guard.mjs', ...args], { cwd: ROOT, env: { ...process.env, SEO_GUARD_DIST: dir, SEO_GUARD_CONFIG: cfg }, encoding: 'utf8' });
const leftovers = (cfg) => fs.readdirSync(path.dirname(cfg)).filter((n) => n.includes('.tmp-'));

test('U1 duyệt title 1 URL → exit 0, CHỈ title của URL đó đổi; canonical/robots/sitemap và 15 trang còn lại giữ nguyên; build sau đó đạt', () => {
  const cfg = tmpCfg(); const before = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  const dir = miniDist((d) => edit(d, PT, setTitle(NEW_PT)));
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 0, r.stderr);
  const after = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  const i = before.pages.findIndex((p) => p.path === '/vi/tours/tour-phan-thiet-2n1d/');
  assert.equal(after.pages[i].title, NEW_PT);
  const expected = structuredClone(before); expected.pages[i].title = NEW_PT;
  assert.deepEqual(after, expected); // không trường nào khác đổi
  assert.deepEqual(leftovers(cfg), []);
  assert.equal(runArgs(dir, cfg, []).status, 0); // guard thường đạt với baseline mới
});

test('U2 duyệt 1 URL nhưng URL khác cũng đổi title (chưa duyệt) → exit 1, baseline giữ nguyên SHA-256', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const dir = miniDist((d) => { edit(d, PT, setTitle(NEW_PT)); edit(d, '/vi/tours/tour-vung-tau-1-ngay/index.html', setTitle('Tour Vũng Tàu 1 ngày giá rẻ')); });
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 1); assert.match(r.stderr, /KHÔNG ghi baseline/);
  assert.equal(sha(cfg), h0); assert.deepEqual(leftovers(cfg), []);
});

test('U3 title được duyệt nhưng mất cụm bắt buộc ("2N1Đ") → exit 1, SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const dir = miniDist((d) => edit(d, PT, setTitle('Tour Phan Thiết 2N1Đ từ Đồng Nai: Mũi Né, Bàu Trắng')));
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 1); assert.match(r.stderr, /thiếu cụm bắt buộc/);
  assert.equal(sha(cfg), h0);
});

test('U4 bản build có lỗi ở trang khác (noindex) → exit 1, SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const dir = miniDist((d) => { edit(d, PT, setTitle(NEW_PT)); edit(d, XE, (h) => h.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, follow">')); });
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 1); assert.equal(sha(cfg), h0);
});

test('U5 robots của chính URL được duyệt bị đổi → không thể "duyệt" robots qua --approve-title: exit 1, SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const dir = miniDist((d) => edit(d, PT, (h) => setTitle(NEW_PT)(h).replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="index, nofollow">')));
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 1); assert.match(r.stderr, /robots đã đổi so với mốc/);
  assert.equal(sha(cfg), h0);
});

test('U6 URL không có trong danh sách 16 trang → exit 1, SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const r = runArgs(miniDist(), cfg, ['--approve-title', '/vi/tours/tour-khong-ton-tai/']);
  assert.equal(r.status, 1); assert.match(r.stderr, /không có trong seo-guard.json/);
  assert.equal(sha(cfg), h0);
});

test('U7 duyệt URL mà title không đổi → exit 1 (không có gì để duyệt), SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const r = runArgs(miniDist(), cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/']);
  assert.equal(r.status, 1); assert.match(r.stderr, /không có gì để duyệt/);
  assert.equal(sha(cfg), h0);
});

test('U8 --update kiểu cũ bị từ chối (exit 2), SHA không đổi', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const r = runArgs(miniDist((d) => edit(d, PT, setTitle(NEW_PT))), cfg, ['--update']);
  assert.equal(r.status, 2); assert.match(r.stderr, /--update đã bị bỏ/);
  assert.equal(sha(cfg), h0);
});

test('U9 ghi nguyên tử: sự cố khi đang ghi dở file tạm → exit 1, baseline giữ nguyên SHA-256, không còn file tạm', () => {
  const cfg = tmpCfg(); const h0 = sha(cfg);
  const dir = miniDist((d) => edit(d, PT, setTitle(NEW_PT)));
  const r = spawnSync(process.execPath, ['scripts/seo-guard.mjs', '--approve-title', '/vi/tours/tour-phan-thiet-2n1d/'], { cwd: ROOT, env: { ...process.env, SEO_GUARD_DIST: dir, SEO_GUARD_CONFIG: cfg, SEO_GUARD_TEST_FAIL_WRITE: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /ghi baseline thất bại/);
  assert.equal(sha(cfg), h0);
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(cfg, 'utf8')));
  assert.deepEqual(leftovers(cfg), []);
});

test('U10 duyệt 2 URL cùng lúc → chỉ 2 title đó đổi', () => {
  const cfg = tmpCfg(); const before = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  const VT = 'Tour Vũng Tàu 1 ngày từ Biên Hòa, Đồng Nai, TP.HCM';
  const dir = miniDist((d) => { edit(d, PT, setTitle(NEW_PT)); edit(d, '/vi/tours/tour-vung-tau-1-ngay/index.html', setTitle(VT)); });
  const r = runArgs(dir, cfg, ['--approve-title', '/vi/tours/tour-phan-thiet-2n1d/', '--approve-title', '/vi/tours/tour-vung-tau-1-ngay/']);
  assert.equal(r.status, 0, r.stderr);
  const expected = structuredClone(before);
  expected.pages.find((p) => p.path === '/vi/tours/tour-phan-thiet-2n1d/').title = NEW_PT;
  expected.pages.find((p) => p.path === '/vi/tours/tour-vung-tau-1-ngay/').title = VT;
  assert.deepEqual(JSON.parse(fs.readFileSync(cfg, 'utf8')), expected);
});
