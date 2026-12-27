// V303 (19/12/2026): chống tái xuất bản dữ liệu đã ẩn.
// Bước "Copy extra assets" chép nguyên content/ lên website; scripts/strip-hidden-content.mjs
// phải gỡ tour, tin tức, ý kiến khách có hidden: true khỏi BẢN CÔNG KHAI, giữ nguyên dữ liệu nguồn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { containsHidden, listJsonFiles, stripHiddenContent } from '../scripts/strip-hidden-content.mjs';

const repo = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const SOURCE = repo('content');

/** Chép mọi JSON của content/ (bỏ ảnh, video cho nhanh) sang thư mục tạm. */
function copyJsonTree(src, dst) {
  for (const f of listJsonFiles(src)) {
    const out = path.join(dst, path.relative(src, f));
    mkdirSync(path.dirname(out), { recursive: true });
    cpSync(f, out);
  }
}

function hiddenFiles(dir) {
  return readdirSync(repo(`content/vi/${dir}`))
    .filter((f) => f.endsWith('.json'))
    .filter((f) => readJson(repo(`content/vi/${dir}/${f}`)).hidden === true);
}

let pub;
let report;
let sourceSnapshot;

test.before(() => {
  sourceSnapshot = new Map(listJsonFiles(SOURCE).map((f) => [f, readFileSync(f, 'utf8')]));
  pub = mkdtempSync(path.join(tmpdir(), 'v303-pub-'));
  copyJsonTree(SOURCE, pub);
  report = stripHiddenContent(pub);
});

test.after(() => {
  if (pub) rmSync(pub, { recursive: true, force: true });
});

test('bản công khai không còn bất kỳ đối tượng hidden: true nào', () => {
  for (const f of listJsonFiles(pub)) {
    assert.equal(containsHidden(readJson(f)), false, `còn hidden:true trong ${path.relative(pub, f)}`);
  }
});

test('tệp tour và tin tức đã ẩn không có trong bản công khai, tệp đang hiện còn đủ', () => {
  for (const dir of ['tours', 'news']) {
    const hidden = new Set(hiddenFiles(dir));
    assert.ok(dir !== 'tours' || hidden.size > 0, 'phải có tour ẩn để kiểm (dữ liệu V300)');
    for (const f of readdirSync(repo(`content/vi/${dir}`)).filter((x) => x.endsWith('.json'))) {
      const out = path.join(pub, 'vi', dir, f);
      if (hidden.has(f)) {
        assert.equal(existsSync(out), false, `${dir}/${f} đã ẩn nhưng vẫn xuất bản`);
      } else {
        assert.ok(existsSync(out), `${dir}/${f} đang hiện nhưng bị gỡ`);
        assert.deepEqual(readJson(out), readJson(repo(`content/vi/${dir}/${f}`)), `${dir}/${f} hợp lệ bị đổi nội dung`);
      }
    }
  }
});

test('ý kiến khách đã ẩn bị gỡ, ý kiến đang hiện giữ nguyên', () => {
  const src = readJson(repo('content/vi/testimonials.json'));
  const out = readJson(path.join(pub, 'vi/testimonials.json'));
  const hidden = Object.keys(src.items).filter((k) => src.items[k].hidden === true);
  assert.ok(hidden.length > 0, 'phải có ý kiến khách ẩn để kiểm');
  for (const k of Object.keys(src.items)) {
    if (hidden.includes(k)) {
      assert.equal(k in out.items, false, `${k} còn trong items`);
      assert.equal(out.order.includes(k), false, `${k} còn trong order`);
      assert.equal(JSON.stringify(out).includes(k), false, `${k} còn trong testimonials.json`);
    } else {
      assert.deepEqual(out.items[k], src.items[k], `${k} đang hiện bị đổi`);
    }
  }
  assert.deepEqual(out.order, src.order.filter((k) => !hidden.includes(k)));
  assert.equal(out.count, out.order.length);
});

test('chỉ mục tour, tin tức bỏ đúng slug ẩn, giữ thứ tự slug hợp lệ', () => {
  for (const [file, dir] of [['tours.json', 'tours'], ['news.json', 'news']]) {
    const src = readJson(repo(`content/vi/${file}`));
    const out = readJson(path.join(pub, 'vi', file));
    const hidden = new Set(hiddenFiles(dir).map((f) => f.replace(/\.json$/, '')));
    assert.deepEqual(out.order, src.order.filter((s) => !hidden.has(s)), `${file} order sai`);
    if (src.count === src.order.length) assert.equal(out.count, out.order.length, `${file} count sai`);
  }
});

test('seo.json công khai không còn khóa của trang đã ẩn, khóa khác giữ nguyên', () => {
  const src = readJson(repo('content/vi/seo.json'));
  const out = readJson(path.join(pub, 'vi/seo.json'));
  const hiddenKeys = new Set([
    ...hiddenFiles('tours').map((f) => `tours/${f.replace(/\.json$/, '')}`),
    ...hiddenFiles('news').map((f) => `tin-tuc/${f.replace(/\.json$/, '')}`),
  ]);
  for (const [k, v] of Object.entries(src)) {
    if (hiddenKeys.has(k)) assert.equal(k in out, false, `seo.json còn ${k}`);
    else assert.deepEqual(out[k], v, `seo.json đổi khóa hợp lệ ${k}`);
  }
});

