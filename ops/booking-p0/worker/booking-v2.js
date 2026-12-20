/**
 * Booking P0 – Worker v2 (site-admin-worker) – BẢN v4a-final, NHÁP, CHƯA DEPLOY.
 * 79 ca kiểm thử local (bản v4a) + 1 ca thứ tự kiểm tra (G9, v4a-final) = 80 ca, đều là KIỂM THỬ LOCAL
 * (PostgreSQL 16 + migration của Work + RPC tham chiếu + GA4 giả lập),
 * CHƯA phải nghiệm thu staging.
 *
 * ĐỊNH TUYẾN (bản 4) – xét request_id TRƯỚC, cờ SAU (routeBooking / maybeHandleBookingV2):
 *   body KHÔNG có khóa request_id                     → null → Worker chạy luồng cũ createBooking() không đổi
 *   body CÓ khóa request_id (kể cả rỗng/null/sai), kiểm theo thứ tự:
 *     1. request_id không phải UUID                   → 400 invalid_request_id (kể cả khi cờ tắt)
 *     2. BOOKING_V2_ENABLED (đã trim) ≠ '1'           → 503 booking_v2_disabled (không ghi, KHÔNG luồng cũ)
 *     BOOKING_V2_RPC / BOOKING_V2_SCHEMA thiếu, rỗng, chỉ khoảng trắng hoặc sai dạng
 *                                                     → 503 backend_unavailable (KHÔNG luồng cũ)
 *     đủ cấu hình                                     → gọi RPC (một giao dịch) → 201/200/409/503
 *   → Không có trường hợp nào yêu cầu mang request_id (LeadForm v2) đi vào luồng cũ.
 *
 * Khóa duy nhất: request_id (UUID), PRIMARY KEY (site_id, request_id) trong migration của Work.
 * lead_id / mã TT- chỉ là mã hiển thị, KHÔNG dùng chống trùng.
 *
 * Migration của Work (SHA-256 c6f78f08…) có schema todaytourist_booking_p0 nhưng CHƯA có hàm RPC;
 * hàm đó do Work bổ sung (yêu cầu R1–R12). Worker không INSERT bookings bằng nhiều lệnh HTTP rời.
 *
 * generate_lead: Worker chỉ ghi/đổi trạng thái conversions (pending → sending → sent/uncertain, hoặc
 * skipped). Hệ thống gửi TỐI ĐA MỘT lần; KHÔNG bảo đảm GA4 nhận đúng một lần ('uncertain' = chưa biết).
 */

export const V2_COLUMNS = [
  'name', 'phone', 'email', 'dia_chi',
  'tour_slug', 'tour_name', 'loai_tour', 'loai_diem_den', 'khu_vuc',
  'noi_khoi_hanh', 'noi_den', 'noi_den_khac', 'departure',
  'ngay_khoi_hanh', 'ngay_ve', 'departure_date',
  'nguoi_lon', 'tre_em', 'em_be', 'guests',
  'yeu_cau_khac', 'note',
];

// Trường nghiệp vụ quyết định "cùng một yêu cầu" — theo ghi chú migration của Work
// (mục 1): tuyến, xe, ngày, điểm đón, số người VÀ thông tin liên hệ. Bỏ: trường tự
// sinh, thời gian, mã yêu cầu (yeu_cau_khac/note chứa mã TT- và attribution).
// Cùng request_id mà khác bất kỳ trường nào dưới đây → 409, bản gốc giữ nguyên.
export const FINGERPRINT_FIELDS = [
  'phone_digits', 'name', 'email', 'dia_chi', 'tour_slug', 'tour_name', 'loai_tour', 'noi_khoi_hanh', 'departure',
  'noi_den', 'noi_den_khac', 'ngay_khoi_hanh', 'departure_date', 'ngay_ve',
  'nguoi_lon', 'tre_em', 'em_be', 'guests',
];

import { dispatchLeadEvent, isMeasurable } from './lead-dispatch.js';
import { cfg, v2Config } from './config.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const INT_RE = /^\d{1,4}$/;                       // chỉ chữ số: chặn '1e3', '0x10', '-1', '1.5'
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
export const GA_CLIENT_ID_RE = /^\d{1,20}\.\d{1,20}$/;  // số.chấm.số (cookie _ga sau khi bỏ 'GA1.x.')
const MAX_PAX = 2000;
const DATE_FIELDS = ['ngay_khoi_hanh', 'ngay_ve', 'departure_date'];
const PAX_FIELDS = [['nguoi_lon', 1], ['guests', 1], ['tre_em', 0], ['em_be', 0]];
const TEXT_LIMIT = { yeu_cau_khac: 2000, note: 2000 };

