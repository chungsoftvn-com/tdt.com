"""Kiểm thử landing + LeadForm với test sink (KHÔNG dùng Worker/CRM thật).

Chạy:
  node site/tests/lead-sink.mjs 8787 /tmp/lead-sink.json &
  (cd site/.astro-dist && python3 -m http.server 4321 &)   # build với PUBLIC_LEAD_ENDPOINT=http://127.0.0.1:8787/todaytourist/api/bookings
  python3 site/tests/landing-e2e.py [outdir]
"""
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright

BASE = 'http://127.0.0.1:4321/vi/cho-thue-xe/'
SINK = 'http://127.0.0.1:8787'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/lp-shots'
PII = ['Nguyễn Test', '0900000001', '0900000002', '0900000003', '0900000004', '0900000005', '0900000006', '0900000007']
results = []


def sink(path):
    return urllib.request.urlopen(SINK + path).read().decode()


def leads():
    return json.loads(sink('/__leads'))


def lead_events(page):
    return page.evaluate("""() => (window.dataLayer||[]).map(a => Array.from(a||[]))
        .filter(a => a[0]==='event' && a[1]==='generate_lead').map(a => a[2])""")


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + detail if detail else ''))


def fill(page, phone, option=None, date='2027-01-15'):
    page.fill('form.lead-form [name=name]', 'Nguyễn Test')
    page.fill('form.lead-form [name=phone]', phone)
    if option:
        page.select_option('form.lead-form [name=option]', option)
    page.fill('form.lead-form [name=pickup]', 'Biên Hòa (TEST)')
    page.fill('form.lead-form [name=route]', 'Biên Hòa – Vũng Tàu (TEST)')
    page.fill('form.lead-form [name=date_from]', date)
    page.fill('form.lead-form [name=people]', '15')


