/** Đọc biến môi trường Worker an toàn (bản 4a): trim; rỗng/chỉ khoảng trắng/không phải chuỗi → null (= thiếu cấu hình). */
export function cfg(env, key) {
  const v = env ? env[key] : undefined;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
}
/** Tên hàm/schema PostgreSQL hợp lệ cho URL PostgREST (chặn '/', ';', khoảng trắng, chữ hoa…). */
export const PG_IDENT_RE = /^[a-z_][a-z0-9_]{0,62}$/;
/** Trả { rpc, schema } hoặc { error: 'BOOKING_V2_RPC' | 'BOOKING_V2_SCHEMA', kind: 'missing'|'invalid' }. */
export function v2Config(env) {
  const rpc = cfg(env, 'BOOKING_V2_RPC'), schema = cfg(env, 'BOOKING_V2_SCHEMA');
  if (!rpc) return { error: 'BOOKING_V2_RPC', kind: 'missing' };
  if (!PG_IDENT_RE.test(rpc)) return { error: 'BOOKING_V2_RPC', kind: 'invalid' };
  if (!schema) return { error: 'BOOKING_V2_SCHEMA', kind: 'missing' };
  if (!PG_IDENT_RE.test(schema)) return { error: 'BOOKING_V2_SCHEMA', kind: 'invalid' };
  return { rpc, schema };
}
