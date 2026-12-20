// V307-C14-B / C15: nội dung tiếng Việt và giao diện không dùng từ cấm "đời mới".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'images') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.json')) out.push(p);
  }
  return out;
}

test('nội dung tiếng Việt và trang Giới thiệu không dùng từ cấm "đời mới"', () => {
  const files = [...walk(join(ROOT, 'content/vi')), join(ROOT, 'layouts/layout2_datviet/components/AboutPage.astro')];
  const hits = files.filter((f) => /đời mới/i.test(readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
});
