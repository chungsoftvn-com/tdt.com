// V307-C14-B: nút liên hệ trên trang khách đoàn/tour Tết.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const DIST = join(ROOT, 'site/.astro-dist');

test('BaseLayout bật thanh Zalo + Hotline cho Team Building, Gala, Tour học sinh, trang gom tour và bài tin', () => {
  const base = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/BaseLayout.astro'), 'utf8');
  for (const p of ['/vi/to-chuc-team-building/', '/vi/to-chuc-gala-dinner/', '/vi/tour-hoc-sinh/']) assert.ok(base.includes(`'${p}'`), p);
  assert.match(base, /DEST_PAGES\.map/);
  const news = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/NewsDetailPage.astro'), 'utf8');
  assert.match(news, /mobileContactBar=\{!String\(item\.category \|\| ''\)\.startsWith\('Vé máy bay'\)\}/);
});

const built = (p) => join(DIST, p.replace(/^\//, ''), 'index.html');
const hasBuild = existsSync(built('/vi/to-chuc-team-building/'));

test('bản dựng: thanh đáy + nút đầu trang đúng thứ tự Zalo trước Hotline', { skip: !hasBuild && 'chưa build' }, () => {
  const pages = ['/vi/to-chuc-team-building/', '/vi/to-chuc-gala-dinner/', '/vi/tour-hoc-sinh/', '/vi/tour-tet-2027/',
    '/vi/tour-mien-tay/', '/vi/tin-tuc/tour-mien-tay-cho-cong-ty/',
    '/vi/tin-tuc/team-building-bai-bien-chon-khong-gian-va-lich-cho-doanh-nghiep/', '/vi/tours/tour-tet-2027-da-lat-3n2d/'];
  for (const p of pages) {
    const html = readFileSync(built(p), 'utf8');
    const bar = html.slice(html.indexOf('<nav aria-label="Tư vấn tour"'));
    assert.ok(html.includes('<nav aria-label="Tư vấn tour"'), `${p}: thiếu thanh đáy`);
    assert.ok(bar.indexOf('zalo.me/0902898726') < bar.indexOf('tel:0913787647'), `${p}: Zalo phải đứng trước Hotline`);
  }
  for (const p of ['/vi/to-chuc-team-building/', '/vi/to-chuc-gala-dinner/', '/vi/tour-hoc-sinh/']) {
    const html = readFileSync(built(p), 'utf8');
    const heroZalo = html.indexOf('data-cta="hero"');
    assert.ok(heroZalo > 0 && heroZalo < html.indexOf('<h2'), `${p}: thiếu nút liên hệ ở đầu trang`);
  }
  // Không đổi: trang thuê xe giữ thanh 3 nút riêng, bài Vé máy bay không có thanh tour, form đặt tour không có thanh.
  for (const p of ['/vi/cho-thue-xe/', '/vi/dat-tour/', '/vi/contact/', '/vi/tin-tuc/ba-bau-di-may-bay-quy-dinh-giay-to/']) {
    assert.ok(!readFileSync(built(p), 'utf8').includes('<nav aria-label="Tư vấn tour"'), `${p}: không được thêm thanh đáy`);
  }
});