def msg(page):
    return page.inner_text('form.lead-form .lead-msg')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    def ctx(mobile=False):
        c = browser.new_context(viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 900},
                                device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, locale='vi-VN')
        # Chặn mọi tên miền ngoài (gtag, font, Facebook…) — chỉ local.
        c.route('**/*', lambda r: r.continue_() if r.request.url.startswith(('http://127.0.0.1', 'data:', 'blob:')) else r.abort())
        return c

    # ---------- Ảnh giao diện ----------
    for mobile, tag in [(False, 'desktop'), (True, 'mobile')]:
        c = ctx(mobile); pg = c.new_page(); pg.goto(BASE, wait_until='domcontentloaded'); pg.wait_for_timeout(1200)
        pg.evaluate("document.querySelectorAll('[data-reveal]').forEach(e=>e.classList.add('is-revealed'))")
        pg.screenshot(path=f'{OUT}/{tag}-first-screen.png')
        pg.screenshot(path=f'{OUT}/{tag}-full.png', full_page=True)
        pg.locator('#bao-gia').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
        pg.screenshot(path=f'{OUT}/{tag}-form.png')
        c.close()

    # ---------- T1: CTA chọn loại xe + gửi thành công ----------
    sink('/__reset'); sink('/__mode?m=ok')
    c = ctx(True); pg = c.new_page(); pg.goto(BASE + '?gclid=TEST-GCLID-123&utm_source=google&utm_medium=cpc&utm_campaign=thue-xe-test')
    pg.locator('#xe-29-cho a[data-lead-option]').evaluate('e => e.click()'); pg.wait_for_timeout(500)
    sel = pg.eval_on_selector('form.lead-form [name=option]', 'e => e.value')
    check('T1a CTA "Báo giá xe 29 chỗ" chọn sẵn loại xe trong form', sel == '29-cho', sel)
    fill(pg, '0900000001')
    pg.click('form.lead-form .lead-submit'); pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)')
    m = msg(pg); L = leads(); ev = lead_events(pg)
    check('T1b Gửi thành công → báo thành công kèm mã', 'Mã yêu cầu: TT-' in m, m[:90])
    check('T1c Test sink lưu đúng 1 bản ghi', len(L) == 1, f'{len(L)} bản ghi')
    check('T1d generate_lead phát đúng 1 lần', len(ev) == 1, json.dumps(ev, ensure_ascii=False))
    evs = json.dumps(ev, ensure_ascii=False)
    check('T1e generate_lead KHÔNG chứa tên/SĐT/ghi chú/gclid', not any(x in evs for x in PII + ['TEST-GCLID', 'Vũng Tàu']), evs)
    note = L[0]['payload']['yeu_cau_khac'] if L else ''
    check('T1f CRM nhận gclid + UTM + mã yêu cầu + trang gửi', all(x in note for x in ['gclid=TEST-GCLID-123', 'utm_source=google', 'Mã yêu cầu: TT-', '/vi/cho-thue-xe/']), note.replace('\n', ' / '))
    check('T1g Ánh xạ booking: tour_name/loai_tour/nguoi_lon', L and L[0]['payload']['tour_name'] == 'Thuê xe – Xe 29 chỗ' and L[0]['payload']['nguoi_lon'] == '15', L and L[0]['payload']['tour_name'])
    check('T1h lead_id trong GA4 = lead_id trong CRM', L and ev and ev[0].get('lead_id') == L[0]['lead_id'], f"{ev and ev[0].get('lead_id')} / {L and L[0]['lead_id']}")

    # ---------- T2: Gửi lại cùng nội dung sau khi đã thành công ----------
    fill(pg, '0900000001', '29-cho')
    pg.click('form.lead-form .lead-submit'); pg.wait_for_timeout(800)
    check('T2 Gửi lại cùng SĐT+xe+ngày trong 30 phút → không tạo bản ghi mới', len(leads()) == 1 and len(lead_events(pg)) == 1 and 'đã được gửi' in msg(pg), msg(pg)[:90])
    pg.screenshot(path=f'{OUT}/test-duplicate-message.png'); c.close()

    # ---------- T3: Double-click khi backend chậm ----------
    sink('/__reset'); sink('/__mode?m=slow')
    c = ctx(); pg = c.new_page(); pg.goto(BASE); fill(pg, '0900000002', '16-cho')
    pg.dblclick('form.lead-form .lead-submit'); pg.click('form.lead-form .lead-submit', force=True)
    pg.press('form.lead-form [name=name]', 'Enter')
    pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)', timeout=10000); pg.wait_for_timeout(500)
    check('T3 Double-click + Enter khi đang gửi → 1 bản ghi, 1 generate_lead', len(leads()) == 1 and len(lead_events(pg)) == 1, f'{len(leads())} bản ghi / {len(lead_events(pg))} sự kiện')
    c.close()

    # ---------- T4: Mất kết nối rồi gửi lại ----------
    sink('/__reset'); sink('/__mode?m=drop')
    c = ctx(); pg = c.new_page(); pg.goto(BASE); fill(pg, '0900000003', '45-cho')
    pg.click('form.lead-form .lead-submit'); pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)', timeout=20000)
    m = msg(pg); kept = pg.input_value('form.lead-form [name=phone]')
    check('T4a Mất kết nối → báo lỗi, KHÔNG phát generate_lead, giữ dữ liệu form', 'Mất kết nối' in m and len(lead_events(pg)) == 0 and kept == '0900000003', m[:80])
    pg.screenshot(path=f'{OUT}/test-network-error.png')
    sink('/__mode?m=ok'); pg.click('form.lead-form .lead-submit'); pg.wait_for_timeout(1500)
    L = leads(); ev = lead_events(pg)
    check('T4b Gửi lại → 1 bản ghi, 1 sự kiện, cùng mã yêu cầu', len(L) == 1 and len(ev) == 1 and ev[0]['lead_id'] == L[0]['lead_id'], f"{len(L)} / {len(ev)} / {L and L[0]['lead_id']}")
    c.close()

    # ---------- T5: Backend lỗi 500 ----------
    sink('/__reset'); sink('/__mode?m=fail')
    c = ctx(); pg = c.new_page(); pg.goto(BASE); fill(pg, '0900000004', 'giuong-nam')
    pg.click('form.lead-form .lead-submit'); pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)')
    check('T5 Backend trả 500 → báo lỗi, 0 generate_lead', 'Chưa gửi được' in msg(pg) and len(lead_events(pg)) == 0, msg(pg)[:80])
    c.close()

    # ---------- T6: Kiểm tra dữ liệu bắt buộc ----------
    sink('/__reset'); sink('/__mode?m=ok')
    c = ctx(); pg = c.new_page(); pg.goto(BASE)
    pg.click('form.lead-form .lead-submit'); pg.wait_for_timeout(300); m1 = msg(pg)
    pg.fill('form.lead-form [name=name]', 'Nguyễn Test'); pg.fill('form.lead-form [name=phone]', '123'); pg.click('form.lead-form .lead-submit'); pg.wait_for_timeout(300); m2 = msg(pg)
    check('T6 Thiếu tên / SĐT sai → báo lỗi, không gửi', 'họ tên' in m1 and 'hợp lệ' in m2 and len(leads()) == 0, f'{m1} | {m2}')
    c.close()

    # ---------- T7: Gửi thật 2 yêu cầu khác nhau → 2 bản ghi ----------
    sink('/__reset')
    c = ctx(); pg = c.new_page(); pg.goto(BASE)
    fill(pg, '0900000005', '16-cho'); pg.click('form.lead-form .lead-submit'); pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)')
    fill(pg, '0900000006', '45-cho'); pg.click('form.lead-form .lead-submit'); pg.wait_for_selector('form.lead-form .lead-msg:not(.hidden)')
    L = leads()
    check('T7 Hai khách khác nhau → 2 bản ghi, 2 mã khác nhau', len(L) == 2 and L[0]['lead_id'] != L[1]['lead_id'] and len(lead_events(pg)) == 2, f'{len(L)} bản ghi')
    c.close()

    # ---------- T8: Click gọi / Zalo vẫn đo bằng sự kiện cũ ----------
    c = ctx(True); pg = c.new_page(); pg.goto(BASE)
    pg.evaluate("document.querySelectorAll('a[href^=\"tel:\"],a[href*=\"zalo.me\"]').forEach(a=>a.addEventListener('click',e=>e.preventDefault()))")
    # Thanh nổi mobile chỉ còn Zalo + Báo giá (từ 13/12): đo cuộc gọi trên nút Gọi trong thân trang.
    pg.locator('main a[href^="tel:"]').first.evaluate('e => e.click()'); pg.locator('.lp-sticky a[href*="zalo.me"]').evaluate('e => e.click()')
    names = pg.evaluate("(window.dataLayer||[]).map(a=>Array.from(a||[])).filter(a=>a[0]==='event').map(a=>a[1])")
    check('T8 Mobile: nút Gọi trong trang → call_click, Zalo thanh nổi → zalo_click', names.count('call_click') == 1 and names.count('zalo_click') == 1, ','.join(names))
    c.close()
    browser.close()

passed = sum(1 for r in results if r[1])
print(f'\n{passed}/{len(results)} PASS')
json.dump([{'test': n, 'pass': ok, 'detail': d} for n, ok, d in results], open(f'{OUT}/results.json', 'w'), ensure_ascii=False, indent=2)

sys.exit(0 if passed == len(results) else 1)
