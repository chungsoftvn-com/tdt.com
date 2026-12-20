/**
 * Booking P0 – phát generate_lead phía Worker (migration của Work, mục 6) – NHÁP, CHƯA DEPLOY.
 *
 * Máy trạng thái trên todaytourist_booking_p0.conversions.status:
 *   pending → sending (claim bằng UPDATE có điều kiện status=pending; chỉ 1 lượt thắng)
 *   sending → sent       CHỈ khi GA4 đã kiểm hợp lệ payload (/debug/mp/collect, validationMessages rỗng)
 *                        VÀ /mp/collect trả 2xx. Đây là "đã kiểm và đã nộp", KHÔNG phải GA4 đã ghi vào báo cáo.
 *   sending → uncertain  mọi trường hợp còn lại: lỗi mạng / timeout / mã khác 2xx; kiểm hợp lệ không chạy được
 *                        (vẫn gửi nhưng không dám xác nhận); GA4 từ chối payload (KHÔNG gửi) → không tự gửi lại
 *   skipped              do RPC ghi khi không đủ điều kiện đo; dispatcher không gửi
 *
 * Giới hạn (nói rõ, KHÔNG tuyên bố GA4 nhận đúng một lần):
 *  - Cơ chế bảo đảm TỐI ĐA MỘT lần gửi từ hệ thống (at-most-once), KHÔNG bảo đảm GA4 nhận đúng
 *    một lần: "uncertain" có thể là GA4 đã nhận hoặc chưa; GA4 Measurement Protocol trả 2xx kể
 *    cả khi payload sai, và không có cơ chế gộp trùng phía GA4 để dựa vào.
 *  - "sent" = payload đã được GA4 kiểm hợp lệ và endpoint thu thập đã nhận; chưa phải đã vào báo cáo.
 *    Đối soát cuối cùng bằng request_id trong GA4 (DebugView ở staging).
 *  - Chống nhầm môi trường: BOOKING_ENV bắt buộc ('staging' | 'production'); thiếu/sai → KHÔNG đo.
 *    staging chỉ chạy với mã GA4 khác mã production; production chỉ chạy với đúng mã production.
 * Không đưa dữ liệu cá nhân vào GA4: chỉ client_id GA, tên sự kiện, request_id, nhóm dịch vụ.
 */

import { v2Config } from './config.js';

/** Mã GA4 của website chính thức. Worker staging TUYỆT ĐỐI không được dùng mã này. */
export const PRODUCTION_MEASUREMENT_ID = 'G-RE7QFZYFN2';
const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{1,20}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLIENT_ID_RE = /^\d{1,20}\.\d{1,20}$/;
const SERVICE_RE = /^[a-z0-9][a-z0-9_-]{0,59}$/;

/**
 * Cấu hình đo GA4 an toàn. Trả { ok:true, id, secret, staging } hoặc { ok:false, reason }.
 * Chỉ ok khi: BOOKING_ENV hợp lệ, có mã đo đúng dạng + API secret, và mã khớp môi trường:
 *   staging    → mã KHÁC mã production;
 *   production → ĐÚNG mã production.
 */
export function ga4Config(env) {
  const mode = typeof env?.BOOKING_ENV === 'string' ? env.BOOKING_ENV.trim() : '';
  if (mode !== 'staging' && mode !== 'production') return { ok: false, reason: 'booking_env_unset' };
  const id = typeof env.GA4_MEASUREMENT_ID === 'string' ? env.GA4_MEASUREMENT_ID.trim() : '';
  const secret = typeof env.GA4_API_SECRET === 'string' ? env.GA4_API_SECRET.trim() : '';
  if (!id || !secret) return { ok: false, reason: 'ga4_not_configured' };
  if (!MEASUREMENT_ID_RE.test(id)) return { ok: false, reason: 'measurement_id_invalid' };
  const staging = mode === 'staging';
  if (staging && id === PRODUCTION_MEASUREMENT_ID) return { ok: false, reason: 'production_id_in_staging' };
  if (!staging && id !== PRODUCTION_MEASUREMENT_ID) return { ok: false, reason: 'non_production_id_in_production' };
  return { ok: true, id, secret, staging };
}

/**
 * Payload GA4: danh sách trường CỐ ĐỊNH, không nhận trường tự do → không có đường nào đưa PII lên GA4.
 * Chỉ: client_id GA, request_id (UUID), lead_source, service (mã dịch vụ). Staging thêm debug_mode cho DebugView.
 */
export function buildLeadPayload({ requestId, clientId, service, staging = false }) {
  if (!UUID_RE.test(String(requestId))) throw new Error('payload_request_id_invalid');
  if (!CLIENT_ID_RE.test(String(clientId))) throw new Error('payload_client_id_invalid');
  const svc = service && SERVICE_RE.test(String(service)) ? String(service) : 'chua-ro';
  const params = { request_id: String(requestId), lead_source: 'website_form', service: svc };
  if (staging) { params.debug_mode = 1; params.engagement_time_msec = 1; }
  return { client_id: String(clientId), non_personalized_ads: true, events: [{ name: 'generate_lead', params }] };
}

