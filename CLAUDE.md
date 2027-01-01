# CLAUDE.md – bản đồ kỹ thuật repo tdt.com

Website tĩnh todaytourist.com: Astro 5 + Tailwind 4, nội dung JSON.
Repo công khai: không ghi token, giá nội bộ hay dữ liệu khách vào đây.

## Tải repo cho nhẹ (bản đầy đủ khoảng 1,1 GB)

    git clone --depth 1 --filter=blob:none --sparse https://github.com/chungsoftvn-com/tdt.com
    cd tdt.com
    git sparse-checkout set .github docs site layouts/layout2_datviet content/vi/tours

Các tệp nằm trực tiếp trong `content/` và `content/vi/` được tải kèm.
Cần thêm thư mục: `git sparse-checkout add <đường dẫn>`.

## Không quét, không đọc hàng loạt

- `content/vi/images/` (hàng nghìn ảnh, hơn 500 MB)
- `content/vi/news/` (hàng trăm bài): chỉ mở đúng `<slug>.json` cần sửa
- `content/vi/seo.json`, `content/vi/testimonials.json` (tệp lớn): tìm bằng `grep`/`jq`

## Bản đồ

| Cần sửa | Ở đâu |
|---|---|
| Trang, component, CSS theme | `layouts/layout2_datviet/{pages,components,styles}` |
| SEO, JSON-LD | `site/src/lib/seo.js` |
| Liên hệ, pháp lý dùng chung | `site/src/lib/december-site.js` |
| Đọc nội dung, schema trang | `site/src/lib/content.js`, `pageschema.js` |
| CSS chung | `site/src/styles/global.css`, `fonts.css` |
| Tour | `content/vi/tours/<slug>.json`, thứ tự ở `content/vi/tours.json` |
| Theme đang bật | `content/site.json` |
| Build, deploy | `.github/workflows/build.yml`, `site/scripts/` |

## Quy tắc layout

- Chỉ sửa giao diện trong `layouts/layout2_datviet/`.
- KHÔNG sửa `site/src/pages` và `site/src/components`: `scripts/copy-layout.mjs`
  xóa rồi chép đè khi build. Bản đang nằm trong git là bản cũ.
- Sau khi build thử, không commit thay đổi sinh ra ở hai thư mục đó.
- `layouts/layout1_xugawear.vercel.app/` là theme cũ, không dùng.

## Khóa trang SEO

- Từ 01/01/2027 chủ repo bỏ khóa trang: không còn trang nào bị khóa, không chờ mốc
  khóa (kể cả quy ước 16 trang chủ lực và "file sửa trong 14 ngày"). Vẫn không đổi URL.
- `site/scripts/tet-2027-seo-locks.json` giữ lại cho script và test, mọi ngày (29/12/2026) đã qua.

## Build và kiểm tra (chạy trong `site/`, Node 22)

    npm ci
    node --test tests/*.test.mjs
    node scripts/copy-layout.mjs && npm run build:astro

Bản sparse thiếu bài viết và ảnh: build không đầy đủ, 1 test ảnh trong
`contact-images.test.mjs` sẽ báo lỗi. Muốn build/test đủ: `git sparse-checkout disable`.

## Deploy

- Đẩy lên `main` là tự build và đưa lên GitHub Pages; CI không chạy test.
- Lần đẩy mới sẽ hủy lần build đang chạy, nên chờ build xong mới đẩy tiếp.
- Trang quản trị cũng commit thẳng vào `main`: `git pull --rebase` trước khi đẩy.
- Làm trên nhánh riêng; chỉ merge vào `main` khi chủ repo duyệt.
- Không dùng `npm run deploy` (wrangler): bản chính thức đi qua GitHub Pages.
