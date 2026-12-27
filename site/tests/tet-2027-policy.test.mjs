import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../content/vi');
const policy = JSON.parse(fs.readFileSync(path.join(dir, 'tet-2027-policy.json'), 'utf8'));
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

test('12 tour Tết 2027 dùng chung chính sách cọc, đổi/hủy', () => {
  assert.equal(policy.slugs.length, 12);
  for (const slug of policy.slugs) {
    const raw = read(`tours/${slug}.json`);
    const t = JSON.parse(raw);
    assert.ok(raw.includes(policy.deposit_item), `${slug}: thiếu dòng đặt cọc chuẩn`);
    for (const it of policy.policy_items) assert.ok(raw.includes(it), `${slug}: thiếu mục đổi/hủy`);
    assert.equal(t.content.filter((b) => b.type === 'h3' && b.text === policy.policy_heading).length, 1, `${slug}: khối đổi/hủy lặp`);
    assert.ok(!/đời mới/.test(raw), `${slug}: còn cụm "đời mới"`);
    assert.ok(!/trực tiếp cho HDV/.test(raw), `${slug}: còn thanh toán trực tiếp cho HDV`);
  }
});

test('Hub Tour Tết có chính sách chuẩn, không công bố tình trạng chỗ', () => {
  const raw = read('tour-tet-2027.json');
  assert.ok(raw.includes(policy.deposit_item));
  for (const it of policy.policy_items) assert.ok(raw.includes(it));
  assert.ok(!/đời mới|kín chỗ|chỗ trống|giữ chỗ|tình trạng chỗ/i.test(raw));
});

test('Côn Đảo và Bảo Lộc: trẻ em 75%', () => {
  for (const slug of Object.keys(policy.child_pct_override)) {
    const raw = read(`tours/${slug}.json`);
    assert.ok(raw.includes('tuổi – 75%'), `${slug}: thiếu 75%`);
    assert.ok(!raw.includes('tuổi – 80%') && !raw.includes('mua 80%'), `${slug}: còn 80%`);
  }
});

test('Mốc hủy theo giờ: liên tục, không chồng lấn, không khoảng trống', () => {
  const tiers = [...policy.cancel_tiers].sort((a, b) => b.min_hours - a.min_hours);
  assert.equal(tiers.at(-1).min_hours, 0, 'phải phủ đến 0 giờ');
  assert.equal(tiers[0].max_hours, null, 'mốc cao nhất không giới hạn trên');
  for (let i = 1; i < tiers.length; i++) {
    assert.equal(tiers[i].max_hours, tiers[i - 1].min_hours, `khoảng trống/chồng lấn tại ${tiers[i].min_hours} giờ`);
  }
  assert.deepEqual(tiers.map((t) => t.min_hours), [240, 96, 48, 24, 0]);
  assert.deepEqual(tiers.map((t) => t.pct), [30, 50, 70, 70, 100]);
  // Mốc đổi ngày khớp mốc hủy: 10 ngày = 240 giờ, 20 ngày = 480 giờ
  assert.equal(policy.change_date_fee_hours, tiers[0].min_hours);
  assert.equal(policy.change_date_free_hours, 2 * policy.change_date_fee_hours);
  // Câu chữ "Hủy tour" sinh đúng từ dữ liệu mốc
  const expected = '<strong>Hủy tour:</strong> ' + policy.cancel_tiers.map((t) => `${t.label} – ${t.pct}%`).join('; ') + '.';
  assert.ok(policy.policy_items.includes(expected));
  const text = policy.policy_items.join(' ');
  for (const k of ['từ 20 ngày trở lên', 'từ 10 đến dưới 20 ngày', 'dưới 10 ngày', 'quá 30 phút', 'vé máy bay đã xuất', '1 ngày = 24 giờ']) {
    assert.ok(text.includes(k), `thiếu: ${k}`);
  }
  assert.ok(!/\d+–\d+ ngày|trước 10 ngày/.test(text), 'còn cách ghi mốc theo ngày cũ');
});

test('HTML nguồn của 12 tour và Hub giống hệt nhau về khối chính sách', () => {
  const blocks = (f) => {
    const d = JSON.parse(read(f));
    const i = d.content.findIndex((b) => b.text === policy.policy_heading || b.text === policy.hub.policy_h2);
    return JSON.stringify(d.content[i + 1].items.filter((x) => policy.policy_items.includes(x)));
  };
  const ref = blocks('tour-tet-2027.json');
  for (const slug of policy.slugs) assert.equal(blocks(`tours/${slug}.json`), ref, slug);
});

test('Giá thấp nhất luôn ghi "từ" ở dòng giá tham khảo', () => {
  const files = [...policy.slugs.map((s) => `tours/${s}.json`), 'tour-tet-2027.json'];
  for (const f of files) {
    assert.ok(!/[Gg]iá tham khảo:?(<\/strong>)? \d/.test(read(f)), `${f}: "giá tham khảo" thiếu chữ từ`);
  }
});

test('Câu liên hệ thống nhất, không còn "xác nhận chỗ"/"kiểm tra chỗ"', () => {
  const files = ['tour-tet-2027.json', ...policy.slugs.map((s) => `tours/${s}.json`)];
  for (const f of files) {
    const raw = read(f);
    assert.ok(!/xác nhận chỗ|kiểm tra chỗ|còn chỗ|giữ chỗ/i.test(raw), `${f}: còn câu nói về chỗ`);
    assert.ok(raw.includes(policy.contact_sentence), `${f}: thiếu câu liên hệ chuẩn`);
    assert.ok(raw.includes('0902 898 726') && raw.includes('0913 787 647'), `${f}: thiếu Zalo/Hotline`);
  }
  const comp = fs.readFileSync(path.join(dir, '../../site/src/features/contact/BookingContact.astro'), 'utf8');
  assert.ok(/tet\s*\?/.test(comp), 'BookingContact thiếu nhánh Tết');
});
