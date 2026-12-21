#!/usr/bin/env node
// Đồng bộ chính sách bán tour Tết 2027 (cọc, đổi/hủy, trẻ em, câu liên hệ) từ
// content/vi/tet-2027-policy.json sang 12 trang tour + Hub. Chạy lặp lại an toàn.
//
// Cách chạy (trong thư mục gốc repo):
//   node site/scripts/sync-tet-2027-policy.mjs                  -> CHẠY THỬ: chỉ in trang/trường sẽ đổi, không ghi
//   node site/scripts/sync-tet-2027-policy.mjs --write          -> ghi, BỎ QUA trang đang khóa SEO
//   ... --write --include-locked                                -> ghi cả trang đang khóa (chỉ khi anh Văn duyệt)
//   ... --today=2026-12-29                                      -> giả lập ngày (kiểm tra khóa)
//   ... --dir=<thư mục content/vi> --locks=<tệp khóa>           -> dùng cho test
//
// Bảo vệ nội dung SEO (V313-D):
// - Chỉ sửa các trường chính sách trong SYNC_FIELDS (nội dung thân trang, điểm nổi bật,
//   lịch trình; Hub thêm phần mở đầu và nút CTA). Mọi trường khác (seo_title, name = H1
//   và <title> khi chưa có seo_title, desc = meta description, title, hero_title…) giữ nguyên.
// - Không đổi chữ của tiêu đề H1/H2/H3 trong nội dung, trừ khối chính sách do script tự quản.
// - Trước khi ghi, so lại từng tệp: trường được bảo vệ hoặc tiêu đề bị đổi -> dừng, không ghi tệp nào.
// - Trang có ngày khóa trong site/scripts/tet-2027-seo-locks.json (chưa tới ngày mở khóa) bị bỏ qua.
// - Không đọc/ghi content/vi/seo.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

/** Trường script được phép sửa. Ngoài danh sách này là giữ nguyên. */
export const SYNC_FIELDS = {
  tour: ['content', 'highlights', 'itinerary'],
  hub: ['content', 'intro', 'hero_text', 'intro_cta', 'cta_label'],
};
/** Khóa con không bao giờ đổi chữ, ở mọi độ sâu (vd: intro_cta.title). */
const NEVER_TEXT_KEYS = new Set(['seo_title', 'seo_description', 'meta_title', 'meta_description', 'title', 'name', 'slug', 'href', 'url', 'image', 'src', 'alt']);
const HEADING_TYPES = new Set(['h1', 'h2', 'h3']);

function textRules(policy) {
  return [
    [/\b([Xx])e đời mới/g, '$1e du lịch'],
    [/ đời mới(, chất lượng cao)?/g, ''],
    [/xác nhận chỗ trước khi đăng ký/g, 'xác nhận lịch khởi hành trước khi đăng ký'],
    [/TodayTourist gửi chương trình chi tiết \(PDF\) và xác nhận (chỗ|lịch khởi hành trước khi đăng ký)\./g,
      () => `TodayTourist gửi chương trình chi tiết (PDF), ${policy.contact_sentence}`],
    [/Giá tham khảo (?=\d)/g, 'Giá tham khảo từ '],
    [/giá tham khảo (?=\d)/g, 'giá tham khảo từ '],
    [/Giá tham khảo:<\/strong> (?=\d)/g, 'Giá tham khảo:</strong> Từ '],
  ];
}

/** Áp fn cho mọi chuỗi, bỏ qua khóa trong NEVER_TEXT_KEYS và chữ của khối tiêu đề. */
function mapStrings(o, fn, key = '') {
  if (typeof o === 'string') return NEVER_TEXT_KEYS.has(key) ? o : fn(o, key);
  if (Array.isArray(o)) return o.map((v) => mapStrings(v, fn, key));
  if (o && typeof o === 'object') {
    const isHeading = HEADING_TYPES.has(o.type);
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, isHeading && k === 'text' ? v : mapStrings(v, fn, k)]));
  }
  return o;
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const headings = (blocks, skip) => (Array.isArray(blocks) ? blocks : [])
  .filter((b) => b && HEADING_TYPES.has(b.type) && !skip.has(b.text)).map((b) => `${b.type}:${b.text}`);

