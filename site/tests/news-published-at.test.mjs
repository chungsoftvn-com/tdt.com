import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isVisible } from '../src/lib/content.js';

// Bài Tin tức công khai phải có ngày đăng thực tế (ngày được duyệt và đưa lên web, giờ Việt Nam).
// Bài nháp chưa phát hành dùng cờ có sẵn `hidden: true`: được để trống ngày đăng,
// và không xuất hiện ở website (danh sách, trang chi tiết, sitemap) vì getNews() lọc qua isVisible().
// Khi phát hành: điền ngày thực tế, đổi `hidden` thành false, rồi chạy lại test.
const root = new URL('../../content/vi/', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

function todayVN() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const articles = () => read('news.json').order.map((slug) => ({ slug, ...read(`news/${slug}.json`) }));

test('ngày đăng Tin tức: bài công khai có ngày thực tế; bài nháp (hidden) được để trống và không công khai', () => {
  const today = todayVN();
  const missing = [];
  const future = [];
  const badDraftDate = [];
  const leakedDraft = [];
  for (const a of articles()) {
    if (a.hidden === true) {
      if (a.published_at && !isRealDate(a.published_at)) badDraftDate.push(`${a.slug} (${a.published_at})`);
      if (isVisible(a)) leakedDraft.push(a.slug);
      continue;
    }
    if (!isRealDate(a.published_at)) missing.push(a.slug);
    else if (a.published_at > today) future.push(`${a.slug} (${a.published_at})`);
  }
  assert.deepEqual(missing, [], `Bài công khai chưa có ngày đăng thực tế (điền ngày thật hoặc để hidden: true): ${missing.join(', ')}`);
  assert.deepEqual(future, [], `Bài công khai có ngày đăng ở tương lai: ${future.join(', ')}`);
  assert.deepEqual(badDraftDate, [], `Bài nháp có ngày đăng sai định dạng: ${badDraftDate.join(', ')}`);
  assert.deepEqual(leakedDraft, [], `Bài nháp vẫn hiện trên website: ${leakedDraft.join(', ')}`);
});