test('không slug ẩn nào còn trong tệp công khai dưới dạng mục danh sách', () => {
  const hidden = new Set(report.hiddenSlugs);
  const walk = (v, file) => {
    if (Array.isArray(v)) {
      for (const x of v) {
        if (typeof x === 'string') assert.equal(hidden.has(x), false, `${file} còn slug ẩn ${x}`);
        else walk(x, file);
      }
    } else if (v && typeof v === 'object') {
      for (const x of Object.values(v)) walk(x, file);
    }
  };
  for (const f of listJsonFiles(pub)) walk(readJson(f), path.relative(pub, f));
});

test('dữ liệu nguồn trong repo không bị đổi (trang quản trị vẫn bật lại được)', () => {
  for (const [f, text] of sourceSnapshot) assert.equal(readFileSync(f, 'utf8'), text, `${f} bị sửa`);
  for (const f of hiddenFiles('tours')) assert.equal(readJson(repo(`content/vi/tours/${f}`)).hidden, true);
});

test('mục ẩn kiểu mới (đối tác, mục lồng) cũng bị gỡ; slug trùng mục đang hiện thì giữ', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'v303-synth-'));
  try {
    mkdirSync(path.join(dir, 'vi/partners'), { recursive: true });
    mkdirSync(path.join(dir, 'vi/tours'), { recursive: true });
    mkdirSync(path.join(dir, 'vi/news'), { recursive: true });
    writeFileSync(path.join(dir, 'vi/partners/doi-tac-an.json'), JSON.stringify({ hidden: true, name: 'X' }));
    writeFileSync(path.join(dir, 'vi/partners/doi-tac-hien.json'), JSON.stringify({ name: 'Y' }));
    writeFileSync(path.join(dir, 'vi/tours/tour-trung-ten.json'), JSON.stringify({ name: 'tour hiện' }));
    writeFileSync(path.join(dir, 'vi/news/tour-trung-ten.json'), JSON.stringify({ hidden: true, title: 'bài ẩn' }));
    writeFileSync(path.join(dir, 'vi/partners.json'), JSON.stringify({ count: 2, order: ['doi-tac-an', 'doi-tac-hien'] }));
    writeFileSync(path.join(dir, 'vi/tours.json'), JSON.stringify({ count: 1, order: ['tour-trung-ten'] }));
    writeFileSync(path.join(dir, 'vi/news.json'), JSON.stringify({ count: 1, order: ['tour-trung-ten'] }));
    writeFileSync(
      path.join(dir, 'vi/page.json'),
      JSON.stringify({ groups: [{ slugs: ['tour-trung-ten', 'doi-tac-an'] }, { hidden: true, secret: 1 }], box: { a: { hidden: true } } }),
    );
    const r = stripHiddenContent(dir);
    assert.equal(existsSync(path.join(dir, 'vi/partners/doi-tac-an.json')), false);
    assert.ok(existsSync(path.join(dir, 'vi/partners/doi-tac-hien.json')));
    assert.ok(existsSync(path.join(dir, 'vi/tours/tour-trung-ten.json')));
    assert.deepEqual(readJson(path.join(dir, 'vi/partners.json')), { count: 1, order: ['doi-tac-hien'] });
    assert.deepEqual(readJson(path.join(dir, 'vi/tours.json')).order, ['tour-trung-ten'], 'tour hợp lệ trùng slug bài ẩn bị xóa nhầm');
    assert.deepEqual(readJson(path.join(dir, 'vi/news.json')), { count: 0, order: [] });
    assert.deepEqual(readJson(path.join(dir, 'vi/page.json')), { groups: [{ slugs: ['tour-trung-ten'] }], box: {} });
    assert.ok(r.removedFiles.includes('vi/partners/doi-tac-an.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('build.yml chạy bước gỡ dữ liệu ẩn sau khi chép content, trước khi upload/deploy', () => {
  const yml = readFileSync(repo('.github/workflows/build.yml'), 'utf8');
  const copy = yml.indexOf('cp -r ../content .astro-dist/content');
  const strip = yml.indexOf('node scripts/strip-hidden-content.mjs');
  const upload = yml.indexOf('actions/upload-pages-artifact');
  assert.ok(copy > 0, 'không thấy bước chép content');
  assert.ok(strip > copy, 'bước gỡ dữ liệu ẩn phải chạy sau bước chép content');
  assert.ok(upload > strip, 'bước gỡ dữ liệu ẩn phải chạy trước upload/deploy');
  assert.equal(yml.slice(strip).includes('cp -r ../content'), false, 'không được chép lại content sau bước gỡ');
  assert.doesNotMatch(yml.slice(yml.lastIndexOf('\n', strip), strip + 80), /continue-on-error/);
  const pkg = readJson(repo('site/package.json'));
  assert.match(pkg.scripts.build, /copy-extra-assets\.mjs && node scripts\/strip-hidden-content\.mjs/);
});

test('bản build có sẵn (.astro-dist) không chứa dữ liệu ẩn', { skip: !existsSync(repo('site/.astro-dist/content')) }, () => {
  const dist = repo('site/.astro-dist/content');
  for (const dir of ['tours', 'news']) {
    for (const f of hiddenFiles(dir)) assert.equal(existsSync(path.join(dist, 'vi', dir, f)), false, `dist còn ${dir}/${f}`);
  }
  for (const f of listJsonFiles(dist)) assert.equal(containsHidden(readJson(f)), false, `dist còn hidden:true ở ${f}`);
});
