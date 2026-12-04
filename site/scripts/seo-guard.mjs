#!/usr/bin/env node
/**
 * seo-guard.mjs — chốt chặn SEO cho các trang bán hàng chủ lực (Tour + Thuê xe).
 *
 * Vì sao: điều tra 04/12/2026 cho thấy tiêu đề các trang tour bị viết lại hàng loạt nhiều lần
 * (26/10: 112 tiêu đề, 18/11: 100 tiêu đề), trong đó có lần bỏ cụm "2 ngày 1 đêm" khỏi trang
 * Tour Phan Thiết 2N1Đ, đúng lúc thứ hạng tụt. Script này chặn việc đó xảy ra âm thầm.
 *
 * Bảo vệ KHÔNG có hạn: không có điều kiện ngày tháng nào trong mã. 15/01/2027 chỉ là mốc
 * đánh giá lại (Anh Văn duyệt 04/12/2026). Lỗi → exit 1 → CI dừng trước bước deploy.
 *
 * Chạy SAU khi build (đọc .astro-dist):
 *   node scripts/seo-guard.mjs
 *       → kiểm tra, thoát 1 nếu có lỗi.
 *   node scripts/seo-guard.mjs --approve-title /vi/tours/abc/ [--approve-title /vi/xyz/ ...]
 *       → CHỈ cập nhật trường "title" trong seo-guard.json cho đúng các URL được duyệt,
 *         lấy title từ bản build hiện tại. Không bao giờ ghi canonical, robots, sitemap.
 *         Chạy toàn bộ kiểm tra trước; chỉ cần 1 điều kiện FAIL là KHÔNG ghi gì cả (exit 1).
 *         Ghi file kiểu nguyên tử: ghi file tạm cùng thư mục, fsync, rồi rename đè.
 *   (--update kiểu cũ đã bỏ: ghi đè mọi trường của mọi trang nên không an toàn.)
 *
 * Mỗi trang trong seo-guard.json được kiểm:
 *   1. Trang tồn tại, là trang thật (không phải trang chuyển hướng meta refresh).
 *   2. Canonical trỏ về chính nó; không có noindex; có đúng 1 thẻ H1.
 *   3. Tiêu đề chứa cụm từ khóa bắt buộc ("must": ít nhất 1, "all": tất cả).
 *   4. Tiêu đề và robots KHÔNG đổi so với mốc đã duyệt (trừ title của URL đang được --approve-title).
 *   5. URL có trong sitemap.xml.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.SEO_GUARD_DIST ? path.resolve(process.env.SEO_GUARD_DIST) : path.join(ROOT, '.astro-dist');
const CFG = process.env.SEO_GUARD_CONFIG ? path.resolve(process.env.SEO_GUARD_CONFIG) : path.join(ROOT, 'seo-guard.json');
const SITE = 'https://todaytourist.com';

// ---- Đọc tham số ----
const argv = process.argv.slice(2);
const approve = new Set();
const argErrors = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--approve-title') {
    const p = argv[i + 1];
    if (!p || p.startsWith('--')) argErrors.push('--approve-title cần một URL đi kèm, vd /vi/tours/tour-phan-thiet-2n1d/');
    else approve.add(p);
    i++;
  } else if (a === '--update') {
    argErrors.push('--update đã bị bỏ (ghi đè mọi trường, không an toàn). Dùng --approve-title <URL> cho từng URL đã được duyệt.');
  } else {
    argErrors.push(`tham số không hợp lệ: ${a}`);
  }
}
if (argErrors.length) {
  console.error('[seo-guard] ' + argErrors.join('\n[seo-guard] '));
  process.exit(2);
}
const approving = approve.size > 0;

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const norm = (s) => decode(s).toLowerCase().normalize('NFC').replace(/\s+/g, ' ');

const cfgText = fs.readFileSync(CFG, 'utf8');
const cfg = JSON.parse(cfgText);
const sitemapFile = path.join(DIST, 'sitemap.xml');
const sitemap = fs.existsSync(sitemapFile) ? fs.readFileSync(sitemapFile, 'utf8') : '';
const errors = [];
const newTitles = new Map(); // path → title mới (chỉ cho URL được duyệt)
let checked = 0;

for (const p of approve) {
  if (!cfg.pages.some((page) => page.path === p)) errors.push(`${p}: --approve-title cho URL không có trong seo-guard.json`);
}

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
  const inSitemap = sitemap.includes(`<loc>${SITE + page.path}</loc>`);
  if (canonical !== SITE + page.path) err(`canonical = "${canonical}", cần "${SITE + page.path}"`);
  if (page.canonical !== undefined && page.canonical !== canonical) err(`canonical đã đổi so với mốc: "${page.canonical}" → "${canonical}"`);
  if (/noindex/i.test(robots)) err(`robots = "${robots}"`);
  if (page.robots !== undefined && page.robots !== robots) err(`robots đã đổi so với mốc: "${page.robots}" → "${robots}"`);
  if (h1 !== 1) err(`có ${h1} thẻ H1 (cần đúng 1)`);
  if (!title) err('không có thẻ <title>');
  if (!page.must.some((m) => norm(title).includes(norm(m)))) err(`tiêu đề "${title}" thiếu cụm bắt buộc: ${page.must.join(' | ')}`);
  for (const m of page.all || []) if (!norm(title).includes(norm(m))) err(`tiêu đề "${title}" thiếu cụm "${m}"`);
  if (sitemap && !inSitemap) err('không có trong sitemap.xml');
  if (approve.has(page.path)) {
    if (page.title === title) err(`--approve-title nhưng tiêu đề không đổi so với mốc ("${title}") – không có gì để duyệt`);
    else newTitles.set(page.path, title);
  } else if (page.title !== undefined && page.title !== title) {
    err(`tiêu đề đã đổi so với mốc đã duyệt:\n      mốc : "${page.title}"\n      mới : "${title}"`);
  }
}

if (!sitemap) errors.push('không tìm thấy .astro-dist/sitemap.xml');

if (errors.length) {
  console.error(`[seo-guard] ${errors.length} lỗi trên ${checked}/${cfg.pages.length} trang:\n  - ` + errors.join('\n  - '));
  if (approving) console.error('[seo-guard] KHÔNG ghi baseline vì còn lỗi – seo-guard.json giữ nguyên.');
  process.exit(1);
}

if (approving) {
  // Mọi kiểm tra đã đạt → chỉ đổi trường title của đúng các URL được duyệt.
  const next = JSON.parse(cfgText);
  for (const page of next.pages) if (newTitles.has(page.path)) page.title = newTitles.get(page.path);
  const out = JSON.stringify(next, null, 2) + '\n';
  const tmp = path.join(path.dirname(CFG), `.${path.basename(CFG)}.tmp-${process.pid}`);
  try {
    const fd = fs.openSync(tmp, 'wx');
    try {
      // SEO_GUARD_TEST_FAIL_WRITE=1 chỉ dùng trong kiểm thử: giả lập sự cố khi đang ghi dở file tạm.
      if (process.env.SEO_GUARD_TEST_FAIL_WRITE === '1') { fs.writeFileSync(fd, out.slice(0, Math.floor(out.length / 2))); throw new Error('giả lập lỗi khi đang ghi'); }
      fs.writeFileSync(fd, out); fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    JSON.parse(fs.readFileSync(tmp, 'utf8')); // tự kiểm file tạm trước khi thay
    fs.renameSync(tmp, CFG);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* không có file tạm */ }
    console.error(`[seo-guard] ghi baseline thất bại, seo-guard.json giữ nguyên: ${e.message}`);
    process.exit(1);
  }
  for (const [p, t] of newTitles) console.log(`[seo-guard] đã duyệt title ${p} → "${t}"`);
}
console.log(`[seo-guard] OK – ${checked}/${cfg.pages.length} trang chủ lực đạt`);
