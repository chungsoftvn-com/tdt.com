// V307-C15: form báo giá doanh nghiệp ngắn trên trang Team Building, Gala, Tour học sinh (Booking v1 qua LeadForm).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const DIST = join(ROOT, 'site/.astro-dist');
const built = (p) => join(DIST, p.replace(/^\//, ''), 'index.html');
const hasBuild = existsSync(built('/vi/to-chuc-team-building/'));

test('LeadForm ghi Tên đơn vị và Thời gian dự kiến vào ghi chú; form cũ không đổi nội dung gửi', () => {
  const src = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/landing/LeadForm.astro'), 'utf8');
  assert.match(src, /v\('company'\) \? `Đơn vị: \$\{v\('company'\)\}` : ''/);
  assert.match(src, /v\('time_hint'\) \? `Thời gian dự kiến: \$\{v\('time_hint'\)\}` : ''/);
  assert.match(src, /\]\.filter\(Boolean\)\.join\('\\n'\)/);
  // Không thêm trường mới vào payload Booking v1.
  assert.doesNotMatch(src, /company:|time_hint:/);
});

test('bản dựng: 3 trang doanh nghiệp có form ngắn, trang thuê xe giữ form cũ', { skip: !hasBuild && 'chưa build' }, () => {
  const own = { '/vi/to-chuc-team-building/': 'team-building', '/vi/to-chuc-gala-dinner/': 'gala-dinner', '/vi/tour-hoc-sinh/': 'tour-hoc-sinh' };
  for (const [p, need] of Object.entries(own)) {
    const html = readFileSync(built(p), 'utf8');
    const form = html.slice(html.indexOf('data-service="doanh-nghiep"'));
    assert.ok(html.includes('id="bao-gia-doanh-nghiep"'), `${p}: thiếu khối form`);
    assert.ok(form.includes('name="company"') && form.includes('name="time_hint"') && form.includes('name="people"'), `${p}: thiếu ô`);
    assert.ok(!form.slice(0, form.indexOf('</form>')).includes('name="date_from"'), `${p}: không dùng ô ngày`);
    const firstOpt = form.match(/<option value="([^"]+)"/);
    assert.equal(firstOpt && firstOpt[1], need, `${p}: nhu cầu của trang phải đứng đầu`);
    assert.ok(html.includes('href="#bao-gia-doanh-nghiep"'), `${p}: thiếu nút đầu trang tới form`);
  }
  const xe = readFileSync(built('/vi/cho-thue-xe/'), 'utf8');
  assert.ok(xe.includes('data-service="thue-xe"') && xe.includes('name="date_from"') && xe.includes('name="pickup"'));
  assert.ok(!xe.includes('name="company"') && !xe.includes('name="time_hint"'));
});

test('V308-B: khóa gửi lặp trước bước await đầu tiên', () => {
  const src = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/landing/LeadForm.astro'), 'utf8');
  const h = src.slice(src.indexOf("form.addEventListener('submit'"));
  const lock = h.indexOf('inFlight = true');
  const firstAwait = h.indexOf('await ');
  assert.ok(lock > 0 && lock < firstAwait, 'inFlight phải bật trước await đầu tiên');
  const doneBranch = h.slice(h.indexOf('Yêu cầu này đã được gửi'), h.indexOf('Yêu cầu này đã được gửi') + 300);
  assert.match(doneBranch, /inFlight = false;\s*return;/, 'nhánh đã gửi phải mở khóa');
});

