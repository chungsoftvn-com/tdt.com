#!/usr/bin/env node
/**
 * seo-guard.mjs — chốt chặn SEO cho các trang bán hàng chủ lực (Tour + Thuê xe).
 *
 * Vì sao: điều tra 04/12/2026 cho thấy tiêu đề các trang tour bị viết lại hàng loạt nhiều lần
 * (26/10: 112 tiêu đề, 18/11: 100 tiêu đề), trong đó có lần bỏ cụm "2 ngày 1 đêm" khỏi trang
 * Tour Phan Thiết 2N1Đ, đúng lúc thứ hạng tụt. Script này chặn việc đó xảy ra âm thầm.
 *
 * Hiệu lực bảo vệ: đến 15/01/2027 (Anh Văn duyệt 04/12/2026). Lỗi → exit 1 → CI dừng trước bước deploy.
 *
 * Chạy SAU khi build (đọc .astro-dist):
 *   node scripts/seo-guard.mjs            → kiểm tra, thoát 1 nếu có lỗi
 *   node scripts/seo-guard.mjs --update   → ghi lại tiêu đề hiện tại làm mốc (chỉ khi đã được duyệt)
 *
 * Mỗi trang trong seo-guard.json được kiểm:
 *   1. Trang tồn tại, HTTP tĩnh là trang thật (không phải trang chuyển hướng meta refresh).
 *   2. Canonical trỏ về chính nó; không có noindex; có đúng 1 thẻ H1.
 *   3. Tiêu đề chứa ít nhất một cụm từ khóa bắt buộc (không phân biệt hoa thường).
 *   4. Tiêu đề và robots KHÔNG đổi so với mốc đã duyệt (chống thay tiêu đề hàng loạt).
 *   5. URL có trong sitemap.xml.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.SEO_GUARD_DIST ? path.resolve(process.env.SEO_GUARD_DIST) : path.join(ROOT, '.astro-dist');
const CFG = process.env.SEO_GUARD_CONFIG ? path.resolve(process.env.SEO_GUARD_CONFIG) : path.join(ROOT, 'seo-guard.json');
const SITE = 'https://todaytourist.com';
const update = process.argv.includes('--update');

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const norm = (s) => decode(s).toLowerCase().normalize('NFC').replace(/\s+/g, ' ');

const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'));
const sitemapFile = path.join(DIST, 'sitemap.xml');
const sitemap = fs.existsSync(sitemapFile) ? fs.readFileSync(sitemapFile, 'utf8') : '';
const errors = [];
let checked = 0;

for (const page of cfg.pages) {
  const file = path.join(DIST, page.path, 'index.html');
  const err = (msg) => errors.push(`${page.path}: ${msg}`);
  if (!fs.existsSync(file)) { err('không có trang trong bản build'); continue; }
  const html = fs.readFileSync(file, 'utf8');
  checked++;
  if (/<meta[^>]+http-equiv=["']refresh/i.test(html)) err('là trang chuyển hướng meta refresh, không phải trang thật');
  const title = decode((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || '');
  const canonical = (html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i) || [])[1] || '';
  const robots = (html.match(/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']+)/i) || [])[1] || '';
  const h1 = (html.match(/<h1[\s>]/gi) || []).length;
  if (canonical !== SITE + page.path) err(`canonical = "${canonical}", cần "${SITE + page.path}"`);
  if (/noindex/i.test(robots)) err(`robots = "${robots}"`);
  if (h1 !== 1) err(`có ${h1} thẻ H1 (cần đúng 1)`);
  if (!page.must.some((m) => norm(title).includes(norm(m)))) err(`tiêu đề "${title}" thiếu cụm bắt buộc: ${page.must.join(' | ')}`);
  for (const m of page.all || []) if (!norm(title).includes(norm(m))) err(`tiêu đề "${title}" thiếu cụm "${m}"`);
  if (sitemap && !sitemap.includes(`<loc>${SITE + page.path}</loc>`)) err('không có trong sitemap.xml');
  const inSitemap = sitemap.includes(`<loc>${SITE + page.path}</loc>`);
  if (update) Object.assign(page, { title, canonical, robots, sitemap: inSitemap });
  else {
    if (page.title !== undefined && page.title !== title) err(`tiêu đề đã đổi so với mốc đã duyệt:\n      mốc : "${page.title}"\n      mới : "${title}"`);
    if (page.robots !== undefined && page.robots !== robots) err(`robots đã đổi so với mốc: "${page.robots}" → "${robots}"`);
  }
}

if (!sitemap) errors.push('không tìm thấy .astro-dist/sitemap.xml');
if (update) {
  fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2) + '\n');
  console.log(`[seo-guard] đã cập nhật mốc tiêu đề cho ${checked} trang`);
}
if (errors.length) {
  console.error(`[seo-guard] ${errors.length} lỗi trên ${checked}/${cfg.pages.length} trang:\n  - ` + errors.join('\n  - '));
  process.exit(1);
}
console.log(`[seo-guard] OK – ${checked}/${cfg.pages.length} trang chủ lực đạt`);