/** Chuỗi đã làm sạch: bỏ ký tự điều khiển, gộp khoảng trắng, trim. Rỗng/chỉ khoảng trắng → null. */
export function clean(v, max = 300) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object') return null;                       // không nhận object/array ở trường chữ
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t ]+/g, ' ').trim();
  return s === '' ? null : s.slice(0, max);
}

function isRealDate(s) {
  const m = DATE_RE.exec(s); if (!m) return false;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && y <= 2100 && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Số khách: rỗng/khoảng trắng → null; chỉ nhận số nguyên dạng chữ số hoặc number nguyên. */
function paxField(raw, min) {
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= min && raw <= MAX_PAX ? { value: raw } : { error: true };
  if (typeof raw !== 'string') return { error: true };
  const t = raw.trim(); if (t === '') return { value: null };
  if (!INT_RE.test(t)) return { error: true };
  const n = Number(t); return n >= min && n <= MAX_PAX ? { value: n } : { error: true };
}

/** Chuẩn hóa + kiểm tra payload. Trả { error } hoặc { row, requestId, fingerprintInput }.
 *  Bảo đảm: row KHÔNG chứa chuỗi rỗng; ngày là YYYY-MM-DD có thật; số khách là số nguyên. */
export function normalizeV2(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid_body' };
  const requestId = typeof body.request_id === 'string' ? body.request_id.trim().toLowerCase() : '';
  if (!UUID_RE.test(requestId)) return { error: 'invalid_request_id' };

  const row = {};
  for (const c of V2_COLUMNS) {
    if (DATE_FIELDS.includes(c) || PAX_FIELDS.some(([k]) => k === c)) continue;
    const v = clean(body[c], TEXT_LIMIT[c] || 300);
    if (v !== null) row[c] = v;
  }
  if (!row.name) return { error: 'missing_name' };
  const phoneDigits = String(row.phone || '').replace(/\D/g, '');
  if (phoneDigits.length < 9 || phoneDigits.length > 12) return { error: 'invalid_phone' };
  if (row.email !== undefined) {
    row.email = row.email.toLowerCase();
    if (!EMAIL_RE.test(row.email)) return { error: 'invalid_email' };
  }
  for (const [k, min] of PAX_FIELDS) {
    const r = paxField(body[k], min);
    if (r.error) return { error: `invalid_${k}` };
    if (r.value !== null) row[k] = r.value;
  }
  if (row.nguoi_lon == null && row.guests == null) return { error: 'missing_guests' };
  for (const k of DATE_FIELDS) {
    const v = clean(body[k], 20);
    if (v === null) continue;                     // rỗng/khoảng trắng → bỏ, không gửi '' vào RPC
    if (!isRealDate(v)) return { error: `invalid_${k}` };
    row[k] = v;
  }
  if (row.ngay_khoi_hanh && row.ngay_ve && row.ngay_ve < row.ngay_khoi_hanh) return { error: 'invalid_ngay_ve' };

  const fp = { phone_digits: phoneDigits };
  for (const k of FINGERPRINT_FIELDS) if (k !== 'phone_digits') fp[k] = row[k] == null ? null : String(row[k]).toLowerCase();
  return { row, requestId, fingerprintInput: fp };
}

/** ga_client_id hợp lệ (số.chấm.số) hoặc null. Không bao giờ ghi log giá trị này. */
export function cleanGaClientId(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return GA_CLIENT_ID_RE.test(s) ? s : null;
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON ổn định (khóa theo thứ tự FINGERPRINT_FIELDS) → SHA-256 hex 64 ký tự.
 *  Cột requests.payload_fingerprint là bytea 32 byte → RPC đổi bằng decode(hex,'hex'). */
export async function fingerprintOf(siteId, fpInput) {
  const ordered = [siteId, ...FINGERPRINT_FIELDS.map((k) => fpInput[k] ?? null)];
  return sha256Hex(JSON.stringify(ordered));
}

/** Log vận hành KHÔNG chứa dữ liệu cá nhân (Sourcery #12). */
function opLog(event, fields) {
  try { console.log(JSON.stringify({ src: 'booking_v2', event, ...fields })); } catch { /* bỏ qua */ }
}

/**
 * Xử lý POST v2. `deps.rpc(name, args)` trả { ok, status, data } — mặc định gọi
 * Supabase REST /rest/v1/rpc/<name> bằng service role trong env.
 * Trả { status, body } để Worker bọc CORS/JSON như các route hiện có.
 */
export async function handleBookingPostV2(body, { env, siteId, rpc = supabaseRpc(env), measurable = false }) {
  const n = normalizeV2(body);
  if (n.error) {
    opLog('rejected', { site: siteId, reason: n.error });
    return { status: 400, body: { ok: false, error: n.error } };
  }
  const fingerprint = await fingerprintOf(siteId, n.fingerprintInput);
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) { // bất biến; nếu vỡ thì dừng, không gọi RPC
    opLog('internal_error', { site: siteId, kind: 'bad_fingerprint' });
    return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
  }
  const conf = v2Config(env); // trim; rỗng/khoảng trắng = thiếu; sai dạng = lỗi cấu hình
  if (conf.error) {
    opLog('config_error', { site: siteId, key: conf.error, kind: conf.kind });
    return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
  }
  const fn = conf.rpc;
  let res;
  try {
    // site_id lấy từ phạm vi Worker xác thực, không lấy từ JSON khách (migration mục 1).
    // p_conversion_status: 'pending' khi đủ điều kiện đo (có client_id GA + cấu hình), ngược lại 'skipped' (migration mục 4).
    // V176 – hợp đồng RPC v4: p_ga_client_id bắt buộc khi 'pending' (thiếu → RPC hạ thành 'skipped', không bao giờ phát).
    // Chỉ là client_id GA (số.chấm.số), không phải PII; KHÔNG đưa vào p_booking/fingerprint; chỉ gửi khi đo được.
    // p_service không gửi: RPC tự suy từ tour_slug 'dich-vu-<service>' mà LeadForm luôn đặt.
    const gaClientId = measurable ? cleanGaClientId(body.ga_client_id) : null;
    res = await rpc(fn, { p_site_id: siteId, p_request_id: n.requestId, p_fingerprint: fingerprint, p_booking: { ...n.row, site_id: siteId }, p_conversion_status: gaClientId ? 'pending' : 'skipped', p_ga_client_id: gaClientId });
  } catch (e) {
    opLog('backend_error', { site: siteId, request_id: n.requestId, kind: e?.name || 'Error' });
    return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
  }
  if (!res.ok) {
    opLog('backend_error', { site: siteId, request_id: n.requestId, http: res.status });
    return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
  }
  const out = Array.isArray(res.data) ? res.data[0] : res.data;
  const outcome = out?.outcome;
  const bid = out?.booking_id;
  const validRef = (typeof bid === 'string' && bid.trim() !== '') || (typeof bid === 'number' && Number.isFinite(bid));
  if ((outcome === 'created' || outcome === 'replayed') && !validRef) {
    // RPC báo thành công nhưng không có booking_ref → KHÔNG báo khách "đã nhận" (yêu cầu RPC R4).
    opLog('backend_error', { site: siteId, request_id: n.requestId, kind: `rpc_${outcome}_without_booking_ref` });
    return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
  }
  if (outcome === 'created' || outcome === 'replayed') {
    const created = outcome === 'created';
    opLog(outcome, { site: siteId, request_id: n.requestId, booking_id: out.booking_id });
    return {
      status: created ? 201 : 200,
      // Chỉ trả mã — KHÔNG trả lại nội dung booking (tránh dò request_id để đọc dữ liệu khách).
      // ACK chỉ sau commit: ok, committed, request_id, booking_id (migration mục 5).
      body: { ok: true, committed: true, request_id: n.requestId, booking_id: String(out.booking_id), created, replay: !created },
    };
  }
  if (outcome === 'conflict') {
    opLog('conflict', { site: siteId, request_id: n.requestId });
    return { status: 409, body: { ok: false, error: 'request_id_conflict', request_id: n.requestId } };
  }
  opLog('backend_error', { site: siteId, request_id: n.requestId, kind: 'bad_rpc_result' });
  return { status: 503, body: { ok: false, error: 'backend_unavailable', retry: true, request_id: n.requestId } };
}

/** Gọi Supabase PostgREST RPC bằng khóa đã có sẵn trong Worker (không đổi secret). */
export function supabaseRpc(env, timeoutMs = 8000) {
  return async (fn, args) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          'Content-Profile': v2Config(env).schema, // đã kiểm hợp lệ trước khi gọi
        },
        body: JSON.stringify(args),
        signal: ctrl.signal,
      });
      const data = await r.json().catch(() => null);
      return { ok: r.ok, status: r.status, data };
    } finally { clearTimeout(t); }
  };
}

