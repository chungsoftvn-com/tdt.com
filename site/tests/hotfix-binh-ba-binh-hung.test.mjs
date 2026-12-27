// Hotfix V300 (19/12/2026): tuân thủ yêu cầu của Sở VHTTDL Khánh Hòa (04/06/2026) không tổ chức,
// quảng bá tour đến đảo Bình Ba, Hòn Chút (Bình Hưng), Mũi Hời.
// Kiểm: tour, bài A1 và ý kiến khách hàng Bình Hưng 07/2026 bị ẩn (vẫn giữ file), chuyển hướng
// trỏ về trang thật, không tạo chuỗi chuyển hướng.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repo = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = (p) => JSON.parse(readFileSync(repo(p), 'utf8'));

const TOURS = [
  'tour-binh-ba-nha-trang-3n3d',
  'tour-dao-binh-ba-2n2d',
  'tour-dao-binh-ba-ninh-chu-2n2d',
  'tour-dao-binh-ba-ninh-chu-3n2d',
  'tour-dao-binh-hung-2n2d',
  'tour-dao-binh-hung-ninh-chu-2n2d',
  'tour-dao-binh-hung-ninh-chu-3n2d',
];
const NEWS_A1 = ['tour-binh-hung', 'tour-binh-hung-2-ngay-2-dem', 'tour-binh-hung-3-ngay-2-dem', 'bai-kinh-binh-hung'];
const REVIEW = 'hanh-trinh-binh-hung-2n2d-07-26';
// Đích chung: trang khu vực Nam Trung Bộ (không quảng bá Bình Ba/Bình Hưng, không thuộc 2 trang tổng đang khóa).
const REGION = '/vi/tours/khu-vuc/nam-trung-bo/';

test('7 tour Bình Ba/Bình Hưng đều ẩn nhưng file vẫn còn', () => {
  for (const s of TOURS) {
    const f = `content/vi/tours/${s}.json`;
    assert.ok(existsSync(repo(f)), `${f} phải còn`);
    assert.equal(json(f).hidden, true, `${s} phải hidden`);
  }
});

test('4 bài A1 Bình Hưng ẩn nhưng file vẫn còn', () => {
  for (const s of NEWS_A1) {
    const f = `content/vi/news/${s}.json`;
    assert.ok(existsSync(repo(f)), `${f} phải còn`);
    assert.equal(json(f).hidden, true, `${s} phải hidden`);
  }
});

test('ý kiến khách hàng Bình Hưng 07/2026 ẩn khỏi website, nội dung lịch sử giữ nguyên', () => {
  const t = json('content/vi/testimonials.json');
  const item = t.items[REVIEW];
  assert.ok(item, 'mục phải còn trong file');
  assert.equal(item.hidden, true);
  assert.match(item.feeling, /Bình Hưng/);
  assert.ok(t.order.includes(REVIEW), 'giữ thứ tự cũ để bật lại được');
  assert.ok(Object.values(t.items).filter((x) => x.hidden !== true).length > 0, 'các ý kiến khác vẫn hiện');
  // content.js không chạy được ngoài Astro (import.meta.env), nên kiểm mã: getTestimonials phải lọc isVisible.
  const src = readFileSync(repo('site/src/lib/content.js'), 'utf8');
  const fn = src.slice(src.indexOf('export function getTestimonials'), src.indexOf('export function getTestimonial('));
  assert.match(fn, /\.filter\(\(x\) => isVisible\(x\)\)/);
});

test('chuyển hướng: trỏ về trang khu vực Nam Trung Bộ, không chuỗi, không về 2 trang tổng Ninh Chữ/Nha Trang', () => {
  const map = json('site/legacy-redirects.json');
  const expect = {};
  for (const s of TOURS) {
    const target = REGION;
    expect[`/vi/tours/${s}/`] = target;
    expect[`/tours/${s}/`] = target;
  }
  for (const s of NEWS_A1) {
    expect[`/vi/tin-tuc/${s}/`] = REGION;
    expect[`/tin-tuc/${s}/`] = REGION;
  }
  expect[`/vi/y-kien-khach-hang/${REVIEW}/`] = REGION;
  expect[`/y-kien-khach-hang/${REVIEW}/`] = REGION;
  expect[`/vi/tin-tuc/${REVIEW}/`] = REGION;
  for (const [from, to] of Object.entries(expect)) assert.equal(map[from], to, from);
  for (const [from, to] of Object.entries(map)) {
    if (from.startsWith('_')) continue;
    if (/binh-(ba|hung)/.test(from)) assert.ok(!['/vi/tour-ninh-chu/', '/vi/tour-nha-trang/'].includes(to), `${from} không được về trang tổng đang khóa`);
    assert.ok(!(to in map), `chuỗi chuyển hướng: ${from} -> ${to}`);
  }
});
