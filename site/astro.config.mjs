import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

import cloudflare from "@astrojs/cloudflare";

// Astro writes the site into `.astro-dist/`.
// GitHub Pages CI (../.github/workflows/build.yml) uploads `.astro-dist`
// sau khi copy `../content` + `../layouts` vào output.
export default defineConfig({
  site: 'https://todaytourist.com',
  outDir: './.astro-dist',

  // Mọi URL công khai đều kết thúc bằng '/'. Cùng với build.format='directory'
  // điều này loại bỏ các redirect 301 khi click link nội bộ
  // (vd '/vi/tours' -> '/vi/tours/') và giữ canonical khớp với URL thật.
  trailingSlash: 'always',

  build: {
    format: 'directory',
    // V107: nhúng CSS vào HTML để bỏ 3 file CSS chặn hiển thị (PageSpeed mobile: FCP/LCP chậm do CSS).
    inlineStylesheets: 'always',
  },

  vite: {
    plugins: [tailwindcss()],
  },

  adapter: cloudflare()
});