/**
 * Định tuyến (bản 4) — xét request_id TRƯỚC, cờ sau:
 *  - Body KHÔNG có khóa request_id                 → 'legacy' (form đặt tour cũ, LeadForm hiện tại)
 *  - Body CÓ khóa request_id (kể cả rỗng/null/sai)  → 'v2' LUÔN LUÔN:
 *        cờ v2 tắt  → 503 booking_v2_disabled (rollback khi LeadForm v2 còn chạy: KHÔNG ghi qua luồng cũ)
 *        thiếu RPC  → 503 backend_unavailable
 *        sai UUID   → 400 invalid_request_id
 *  → Không có trường hợp nào yêu cầu của LeadForm v2 đi vào createBooking() cũ.
 */
export function routeBooking(env, body) {
  if (body && typeof body === 'object' && !Array.isArray(body) && Object.prototype.hasOwnProperty.call(body, 'request_id')) return 'v2';
  return 'legacy';
}
export const wantsV2 = (env, body) => routeBooking(env, body) === 'v2';
export const v2Enabled = (env) => cfg(env, 'BOOKING_V2_ENABLED') === '1';

/**
 * Điểm vào duy nhất cho Worker. Trả null → Worker chạy luồng cũ; ngược lại trả
 * { status, body, dispatch } — Worker chỉ việc bọc JSON + CORS.
 *  dispatch: 'scheduled' | 'deferred_no_waituntil' | 'not_measurable' | 'none'
 * Gọi dispatcher cho CẢ 201 và 200 replay: dispatcher chỉ gửi khi giành được
 * pending → sending; sent/sending/uncertain/skipped đều bỏ qua (không gửi lại).
 */
