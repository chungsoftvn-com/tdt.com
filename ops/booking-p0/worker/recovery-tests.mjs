// C11 – kiểm thử phục hồi conversion 'pending' (worker/recovery.js). CHỈ LOCAL: PostgreSQL 127.0.0.1:55432, DB tạm p0rec.
// Dùng nguyên văn 3 migration của Work + bộ gửi GA4 GIẢ LẬP. KHÔNG gọi GA4 thật, không chạm staging/production.
import fs from 'node:fs';
import pg from 'pg';
import { startShim } from './postgrest-shim.mjs';
import { handleBookingPostV2, maybeHandleBookingV2 } from '../worker/booking-v2.js';
import { recoverPendingConversions, handleScheduled, recoveryEnabled, recoverySites } from '../worker/recovery.js';

const PG = 'postgres://postgres@127.0.0.1:55432/';
if (!/^postgres:\/\/[^@/]+@127\.0\.0\.1:55432\/$/.test(PG)) { console.error('DỪNG: chỉ PostgreSQL local'); process.exit(2); }
const KEY = 'test-service-key', SITE = 'todaytourist';
const results = [];
const check = (id, name, ok, detail = '') => { results.push({ id, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ' — ' + detail : ''}`); };

const admin = new pg.Client({ connectionString: PG + 'postgres' }); await admin.connect();
await admin.query('drop database if exists p0rec'); await admin.query('create database p0rec'); await admin.end();
const db = new pg.Client({ connectionString: PG + 'p0rec' }); await db.connect();
const W = (f) => fs.readFileSync(new URL('./work-migration/' + f, import.meta.url), 'utf8');
await db.query(fs.readFileSync(new URL('./fixture-bookings.sql', import.meta.url), 'utf8'));
await db.query(W('TodayTourist_P0_Booking_Backend.sql'));
await db.query("do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$");
await db.query('grant select, insert, update on public.bookings to service_role');
await db.query(W('TodayTourist_P0_Booking_RPC_v4.sql'));
await db.query(W('TodayTourist_P0_Booking_Completion_Trigger.sql'));

const shim = await startShim({ port: 54398, pgUrl: PG + 'p0rec', apikey: KEY, role: 'service_role' });
const base = { SUPABASE_URL: 'http://127.0.0.1:54398', SUPABASE_SERVICE_ROLE_KEY: KEY, BOOKING_V2_ENABLED: '1', BOOKING_V2_RPC: 'create_booking_v2', BOOKING_V2_SCHEMA: 'todaytourist_booking_p0' };
const ga = { BOOKING_ENV: 'production', GA4_MEASUREMENT_ID: 'G-RE7QFZYFN2', GA4_API_SECRET: 'x' };
const env = { ...base, ...ga, BOOKING_RECOVERY_ENABLED: '1', BOOKING_RECOVERY_SITES: SITE };

const logs = []; const origLog = console.log;
console.log = (...a) => { const s = a.join(' '); if (s.includes('"src":"booking_v2"') || s.includes('"src":"lead_dispatch"')) logs.push(s); else origLog(...a); };

const uuid = () => crypto.randomUUID();
const body = (o = {}) => ({ request_id: uuid(), name: 'Nguyễn Văn Test', phone: '0901 234 567', email: 'test@example.com', tour_slug: 'dich-vu-thue-xe', tour_name: 'Thuê xe 29 chỗ',
  noi_khoi_hanh: 'Biên Hòa', noi_den: 'Vũng Tàu', ngay_khoi_hanh: '2026-12-20', ngay_ve: '2026-12-21', nguoi_lon: 25, tre_em: 0, em_be: 0, yeu_cau_khac: 'Đón 6h', ga_client_id: '1234567890.1700000000', ...o });
const mk = async (o) => { const b = body(o); const r = await handleBookingPostV2(b, { env, siteId: SITE, measurable: true }); return { id: b.request_id, status: r.status, b }; };
const st = async (rid) => (await db.query('select status from todaytourist_booking_p0.conversions where request_id=$1', [rid])).rows[0]?.status;
const age = (rid, min) => db.query("update todaytourist_booking_p0.conversions set updated_at = clock_timestamp() - ($2 || ' minutes')::interval where request_id=$1", [rid, String(min)]);
const nBook = async () => Number((await db.query('select count(*) n from public.bookings')).rows[0].n);
let calls = []; const sender = async (p) => { calls.push(p.events[0].params.request_id); await new Promise((r) => setTimeout(r, 20)); return { ok: true, status: 204, validated: true }; };
const failSender = async (p) => { calls.push(p.events[0].params.request_id); return { ok: false, status: 500, validated: false, reason: 'collect_http_error' }; };

// R1 công tắc tắt
{ const a = await mk(); await age(a.id, 30); calls = []; const c0 = shim.calls();
  const noFlag = await recoverPendingConversions({ ...env, BOOKING_RECOVERY_ENABLED: undefined }, SITE, { send: sender });
  const noV2 = await recoverPendingConversions({ ...env, BOOKING_V2_ENABLED: '0' }, SITE, { send: sender });
  const sch = await handleScheduled({ ...env, BOOKING_RECOVERY_SITES: '' }, { send: sender });
  check('R1', 'Công tắc tắt (thiếu BOOKING_RECOVERY_ENABLED / BOOKING_V2_ENABLED=0 / không khai site) → không gọi RPC, không gửi, vẫn pending',
    noFlag.skipped_reason === 'disabled' && noV2.skipped_reason === 'disabled' && Object.keys(sch).length === 0 && calls.length === 0 && await st(a.id) === 'pending' && shim.calls() === c0, `calls=${calls.length}`); }

// R2 pending còn mới (<5 phút) không bị gửi; pending cũ (>5 phút) gửi đúng 1 lần; chạy lại không gửi nữa
await db.query("delete from todaytourist_booking_p0.conversions where status='pending'").catch(() => {});
{ const fresh = await mk(); const old = await mk(); await age(old.id, 6); calls = [];
  const bk = await nBook();
  const r1 = await recoverPendingConversions(env, SITE, { send: sender });
  const r2 = await recoverPendingConversions(env, SITE, { send: sender });
  check('R2', 'Pending cũ >5 phút → gửi đúng 1 lần, thành sent; pending mới giữ nguyên; chạy lại không gửi thêm; số booking không đổi',
    r1.sent === 1 && r2.listed === 0 && calls.length === 1 && calls[0] === old.id && await st(old.id) === 'sent' && await st(fresh.id) === 'pending' && await nBook() === bk, JSON.stringify(r1)); }

// R3 chạy song song 3 Cron + replay của khách (Worker thật) → vẫn chỉ 1 lần gửi
{ const a = await mk(); await age(a.id, 10); calls = [];
  const ctx = { jobs: [], waitUntil(p) { this.jobs.push(p); } };
  const rep = maybeHandleBookingV2(a.b, { env, siteId: SITE, ctx, send: sender }).then(async (r) => { await Promise.all(ctx.jobs); return r; });
  const rs = await Promise.all([recoverPendingConversions(env, SITE, { send: sender }), recoverPendingConversions(env, SITE, { send: sender }), recoverPendingConversions(env, SITE, { send: sender }), rep]);
  const mine = calls.filter((x) => x === a.id).length;
  check('R3', '3 Cron chạy song song + replay của khách cho cùng request → đúng 1 lượt gửi GA4, trạng thái cuối sent', mine === 1 && await st(a.id) === 'sent' && rs[3].status === 200, `lượt gửi=${mine}`); }

// R4 sending kẹt >10 phút → uncertain, KHÔNG gửi lại; sending mới (<10 phút) giữ nguyên
{ const stale = await mk(); const fresh = await mk();
  for (const x of [stale, fresh]) { await db.query('begin'); await db.query('set local session_replication_role = replica'); await db.query("update todaytourist_booking_p0.conversions set status='sending' where request_id=$1", [x.id]); await db.query('commit'); }
  await age(stale.id, 15); await age(fresh.id, 2); calls = [];
  await recoverPendingConversions(env, SITE, { send: sender });
  check('R4', 'Sending kẹt >10 phút → uncertain (không gửi lại, vì GA4 có thể đã nhận); sending <10 phút giữ nguyên', await st(stale.id) === 'uncertain' && await st(fresh.id) === 'sending' && !calls.includes(stale.id) && !calls.includes(fresh.id)); }

// R5 cấu hình GA4 sai/thiếu → không claim, pending giữ nguyên để chạy lại khi cấu hình đúng
{ const a = await mk(); await age(a.id, 20); calls = [];
  const bad = [
    { ...env, GA4_API_SECRET: '' },
    { ...env, BOOKING_ENV: 'staging' }, // staging + mã production
    { ...env, BOOKING_ENV: undefined },
    { ...env, BOOKING_ENV: 'production', GA4_MEASUREMENT_ID: 'G-Q7L13XKS6N' }, // production + mã không phải production
  ];
  const rs = []; for (const e of bad) rs.push(await recoverPendingConversions(e, SITE, { send: sender }));
  const stillPending = await st(a.id) === 'pending';
  const ok = await recoverPendingConversions(env, SITE, { send: sender });
  check('R5', '4 cấu hình GA4 sai môi trường/thiếu → 0 gửi, 0 claim, vẫn pending; cấu hình đúng → gửi 1 lần',
    rs.every((r) => r.listed === 0 && r.skipped_reason) && stillPending && calls.length === 1 && ok.sent === 1, rs.map((r) => r.skipped_reason).join(',')); }

// R6 gửi lỗi → uncertain, lần Cron sau không gửi lại
{ const a = await mk(); await age(a.id, 8); calls = [];
  const r1 = await recoverPendingConversions(env, SITE, { send: failSender });
  const r2 = await recoverPendingConversions(env, SITE, { send: sender });
  check('R6', 'GA4 lỗi 5xx → uncertain, Cron sau KHÔNG gửi lại (tối đa một lần)', r1.uncertain === 1 && await st(a.id) === 'uncertain' && r2.listed === 0 && calls.filter((x) => x === a.id).length === 1); }

// R7 lỗi RPC/backend → không ném lỗi, không gửi
{ const a = await mk(); await age(a.id, 8); calls = []; shim.setMode('fail500');
  const r = await recoverPendingConversions(env, SITE, { send: sender }); shim.setMode('ok');
  check('R7', 'RPC lỗi 500 → trả errors=1, không ném lỗi ra Worker, không gửi; sau khi RPC khỏe lại thì phục hồi', r.errors === 1 && calls.length === 0 && await st(a.id) === 'pending' && (await recoverPendingConversions(env, SITE, { send: sender })).sent === 1); }

// R8 giới hạn lô 25 dòng/lần; lần sau xử lý tiếp phần còn lại
await db.query("update todaytourist_booking_p0.conversions set status='skipped' where status='pending'").catch(() => {});
{ const ids = []; for (let i = 0; i < 30; i++) { const x = await mk(); ids.push(x.id); await age(x.id, 9); } calls = [];
  const r1 = await recoverPendingConversions(env, SITE, { send: sender }); const r2 = await recoverPendingConversions(env, SITE, { send: sender });
  check('R8', '30 pending → lần 1 tối đa 25, lần 2 nốt 5; mỗi request đúng 1 lượt gửi', r1.listed === 25 && r2.listed === 5 && new Set(calls).size === 30 && calls.length === 30, `${r1.listed}+${r2.listed}`); }

// R9 site_id lạ/không khai → không quét; chuỗi tấn công bị loại
{ const s = recoverySites({ BOOKING_RECOVERY_SITES: ' todaytourist , ../x, A B, ok-site,todaytourist ' });
  const bad = await recoverPendingConversions(env, "x'; drop table y;--", { send: sender });
  check('R9', 'Danh sách site được lọc theo regex, loại trùng; site_id bất hợp lệ không được quét', JSON.stringify(s) === '["todaytourist","ok-site"]' && bad.skipped_reason === 'bad_site' && recoveryEnabled(env)); }

// R10 log không PII
{ const pii = logs.filter((l) => /0901 ?234 ?567|Nguyễn|test@example|Vũng Tàu|Biên Hòa|1234567890\.1700000000/.test(l));
  check('R10', `Toàn bộ ${logs.length} dòng log không chứa SĐT, tên, email, tuyến, ga_client_id`, pii.length === 0, `${pii.length} vi phạm`); }

// R11 payload gửi đi không có PII (đối chiếu cố định từ buildLeadPayload qua sender)
{ const a = await mk(); await age(a.id, 7); let payload = null;
  await recoverPendingConversions(env, SITE, { send: async (p) => { payload = p; return { ok: true, status: 204, validated: true }; } });
  const s = JSON.stringify(payload);
  check('R11', 'Payload phục hồi chỉ gồm client_id, request_id, lead_source, service (đúng 3 tham số, không PII)', Object.keys(payload.events[0].params).sort().join() === 'lead_source,request_id,service' && !/Nguyễn|0901|example\.com|Vũng/.test(s) && payload.events[0].params.service === 'thue-xe', s.slice(0, 120)); }

console.log = origLog;
await shim.close(); await db.end();
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} PASS`);
process.exit(pass === results.length ? 0 : 1);
