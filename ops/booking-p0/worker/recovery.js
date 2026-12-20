/**
 * Booking P0 – phục hồi conversion 'pending' (C11) – CHƯA DEPLOY, mặc định TẮT.
 *
 * Mục đích: Worker dừng/ngắt giữa lúc trả 201 và lúc gửi generate_lead để lại conversion 'pending'.
 * Cron quét các dòng này và gửi lại qua ĐÚNG dispatcher cũ, nên giữ nguyên bảo đảm "tối đa một lần":
 *   - Danh sách do RPC recover_booking_conversions(site) trả: pending quá 5 phút, tối đa 25 dòng,
 *     đồng thời đổi 'sending' kẹt quá 10 phút sang 'uncertain' (KHÔNG gửi lại – có thể GA4 đã nhận).
 *   - Mỗi dòng đi qua dispatchLeadEvent: claim có điều kiện pending→sending (chỉ 1 lượt thắng), nên Cron
 *     chạy song song, Cron + replay của khách, hay chạy lặp đều không gửi trùng.
 *   - Cấu hình GA4 sai môi trường/thiếu → KHÔNG claim, dòng giữ nguyên 'pending'.
 *
 * Công tắc (đều phải bật): BOOKING_V2_ENABLED=1 VÀ BOOKING_RECOVERY_ENABLED=1.
 * Phạm vi: BOOKING_RECOVERY_SITES = danh sách site_id cách nhau dấu phẩy (thiếu = không quét gì).
 * Không đưa dữ liệu cá nhân vào log: chỉ số đếm.
 */

import { cfg, v2Config } from './config.js';
import { dispatchLeadEvent, ga4Config, ga4Sender } from './lead-dispatch.js';

const SITE_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const CLIENT_ID_RE = /^\d{1,20}\.\d{1,20}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const recoveryEnabled = (env) =>
  cfg(env, 'BOOKING_V2_ENABLED') === '1' && cfg(env, 'BOOKING_RECOVERY_ENABLED') === '1';

export function recoverySites(env) {
  const raw = cfg(env, 'BOOKING_RECOVERY_SITES');
  if (!raw) return [];
  return [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => SITE_RE.test(s)))].slice(0, 5);
}

function opLog(event, fields) {
  try { console.log(JSON.stringify({ src: 'lead_dispatch', event, ...fields })); } catch { /* bỏ qua */ }
}

/** Gọi RPC recover_booking_conversions; trả mảng {request_id, ga_client_id, service} đã kiểm dạng. */
export async function listRecoverable(env, siteId, fetchImpl = fetch, timeoutMs = 8000) {
  const conf = v2Config(env);
  if (conf.error) throw new Error(`config_${conf.error}_${conf.kind}`);
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/rpc/recover_booking_conversions`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json', 'Content-Profile': conf.schema, 'Accept-Profile': conf.schema,
      },
      body: JSON.stringify({ p_site_id: siteId }), signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`recover_http_${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error('recover_bad_shape');
    return rows.filter((x) => x && UUID_RE.test(String(x.request_id)) && CLIENT_ID_RE.test(String(x.ga_client_id)))
      .slice(0, 25).map((x) => ({ requestId: String(x.request_id), clientId: String(x.ga_client_id), service: x.service || null }));
  } finally { clearTimeout(t); }
}

/** Quét 1 site. Trả số đếm; không ném lỗi ra ngoài (Cron không được làm hỏng Worker). */
export async function recoverPendingConversions(env, siteId, { send, fetchImpl = fetch } = {}) {
  const out = { listed: 0, sent: 0, uncertain: 0, not_claimed: 0, errors: 0, skipped_reason: null };
  if (!recoveryEnabled(env)) { out.skipped_reason = 'disabled'; return out; }
  if (!SITE_RE.test(String(siteId))) { out.skipped_reason = 'bad_site'; return out; }
  const ga = ga4Config(env);
  if (!ga.ok) { out.skipped_reason = ga.reason; opLog('recovery_skipped', { reason: ga.reason }); return out; } // KHÔNG claim
  let rows;
  try { rows = await listRecoverable(env, siteId, fetchImpl); }
  catch (e) { out.errors++; opLog('recovery_list_error', { kind: String(e?.message || '').slice(0, 40) }); return out; }
  out.listed = rows.length;
  const sender = send || ga4Sender(env);
  for (const row of rows) { // tuần tự: không dồn dập vào GA4
    try {
      const r = await dispatchLeadEvent(env, { siteId, requestId: row.requestId, clientId: row.clientId, service: row.service }, sender);
      if (r === 'sent') out.sent++; else if (r === 'uncertain') out.uncertain++; else if (r === 'not_claimed') out.not_claimed++; else out.errors++;
    } catch { out.errors++; }
  }
  opLog('recovery_done', { listed: out.listed, sent: out.sent, uncertain: out.uncertain, not_claimed: out.not_claimed, errors: out.errors });
  return out;
}

/** Điểm vào Cron: export default { async scheduled(event, env, ctx) { ctx.waitUntil(handleScheduled(env)); } } */
export async function handleScheduled(env, opts = {}) {
  if (!recoveryEnabled(env)) return { disabled: true };
  const result = {};
  for (const site of recoverySites(env)) result[site] = await recoverPendingConversions(env, site, opts);
  return result;
}