export async function maybeHandleBookingV2(body, { env, siteId, ctx, rpc, send }) {
  if (routeBooking(env, body) !== 'v2') return null;
  // Thứ tự (v4a-final): request_id sai UUID → 400 trước; request_id hợp lệ + cờ tắt → 503.
  const rid = typeof body.request_id === 'string' ? body.request_id.trim() : '';
  if (!UUID_RE.test(rid)) {
    opLog('rejected', { site: siteId, reason: 'invalid_request_id' });
    return { status: 400, body: { ok: false, error: 'invalid_request_id' }, dispatch: 'none', job: null };
  }
  if (!v2Enabled(env)) {
    // Rollback/tắt cờ trong khi LeadForm v2 vẫn gửi: từ chối an toàn, không ghi gì, không đi luồng cũ.
    opLog('v2_disabled', { site: siteId });
    return { status: 503, body: { ok: false, error: 'booking_v2_disabled', retry: true }, dispatch: 'none', job: null };
  }
  const clientId = cleanGaClientId(body.ga_client_id); // tên trường CHỜ Work chốt; không log giá trị
  const measurable = isMeasurable(env, clientId);
  const r = await handleBookingPostV2(body, { env, siteId, measurable, ...(rpc ? { rpc } : {}) });
  let dispatch = 'none', job = null;
  if (r.status === 201 || r.status === 200) {
    if (!measurable) dispatch = 'not_measurable';
    else if (ctx && typeof ctx.waitUntil === 'function') {
      // Chỉ tạo job khi có waitUntil: job bắt đầu bằng claim pending→sending, nếu chạy mà
      // không được giữ sống thì có thể bị hủy giữa chừng và kẹt ở 'sending'.
      job = dispatchLeadEvent(env, { siteId, requestId: r.body.request_id, clientId, service: serviceOf(body) }, ...(send ? [send] : []));
      ctx.waitUntil(job);
      dispatch = 'scheduled';
    } else {
      // Không có waitUntil: không claim, để nguyên 'pending'. Lần gửi lại (200 replay) hoặc
      // Cron (cần cột lưu client_id – đề xuất cho Work) sẽ phát sau.
      dispatch = 'deferred_no_waituntil';
      opLog('dispatch_deferred', { site: siteId, request_id: r.body.request_id });
    }
  }
  return { status: r.status, body: r.body, dispatch, job };
}

const serviceOf = (body) => String(body.service || body.loai_tour || body.tour_slug || 'chua-ro').slice(0, 60);
