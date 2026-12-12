// Test sink cho biểu mẫu nhận báo giá — THAY Worker thật khi kiểm thử.
// Không gửi gì ra ngoài, ghi yêu cầu vào file JSON cục bộ.
//
//   node site/tests/lead-sink.mjs [port] [file]
//   GET  /__mode?m=ok|fail|slow|drop   đổi chế độ trả lời
//   GET  /__leads                       xem các yêu cầu đã lưu
//   POST /todaytourist/api/bookings     giống Worker: trả { ok: true }
//
// Gộp trùng phía server theo "Mã yêu cầu: TT-…" trong yeu_cau_khac
// (mô phỏng đề xuất unique(lead_id) cho Worker/Supabase).
import http from 'node:http';
import fs from 'node:fs';

const port = Number(process.argv[2] || 8787);
const file = process.argv[3] || '/tmp/lead-sink.json';
let mode = 'ok';
let leads = [];
const save = () => fs.writeFileSync(file, JSON.stringify(leads, null, 2), { mode: 0o600 });
save();

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return req.headers['sec-fetch-site'] !== 'cross-site';
  if (!['http://127.0.0.1:4321', 'http://localhost:4321'].includes(origin)) return false;
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return true;
}

http.createServer((req, res) => {
  if (!cors(req, res)) { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (url.pathname === '/__mode') { mode = url.searchParams.get('m') || 'ok'; res.end(mode); return; }
  if (url.pathname === '/__leads') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(leads)); return; }
  if (url.pathname === '/__reset') { leads = []; save(); res.end('reset'); return; }
  if (req.method === 'POST' && url.pathname === '/todaytourist/api/bookings') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (mode === 'drop') { req.socket.destroy(); return; }
      const reply = () => {
        if (mode === 'fail') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"ok":false,"error":"test"}'); return; }
        let data = {};
        try { data = JSON.parse(body); } catch { res.writeHead(400); res.end('{"ok":false}'); return; }
        if (data?.name !== 'Nguyễn Test' || !/^090000000[1-7]$/.test(String(data.phone || ''))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end('{"ok":false,"error":"synthetic_fixture_required"}');
        }
        const id = (String(data.yeu_cau_khac || '').match(/Mã yêu cầu: (TT-[\w-]+)/) || [])[1] || null;
        const dup = id && leads.some((l) => l.lead_id === id);
        if (!dup) { leads.push({ lead_id: id, received_at: new Date().toISOString(), payload: data }); save(); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, id: id, duplicate: !!dup }));
      };
      if (mode === 'slow') setTimeout(reply, 2500); else reply();
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(port, '127.0.0.1', () => console.log(`lead-sink on ${port} → ${file}`));
