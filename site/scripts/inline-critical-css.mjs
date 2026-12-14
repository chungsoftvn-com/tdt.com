/**
 * Nhúng CSS vào HTML cho NHÓM TRANG BÁN HÀNG chính (trang chủ, /vi/tours/**, /vi/cho-thue-xe/)
 * để bỏ CSS chặn hiển thị trên điện thoại (cải thiện FCP/LCP).
 * Không dùng build.inlineStylesheets:'always' của Astro: nhúng vào toàn bộ ~3.600 trang
 * làm site tăng khoảng 215 MB, vượt giới hạn 1 GB của GitHub Pages.
 * Chạy SAU `astro build`.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../.astro-dist/', import.meta.url));
const walk = (dir) =>
  !existsSync(dir)
    ? []
    : readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name === 'index.html' ? [join(dir, e.name)] : [],
      );

const pages = [join(dist, 'vi/index.html'), join(dist, 'vi/cho-thue-xe/index.html'), ...walk(join(dist, 'vi/tours'))];
const cache = new Map();
const css = (href) => {
  if (!cache.has(href)) cache.set(href, readFileSync(join(dist, href), 'utf8').replace(/<\/style/gi, '<\\/style'));
  return cache.get(href);
};

let changed = 0;
for (const file of pages) {
  if (!existsSync(file)) throw new Error(`[inline-css] thiếu trang: ${file}`);
  const html = readFileSync(file, 'utf8');
  const out = html.replace(
    /<link rel="stylesheet" href="(\/_astro\/[^"]+\.css)"\s*\/?>/g,
    (_, href) => `<style>${css(href)}</style>`,
  );
  if (out !== html) {
    writeFileSync(file, out);
    changed += 1;
  }
}
if (!changed) throw new Error('[inline-css] không nhúng được trang nào – kiểm tra lại đầu ra của Astro.');
console.log(`[inline-css] đã nhúng CSS cho ${changed} trang.`);
