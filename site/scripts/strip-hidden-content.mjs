#!/usr/bin/env node
/**
 * strip-hidden-content.mjs — gỡ dữ liệu đã ẩn (`hidden: true`) khỏi BẢN CÔNG KHAI
 * của thư mục content trong bản build (`.astro-dist/content`).
 *
 * Vì sao cần: bước "Copy extra assets" chép nguyên `../content` lên website để có
 * ảnh `/content/vi/images/...`. Chép nguyên thì cả JSON của tour, tin tức, ý kiến
 * khách đã ẩn cũng đọc được công khai (VD `/content/vi/tours/<slug>.json`).
 *
 * Chỉ sửa bản trong `.astro-dist/content`. KHÔNG đụng `content/` trong repo:
 * dữ liệu nguồn, lịch sử git và trang quản trị (đọc/ghi qua Worker + GitHub API)
 * giữ nguyên, bật lại mục ẩn trong admin vẫn được.
 *
 * Làm gì với bản công khai:
 *  1. Xóa tệp JSON mà chính nó có `hidden: true` (tour, tin tức, đối tác…).
 *  2. Trong các tệp còn lại: bỏ mọi mục con có `hidden: true` (VD ý kiến khách
 *     trong testimonials.json).
 *  3. Bỏ slug của mục đã ẩn khỏi danh sách thứ tự (`order`, danh sách slug)
 *     và khóa SEO tương ứng (`tours/<slug>`, `tin-tuc/<slug>`,
 *     `y-kien-khach-hang/<slug>`); cập nhật `count` nếu đang khớp `order`.
 *  4. Kiểm lại: còn `hidden: true` hoặc còn tệp của mục ẩn là báo lỗi, build dừng
 *     (không deploy).
 *
 * Ảnh (`content/vi/images`) giữ nguyên: ảnh dùng chung nhiều mục và trang quản
 * trị xem trước ảnh từ đường dẫn công khai.
 *
 * Chạy: node scripts/strip-hidden-content.mjs [thư mục content công khai]
 *       (mặc định `.astro-dist/content`, tính từ thư mục `site/`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGE_DIRS = new Set(['images', 'videos']);

/** Liệt kê mọi tệp .json (bỏ qua thư mục ảnh/video cho nhanh). */
export function listJsonFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) {
        if (IMAGE_DIRS.has(ent.name)) continue;
        walk(p);
      } else if (ent.isFile() && ent.name.endsWith('.json')) {
        out.push(p);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.sort();
}

function isHidden(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && value.hidden === true;
}

/** Có còn đối tượng nào mang `hidden: true` ở bất kỳ độ sâu nào không. */
export function containsHidden(value) {
  if (Array.isArray(value)) return value.some(containsHidden);
  if (value && typeof value === 'object') {
    if (value.hidden === true) return true;
    return Object.values(value).some(containsHidden);
  }
  return false;
}

/** Bỏ mục con `hidden: true` (đệ quy). Trả { value, removed: [{key, slug}] }. */
function pruneHidden(value, removed, trail = []) {
  if (Array.isArray(value)) {
    const kept = [];
    value.forEach((v, i) => {
      if (isHidden(v)) {
        removed.push({ at: [...trail, i].join('.'), slug: typeof v.slug === 'string' ? v.slug : null });
      } else {
        kept.push(pruneHidden(v, removed, [...trail, i]));
      }
    });
    return kept;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isHidden(v)) {
        removed.push({ at: [...trail, k].join('.'), slug: typeof v.slug === 'string' ? v.slug : k });
        continue;
      }
      out[k] = pruneHidden(v, removed, [...trail, k]);
    }
    return out;
  }
  return value;
}

/** Bỏ chuỗi trùng slug ẩn trong mọi mảng chuỗi; bỏ khóa SEO của trang ẩn. */
function pruneSlugs(value, hiddenSlugs, seoKeys) {
  if (Array.isArray(value)) {
    return value
      .filter((v) => !(typeof v === 'string' && hiddenSlugs.has(v)))
      .map((v) => pruneSlugs(v, hiddenSlugs, seoKeys));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (seoKeys.has(k)) continue;
      out[k] = pruneSlugs(v, hiddenSlugs, seoKeys);
    }
    return out;
  }
  return value;
}

const SECTION_PREFIX = { tours: 'tours', news: 'tin-tuc', partners: 'doi-tac', testimonials: 'y-kien-khach-hang' };

/**
 * Gỡ dữ liệu ẩn khỏi thư mục content công khai `publicDir` (sửa tại chỗ).
 * Trả báo cáo { removedFiles, prunedEntries, changedFiles, hiddenSlugs }.
 */
