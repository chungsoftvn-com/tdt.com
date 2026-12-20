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