/** Danh sách trường SEO bị đổi (rỗng = an toàn). */
export function seoViolations(before, after, kind, ownedHeadings) {
  const allowed = new Set(SYNC_FIELDS[kind]);
  const out = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!allowed.has(k) && !same(before[k], after[k])) out.push(k);
  }
  if (!same(headings(before.content, ownedHeadings), headings(after.content, ownedHeadings))) out.push('content: tiêu đề H1/H2/H3');
  if (before.intro_cta?.title !== after.intro_cta?.title) out.push('intro_cta.title');
  return out;
}

function syncTour(t, slug, policy, clean) {
  t = { ...t };
  for (const f of SYNC_FIELDS.tour) if (f in t) t[f] = mapStrings(t[f], clean, f);
  const blocks = t.content;
  // 1) Dòng đặt cọc chuẩn trong mục Lưu ý
  for (const b of blocks) {
    if (b.type !== 'list') continue;
    b.items = b.items.map((it) => (/^<strong>(Thanh toán|Đặt cọc):<\/strong>/.test(it) ? policy.deposit_item : it));
  }
  // 2) Trẻ em: Côn Đảo, Bảo Lộc 80% -> 75% (không đụng khối tiêu đề)
  const ov = policy.child_pct_override?.[slug];
  if (ov) {
    const [from, to] = ov;
    const re = new RegExp(`${from}%`, 'g');
    t.content = t.content.map((b) => {
      if (HEADING_TYPES.has(b.type)) return b;
      const s = JSON.stringify(b);
      if (!/tuổi/.test(s) || !new RegExp(`${from}%`).test(s)) return b;
      return mapStrings(b, (x) => x.replace(re, `${to}%`));
    });
  }
  // 3) Khối đổi/hủy chuẩn trước phần Câu hỏi thường gặp (xóa khối cũ nếu có)
  const c = t.content;
  const old = c.findIndex((b) => b.type === 'h3' && b.text === policy.policy_heading);
  if (old >= 0) c.splice(old, 2);
  const at = c.findIndex((b) => b.type === 'h3' && /CÂU HỎI THƯỜNG GẶP/.test(b.text));
  if (at < 0) throw new Error(`${slug}: không thấy mục Câu hỏi thường gặp`);
  c.splice(at, 0, { type: 'h3', text: policy.policy_heading }, { type: 'list', items: policy.policy_items });
  return t;
}

function syncHub(h, policy, clean) {
  h = { ...h };
  for (const f of SYNC_FIELDS.hub) if (f in h) h[f] = mapStrings(h[f], clean, f);
  h.cta_label = policy.hub.cta_label;
  h.intro_cta = { ...h.intro_cta, text: policy.hub.cta_text, primary: policy.hub.cta_primary };
  const rep = (pred, fn) => { h.content = h.content.map((b) => (pred(b) ? fn(b) : b)); };
  rep((b) => b.type === 'p' && /chưa bao gồm phụ thu Tết\/lễ/.test(b.text),
    (b) => ({ ...b, text: '<em>Giá tham khảo, chưa bao gồm VAT. Báo giá chính thức khi xác nhận ngày đi và số khách.</em>' }));
  rep((b) => b.type === 'p' && /nhanh kín chỗ/.test(b.text),
    (b) => ({ ...b, text: 'Nên đặt sớm để chủ động lịch trình, khách sạn và phương tiện dịp Tết. Dịch vụ cho đoàn được xác nhận theo xác nhận đặt tour và chính sách đặt cọc bên dưới.' }));
  rep((b) => b.type === 'p' && /^Tour Tết Âm lịch khởi hành từ tối mùng 1/.test(b.text),
    (b) => ({ ...b, text: 'Tour Tết Âm lịch khởi hành từ mùng 1 đến mùng 6 Tết (06/02 – 11/02/2027) tùy tuyến; riêng Châu Đốc có thêm lịch tối mùng 9–13 và Tây Ninh đi sáng từ mùng 1 đến mùng 15. Ngày đi cụ thể ghi ở từng tour; tour Tết Dương lịch đi 01/01 hoặc 02/01 và về 03/01/2027.' }));
  // (V313-D) Bỏ lệnh sửa chữ tiêu đề H3 "Bảo Lộc – 990.000đ": đã áp ở #68, script không sửa tiêu đề nữa.
  rep((b) => b.type === 'p' && /Xem chi tiết tour Tết hành hương Bảo Lộc/.test(b.text),
    (b) => ({ ...b, text: b.text.replace('Xem chi tiết tour Tết hành hương Bảo Lộc', 'Xem chi tiết tour Tết hành hương 10 cảnh chùa Bảo Lộc 1 ngày 1 đêm') }));
  // Khối chính sách ở cuối Hub (trước mục Liên hệ)
  const hi = h.content.findIndex((b) => b.type === 'h2' && b.text === policy.hub.policy_h2);
  if (hi >= 0) h.content.splice(hi, 2);
  const li = h.content.findIndex((b) => b.type === 'h2' && /^Liên hệ tư vấn tour Tết/.test(b.text));
  if (li < 0) throw new Error('Hub: không thấy mục Liên hệ');
  h.content.splice(li, 0,
    { type: 'h2', text: policy.hub.policy_h2 },
    { type: 'list', items: [policy.deposit_item, ...policy.policy_items, policy.hub.price_note] });
  return h;
}

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD. */
const todayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

