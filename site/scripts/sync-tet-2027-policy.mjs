#!/usr/bin/env node
// Đồng bộ chính sách bán tour Tết 2027 (cọc, đổi/hủy, trẻ em, phương tiện) từ
// content/vi/tet-2027-policy.json sang 12 trang tour + Hub. Chạy lặp lại an toàn.
// Không đụng seo_title, slug, URL, tiêu đề H1 (name).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'content/vi');
const policy = JSON.parse(fs.readFileSync(path.join(dir, 'tet-2027-policy.json'), 'utf8'));

const rules = [
  [/\b([Xx])e đời mới/g, '$1e du lịch'],
  [/ đời mới(, chất lượng cao)?/g, ''],
  [/xác nhận chỗ trước khi đăng ký/g, 'xác nhận lịch khởi hành trước khi đăng ký'],
  [/TodayTourist gửi chương trình chi tiết \(PDF\) và xác nhận (chỗ|lịch khởi hành trước khi đăng ký)\./g,
    () => `TodayTourist gửi chương trình chi tiết (PDF), ${policy.contact_sentence}`],
  [/Giá tham khảo (?=\d)/g, 'Giá tham khảo từ '],
  [/giá tham khảo (?=\d)/g, 'giá tham khảo từ '],
  [/Giá tham khảo:<\/strong> (?=\d)/g, 'Giá tham khảo:</strong> Từ '],
];

function mapStrings(o, fn, key = '') {
  if (typeof o === 'string') return key === 'seo_title' ? o : fn(o, key);
  if (Array.isArray(o)) return o.map((v) => mapStrings(v, fn, key));
  if (o && typeof o === 'object') {
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, mapStrings(v, fn, k)]));
  }
  return o;
}
const clean = (s) => rules.reduce((a, [re, to]) => a.replace(re, to), s);
const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n');

const faqIdx = (blocks) => blocks.findIndex((b) => b.type === 'h3' && /CÂU HỎI THƯỜNG GẶP/.test(b.text));

for (const slug of policy.slugs) {
  const f = path.join(dir, 'tours', `${slug}.json`);
  let t = JSON.parse(fs.readFileSync(f, 'utf8'));
  t = mapStrings(t, clean);

  const blocks = t.content;
  // 1) Dòng đặt cọc chuẩn trong mục Lưu ý
  for (const b of blocks) {
    if (b.type !== 'list') continue;
    b.items = b.items.map((it) => (/^<strong>(Thanh toán|Đặt cọc):<\/strong>/.test(it) ? policy.deposit_item : it));
  }
  // 2) Trẻ em: Côn Đảo, Bảo Lộc 80% -> 75%
  const ov = policy.child_pct_override[slug];
  if (ov) {
    const [from, to] = ov;
    const re = new RegExp(`${from}%`, 'g');
    t.content = t.content.map((b) => {
      const s = JSON.stringify(b);
      if (!/tuổi/.test(s) || !re.test(s)) return b;
      return mapStrings(b, (x) => x.replace(re, `${to}%`));
    });
  }
  // 3) Khối đổi/hủy chuẩn trước phần Câu hỏi thường gặp (xóa khối cũ nếu có)
  let c = t.content;
  const old = c.findIndex((b) => b.type === 'h3' && b.text === policy.policy_heading);
  if (old >= 0) c.splice(old, 2);
  const at = faqIdx(c);
  if (at < 0) throw new Error(`${slug}: không thấy mục Câu hỏi thường gặp`);
  c.splice(at, 0, { type: 'h3', text: policy.policy_heading }, { type: 'list', items: policy.policy_items });
  t.content = c;
  save(f, t);
}

// Hub
const hf = path.join(dir, 'tour-tet-2027.json');
let h = mapStrings(JSON.parse(fs.readFileSync(hf, 'utf8')), clean);
h.cta_label = policy.hub.cta_label;
h.intro_cta = { ...h.intro_cta, text: policy.hub.cta_text, primary: policy.hub.cta_primary };
const rep = (pred, fn) => { h.content = h.content.map((b) => (pred(b) ? fn(b) : b)); };
rep((b) => b.type === 'p' && /chưa bao gồm phụ thu Tết\/lễ/.test(b.text),
  (b) => ({ ...b, text: '<em>Giá tham khảo, chưa bao gồm VAT. Báo giá chính thức khi xác nhận ngày đi và số khách.</em>' }));
rep((b) => b.type === 'p' && /nhanh kín chỗ/.test(b.text),
  (b) => ({ ...b, text: 'Nên đặt sớm để chủ động lịch trình, khách sạn và phương tiện dịp Tết. Dịch vụ cho đoàn được xác nhận theo xác nhận đặt tour và chính sách đặt cọc bên dưới.' }));
rep((b) => b.type === 'p' && /^Tour Tết Âm lịch khởi hành từ tối mùng 1/.test(b.text),
  (b) => ({ ...b, text: 'Tour Tết Âm lịch khởi hành từ mùng 1 đến mùng 6 Tết (06/02 – 11/02/2027) tùy tuyến; riêng Châu Đốc có thêm lịch tối mùng 9–13 và Tây Ninh đi sáng từ mùng 1 đến mùng 15. Ngày đi cụ thể ghi ở từng tour; tour Tết Dương lịch đi 01/01 hoặc 02/01 và về 03/01/2027.' }));
// Bảo Lộc: giá thấp nhất ghi "từ"
h.content = h.content.map((b) => (b.type === 'h3' && /Bảo Lộc 1 ngày 1 đêm – 990\.000đ/.test(b.text)
  ? { ...b, text: b.text.replace('– 990.000đ', '– từ 990.000đ') } : b));
// Tên liên kết Bảo Lộc khớp tên trang chi tiết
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
save(hf, h);
console.log('Đã đồng bộ', policy.slugs.length, 'tour + Hub');