test('V308-B4: tiêu đề form doanh nghiệp không phải thẻ tiêu đề; form thuê xe giữ H2', { skip: !existsSync(built('/vi/to-chuc-team-building/')) && 'chưa build' }, () => {
  for (const p of ['/vi/to-chuc-team-building/', '/vi/to-chuc-gala-dinner/', '/vi/tour-hoc-sinh/']) {
    const html = readFileSync(built(p), 'utf8');
    const sec = html.slice(html.indexOf('id="bao-gia-doanh-nghiep"'));
    const form = sec.slice(0, sec.indexOf('</form>'));
    assert.ok(form.includes('Nhận báo giá cho doanh nghiệp'), `${p}: thiếu tiêu đề form`);
    assert.ok(!/<h[1-6][\s>]/.test(form), `${p}: khối form không được có thẻ tiêu đề`);
  }
  const xe = readFileSync(built('/vi/cho-thue-xe/'), 'utf8');
  const xf = xe.slice(xe.lastIndexOf('<h2', xe.indexOf('data-service="thue-xe"')));
  assert.ok(xf.startsWith('<h2'), 'form thuê xe giữ tiêu đề H2');
});

test('22/12: mã chống trùng gồm nội dung khách nhập; tính mã lỗi không khóa form', () => {
  const src = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/landing/LeadForm.astro'), 'utf8');
  const call = src.slice(src.indexOf('fp = await fingerprint(['), src.indexOf(']);', src.indexOf('fp = await fingerprint([')));
  for (const k of ["v('company')", "v('time_hint')", "v('people')", "v('pickup')", "v('route')", "v('note')", 'location.pathname', 'phoneDigits']) assert.ok(call.includes(k), `thiếu ${k} trong mã chống trùng`);
  assert.match(src, /try \{\s*fp = await fingerprint\([\s\S]*?\} catch \{\s*fp = /, 'phải bắt lỗi khi tính mã');
});

test('V313-E: form không tự gửi GET; chặn lưu trữ không làm dừng script', () => {
  const src = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/landing/LeadForm.astro'), 'utf8');
  // Tự gửi (script chưa chạy) không được đưa họ tên/SĐT lên URL.
  assert.match(src, /class="lead-form[^"]*"\s+method="post"/);
  // Nút gửi khóa sẵn, chỉ mở sau khi gắn xử lý gửi.
  assert.match(src, /<button type="submit" disabled class="lead-submit/);
  assert.match(src, /btn\.disabled = false;\s+form\.dataset\.ready = '1';/);
  // Không chạm thẳng localStorage/sessionStorage ngoài hàm bọc try.
  const outside = src.replace(/const storageOf[\s\S]*?\n  \};/, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(outside, /\b(localStorage|sessionStorage)\b(?!')/);
  assert.match(src, /try \{ captureAttribution\(\); \} catch/);
  // Dòng dự phòng Zalo trước Hotline.
  const fb = src.slice(src.indexOf('class="lead-fallback'), src.indexOf('class="lead-msg'));
  assert.ok(fb.indexOf('nhắn Zalo') > -1 && fb.indexOf('nhắn Zalo') < fb.indexOf('Hotline'));
});

test('V313-E bản dựng: 4 trang có form khóa nút sẵn, method post, có dòng Zalo/Hotline dự phòng', { skip: !hasBuild && 'chưa build' }, () => {
  for (const p of ['/vi/to-chuc-team-building/', '/vi/to-chuc-gala-dinner/', '/vi/tour-hoc-sinh/', '/vi/cho-thue-xe/']) {
    const html = readFileSync(built(p), 'utf8');
    const i = html.indexOf('<form class="lead-form');
    assert.ok(i > -1, `${p}: thiếu form`);
    const form = html.slice(i, html.indexOf('</form>', i));
    assert.match(form.slice(0, 200), /method="post"/, `${p}: form phải là post`);
    assert.match(form, /<button type="submit" disabled/, `${p}: nút gửi phải khóa sẵn`);
    assert.match(form, /lead-fallback hidden[\s\S]*0902 898 726[\s\S]*Hotline: 0913 787 647/, `${p}: thiếu dòng dự phòng`);
    assert.ok(html.includes('.lead-fallback{display:block!important}'), `${p}: thiếu dự phòng khi tắt JS`);
  }
});