export function stripHiddenContent(publicDir) {
  const files = listJsonFiles(publicDir);
  const parsed = new Map();
  for (const f of files) {
    try {
      parsed.set(f, JSON.parse(fs.readFileSync(f, 'utf8')));
    } catch (err) {
      throw new Error(`[strip-hidden] Không đọc được JSON ${path.relative(publicDir, f)}: ${err.message}`);
    }
  }

  const hiddenSlugs = new Set();
  const hiddenBySection = new Map();
  const seoKeys = new Set();
  const addSlug = (section, slug) => {
    if (!slug) return;
    hiddenSlugs.add(slug);
    if (section) {
      if (!hiddenBySection.has(section)) hiddenBySection.set(section, new Set());
      hiddenBySection.get(section).add(slug);
    }
    const prefix = SECTION_PREFIX[section];
    if (prefix) seoKeys.add(`${prefix}/${slug}`);
  };

  // 1. Tệp tự nó đang ẩn.
  const removedFiles = [];
  for (const [f, data] of parsed) {
    if (!isHidden(data)) continue;
    const rel = path.relative(publicDir, f).split(path.sep).join('/');
    const parts = rel.split('/');
    const section = parts.length >= 3 ? parts[parts.length - 2] : null;
    addSlug(section, path.basename(f, '.json'));
    removedFiles.push(rel);
  }
  for (const rel of removedFiles) {
    const f = path.join(publicDir, rel);
    fs.rmSync(f);
    parsed.delete(f);
  }

  // 2. Mục con đang ẩn trong tệp tổng hợp.
  const prunedEntries = [];
  const changed = new Map();
  for (const [f, data] of parsed) {
    if (!containsHidden(data)) continue;
    const removed = [];
    const next = pruneHidden(data, removed);
    const rel = path.relative(publicDir, f).split(path.sep).join('/');
    const section = path.basename(f, '.json');
    for (const r of removed) {
      prunedEntries.push({ file: rel, at: r.at, slug: r.slug });
      addSlug(section, r.slug);
    }
    parsed.set(f, next);
    changed.set(f, true);
  }

  // 3. Slug và khóa SEO của mục ẩn trong mọi tệp còn lại.
  //    Tệp chỉ mục của một mục (tours.json, news.json, testimonials.json…) chỉ bỏ
  //    slug ẩn của đúng mục đó. Tệp khác chỉ bỏ slug ẩn KHÔNG trùng slug của một
  //    mục đang hiện ở mục khác (tránh xóa nhầm tour/bài hợp lệ cùng tên).
  if (hiddenSlugs.size) {
    const visibleSlugs = new Set();
    for (const [f, data] of parsed) {
      const parts = path.relative(publicDir, f).split(path.sep);
      if (parts.length >= 3 && SECTION_PREFIX[parts[parts.length - 2]]) visibleSlugs.add(path.basename(f, '.json'));
      if (path.basename(f) === 'testimonials.json' && data && typeof data.items === 'object' && data.items) {
        for (const k of Object.keys(data.items)) visibleSlugs.add(k);
      }
    }
    const generic = new Set([...hiddenSlugs].filter((s) => !visibleSlugs.has(s)));
    for (const [f, data] of parsed) {
      const before = JSON.stringify(data);
      const indexOf = path.basename(f, '.json');
      const isIndex = path.dirname(f) !== publicDir && SECTION_PREFIX[indexOf];
      const slugSet = isIndex ? hiddenBySection.get(indexOf) || new Set() : generic;
      let next = pruneSlugs(data, slugSet, seoKeys);
      if (next && typeof next === 'object' && !Array.isArray(next) && Array.isArray(next.order) && typeof next.count === 'number') {
        const orig = data.order;
        if (Array.isArray(orig) && data.count === orig.length) next = { ...next, count: next.order.length };
      }
      if (JSON.stringify(next) !== before) {
        parsed.set(f, next);
        changed.set(f, true);
      }
    }
  }

  for (const f of changed.keys()) {
    fs.writeFileSync(f, JSON.stringify(parsed.get(f), null, 2) + '\n');
  }

  // 4. Kiểm lại.
  const problems = [];
  for (const f of listJsonFiles(publicDir)) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (containsHidden(data)) problems.push(`còn hidden:true trong ${path.relative(publicDir, f)}`);
  }
  for (const rel of removedFiles) {
    if (fs.existsSync(path.join(publicDir, rel))) problems.push(`còn tệp ${rel}`);
  }
  if (problems.length) {
    throw new Error('[strip-hidden] Dữ liệu ẩn vẫn còn trong bản công khai:\n  ' + problems.join('\n  '));
  }

  return {
    removedFiles,
    prunedEntries,
    changedFiles: [...changed.keys()].map((f) => path.relative(publicDir, f).split(path.sep).join('/')).sort(),
    hiddenSlugs: [...hiddenSlugs].sort(),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = path.resolve(process.argv[2] || path.join(ROOT, '.astro-dist', 'content'));
  if (!fs.existsSync(dir)) {
    console.error(`[strip-hidden] Không thấy ${dir}. Chạy sau bước chép content vào .astro-dist.`);
    process.exit(1);
  }
  try {
    const r = stripHiddenContent(dir);
    console.log(
      `[strip-hidden] Xóa ${r.removedFiles.length} tệp ẩn, bỏ ${r.prunedEntries.length} mục ẩn, ` +
        `sửa ${r.changedFiles.length} tệp tổng hợp, ${r.hiddenSlugs.length} slug ẩn.`,
    );
    for (const f of r.removedFiles) console.log(`  - xóa ${f}`);
    for (const e of r.prunedEntries) console.log(`  - bỏ mục ${e.slug ?? '?'} trong ${e.file}`);
    for (const f of r.changedFiles) console.log(`  - sửa ${f}`);
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}