/**
 * Chạy đồng bộ. Trả về báo cáo; chỉ ghi tệp khi write = true và mọi tệp qua kiểm tra SEO.
 * @returns {{ today:string, write:boolean, pages: {id:string, file:string, locked:string|null, changed:string[], written:boolean}[] }}
 */
export function syncTet2027({ dir = path.join(root, 'content/vi'), locksFile = path.join(here, 'tet-2027-seo-locks.json'),
  write = false, includeLocked = false, today = todayVN() } = {}) {
  const policy = JSON.parse(fs.readFileSync(path.join(dir, 'tet-2027-policy.json'), 'utf8'));
  const locks = fs.existsSync(locksFile) ? (JSON.parse(fs.readFileSync(locksFile, 'utf8')).locks || {}) : {};
  const rules = textRules(policy);
  const clean = (s) => rules.reduce((a, [re, to]) => a.replace(re, to), s);

  const jobs = [
    ...policy.slugs.map((slug) => ({ id: slug, kind: 'tour', file: path.join(dir, 'tours', `${slug}.json`),
      owned: new Set([policy.policy_heading]), run: (o) => syncTour(o, slug, policy, clean) })),
    { id: 'hub', kind: 'hub', file: path.join(dir, 'tour-tet-2027.json'),
      owned: new Set([policy.hub.policy_h2]), run: (o) => syncHub(o, policy, clean) },
  ];

  const pages = [];
  const problems = [];
  for (const j of jobs) {
    const before = JSON.parse(fs.readFileSync(j.file, 'utf8'));
    const after = j.run(clone(before));
    const bad = seoViolations(before, after, j.kind, j.owned);
    if (bad.length) problems.push(`${j.id}: ${bad.join(', ')}`);
    const changed = Object.keys(after).filter((k) => !same(before[k], after[k]));
    const until = locks[j.id] || null;
    const locked = until && today < until ? until : null;
    pages.push({ ...j, after, locked, changed });
  }
  if (problems.length) throw new Error(`Dừng, không ghi tệp nào: script làm đổi nội dung SEO\n- ${problems.join('\n- ')}`);

  for (const p of pages) {
    p.written = false;
    if (!write || !p.changed.length || (p.locked && !includeLocked)) continue;
    fs.writeFileSync(p.file, JSON.stringify(p.after, null, 2) + '\n');
    p.written = true;
  }
  return { today, write, pages: pages.map(({ id, file, locked, changed, written }) => ({ id, file, locked, changed, written })) };
}

function main(argv) {
  const opt = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
  const r = syncTet2027({
    write: argv.includes('--write'),
    includeLocked: argv.includes('--include-locked'),
    ...(opt('today') ? { today: opt('today') } : {}),
    ...(opt('dir') ? { dir: path.resolve(opt('dir')) } : {}),
    ...(opt('locks') ? { locksFile: path.resolve(opt('locks')) } : {}),
  });
  console.log(`${r.write ? 'GHI' : 'CHẠY THỬ (không ghi, thêm --write để ghi)'} · ngày ${r.today}`);
  for (const p of r.pages) {
    const lock = p.locked ? ` [KHÓA SEO đến ${p.locked}${p.changed.length && !p.written ? ', bỏ qua' : ''}]` : '';
    const what = p.changed.length ? `đổi: ${p.changed.join(', ')}` : 'không đổi';
    console.log(`- ${p.id}: ${what}${p.written ? ' · ĐÃ GHI' : ''}${lock}`);
  }
  const n = r.pages.filter((p) => p.written).length;
  const pend = r.pages.filter((p) => p.changed.length && !p.written).length;
  console.log(`Tổng: ${r.pages.length} trang · đã ghi ${n} · còn ${pend} trang có thay đổi chưa ghi`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