function restHeaders(env, extra = {}) {
  const conf = v2Config(env); // schema rỗng/khoảng trắng/sai dạng → không claim, không gửi
  if (conf.error) throw new Error(`config_${conf.error}_${conf.kind}`);
  const schema = conf.schema;
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    'Accept-Profile': schema,
    'Content-Profile': schema,
    Prefer: 'return=representation',
    ...extra,
  };
}

const qs = (siteId, requestId, status) =>
  `site_id=eq.${encodeURIComponent(siteId)}&request_id=eq.${encodeURIComponent(requestId)}&event_name=eq.generate_lead&status=eq.${status}`;

/** Đổi trạng thái có điều kiện; trả số dòng thực sự đổi (0 = đã có lượt khác giữ). */
async function transition(env, siteId, requestId, from, to) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/conversions?${qs(siteId, requestId, from)}`, {
    method: 'PATCH', headers: restHeaders(env), body: JSON.stringify({ status: to }),
  });
  if (!r.ok) throw new Error(`transition_http_${r.status}`);
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows.length : 0;
}

function opLog(event, fields) {
  try { console.log(JSON.stringify({ src: 'lead_dispatch', event, ...fields })); } catch { /* bỏ qua */ }
}

/**
 * Gửi generate_lead cho 1 request_id. Gọi bằng ctx.waitUntil() sau khi trả 201,
 * hoặc từ cron quét các dòng pending. `send(payload)` trả Response-like {ok,status}.
 */
export async function dispatchLeadEvent(env, { siteId, requestId, clientId, service }, send = ga4Sender(env)) {
  let claimed = 0;
  try { claimed = await transition(env, siteId, requestId, 'pending', 'sending'); }
  catch (e) { opLog('claim_error', { site: siteId, request_id: requestId, kind: String(e.message) }); return 'claim_error'; }
  if (!claimed) { opLog('not_claimed', { site: siteId, request_id: requestId }); return 'not_claimed'; }

  let outcome;
  try {
    const cfgGa = ga4Config(env);
    const payload = buildLeadPayload({ requestId, clientId, service, staging: cfgGa.ok && cfgGa.staging });
    const r = await send(payload);
    // "sent" cần CẢ kiểm hợp lệ lẫn nộp thành công; HTTP 2xx một mình không đủ.
    outcome = r && r.ok === true && r.validated === true ? 'sent' : 'uncertain';
    opLog(outcome, { site: siteId, request_id: requestId, http: r ? r.status : null, validated: !!(r && r.validated), reason: r?.reason || null });
  } catch (e) {
    outcome = 'uncertain';
    opLog('uncertain', { site: siteId, request_id: requestId, kind: e?.name || 'Error', reason: String(e?.message || '').slice(0, 60) });
  }
  try { await transition(env, siteId, requestId, 'sending', outcome); }
  catch (e) { opLog('finalize_error', { site: siteId, request_id: requestId, kind: String(e.message) }); }
  return outcome;
}

const GA_HOST = 'https://www.google-analytics.com';

/**
 * Bộ gửi GA4 Measurement Protocol. Chặn mã sai môi trường TRƯỚC khi gọi mạng.
 * Quy trình: (1) /debug/mp/collect kiểm payload → (2) chỉ khi validationMessages rỗng mới gọi /mp/collect.
 * Trả { ok, status, validated, reason }:
 *   kiểm bị từ chối      → KHÔNG gửi thật; { ok:false, validated:false, reason:'validation_rejected' }
 *   kiểm không chạy được → vẫn gửi nhưng { validated:false, reason:'validation_unavailable' } (không dám xác nhận)
 *   kiểm đạt + 2xx       → { ok:true, validated:true }
 */
export function ga4Sender(env, timeoutMs = 5000, fetchImpl = fetch) {
  return async (payload) => {
    const c = ga4Config(env);
    if (!c.ok) throw new Error(c.reason);
    const q = `measurement_id=${encodeURIComponent(c.id)}&api_secret=${encodeURIComponent(c.secret)}`;
    const post = async (path) => {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try { return await fetchImpl(`${GA_HOST}${path}?${q}`, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal }); }
      finally { clearTimeout(t); }
    };
    let validated = false, reason = null;
    try {
      const v = await post('/debug/mp/collect');
      const j = v.ok ? await v.json().catch(() => null) : null;
      if (j && Array.isArray(j.validationMessages)) {
        if (j.validationMessages.length > 0) return { ok: false, status: v.status, validated: false, reason: 'validation_rejected' };
        validated = true;
      } else reason = 'validation_unavailable';
    } catch { reason = 'validation_unavailable'; }
    const r = await post('/mp/collect');
    return { ok: r.ok, status: r.status, validated: validated && r.ok, reason: r.ok ? reason : 'collect_http_error' };
  };
}

/** Đủ điều kiện đo: cấu hình GA4 đúng môi trường + client_id GA hợp lệ từ form. */
export const isMeasurable = (env, clientId) =>
  ga4Config(env).ok && typeof clientId === 'string' && /^\d+\.\d+$/.test(clientId);
