// V316-G: form /vi/dat-tour/ không chờ vô hạn khi máy chủ không phản hồi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const src = readFileSync(join(ROOT, 'layouts/layout2_datviet/components/BookTourPage.astro'), 'utf8');

test('V316-G: giới hạn chờ 15 giây, hủy yêu cầu, báo kèm Zalo trước Hotline', () => {
  assert.match(src, /const TIMEOUT_MS = 15000;/);
  assert.match(src, /Promise\.race\(\[fetch\(URL,/);
  assert.match(src, /Promise\.race\(\[res\.json\(\)\.catch\(\(\) => \(\{\}\)\), timeout\]\)/);
  assert.match(src, /signal: ctrl\?\.signal/);
  assert.match(src, /finally \{\s+clearTimeout\(timer\);\s+inFlight = false;/);
  const m = src.match(/timedOut\s+\? '([^']+)'/);
  assert.ok(m, 'thiếu câu báo hết giờ');
  assert.ok(m[1].includes('Thông tin vẫn còn trong biểu mẫu'));
  assert.ok(m[1].indexOf('Zalo TodayTourist 0902 898 726') > -1 && m[1].indexOf('Zalo') < m[1].indexOf('Hotline: 0913 787 647'));
  // Thành công vẫn chỉ xóa form ở nhánh ok; dữ liệu không bị xóa khi lỗi/hết giờ.
  assert.equal((src.match(/form\.reset\(\)/g) || []).length, 1);
});
