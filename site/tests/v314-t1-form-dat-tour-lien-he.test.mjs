// V314-T1: form /vi/dat-tour/ và /vi/contact/ không tự gửi GET (lộ họ tên/SĐT trên URL) khi script chưa chạy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const C = join(ROOT, 'layouts/layout2_datviet/components');
const DIST = join(ROOT, 'site/.astro-dist');
const built = (p) => join(DIST, p.replace(/^\//, ''), 'index.html');

test('V314-T1 mã nguồn: form post, nút khóa sẵn, mở khi gắn xử lý, có dòng dự phòng', () => {
  const book = readFileSync(join(C, 'BookTourPage.astro'), 'utf8');
  assert.match(book, /<form id="booking-form" method="post"/);
  assert.match(book, /<button type="submit" disabled aria-describedby="booking-privacy-note"/);
  assert.match(book, /btn\.disabled = false;\s+form\.dataset\.ready = '1';/);
  assert.match(book, /if \(inFlight\) return;/);
  assert.match(book, /try \{\s+new IntersectionObserver/);
  const contact = readFileSync(join(C, 'ContactPage.astro'), 'utf8');
  assert.match(contact, /<form data-contact-form method="post"/);
  assert.match(contact, /type="submit"\s+disabled/);
  assert.match(contact, /form\.dataset\.ready = '1';/);
  for (const src of [book, contact]) {
    const fb = src.slice(src.indexOf('-fallback hidden'), src.indexOf('</p>', src.indexOf('-fallback hidden')));
    assert.ok(fb.indexOf('nhắn Zalo') > -1 && fb.indexOf('nhắn Zalo') < fb.indexOf('Hotline: 0913 787 647'), 'Zalo đứng trước Hotline');
  }
});

test('V314-T1 bản dựng: 2 trang có form post, nút khóa sẵn, dòng dự phòng và dự phòng khi tắt JS', { skip: !existsSync(built('/vi/dat-tour/')) && 'chưa build' }, () => {
  for (const [p, open] of [['/vi/dat-tour/', '<form id="booking-form"'], ['/vi/contact/', '<form data-contact-form']]) {
    const html = readFileSync(built(p), 'utf8');
    const i = html.indexOf(open);
    assert.ok(i > -1, `${p}: thiếu form`);
    const form = html.slice(i, html.indexOf('</form>', i));
    assert.match(form.slice(0, 120), /method="post"/, `${p}: form phải là post`);
    assert.match(form, /<button type="submit" disabled/, `${p}: nút gửi phải khóa sẵn`);
    assert.match(form, /-fallback hidden[\s\S]*0902 898 726[\s\S]*Hotline: 0913 787 647/, `${p}: thiếu dòng dự phòng`);
    assert.match(html, /-fallback\{display:block!important\}/, `${p}: thiếu dự phòng khi tắt JS`);
  }
});
