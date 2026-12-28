import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `desc` of a tour is reused for <meta description>, og:description, twitter:description,
// the page intro and JSON-LD Product.description. A price hard-coded in `desc` that differs
// from the data the page shows (price, package table) produced the V287 mismatch.
//
// Rules checked for every tour (validateTour):
//  1. Every tour amount in `desc` must exist in the tour's own price data: `price`,
//     `offer_package_prices`, or a content[] table whose header mentions "Giá".
//     (So a wrong 2nd or 3rd package price is caught, not only the lowest one.)
//  2. The lowest tour amount in `desc` must equal the amount in `price`.
//  3. When `price` has no number (e.g. "Liên hệ báo giá"), `desc` must contain no amount.
//  4. Amounts in a clause that is clearly about a private car ("xe riêng", "thuê xe") are not
//     tour prices: they are skipped by rule 2, but must still appear somewhere in the tour's
//     content[], otherwise they are reported.
// The safest practice is still to keep prices out of `desc`.

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '../../content/vi/tours');
const orderFile = path.join(here, '../../content/vi/tours.json');

// Exceptions approved for V295 (Bình Ba / Bình Hưng are out of scope). The approved list is
// written out a second time in the test below, so adding or removing a slug here fails the test.
const KNOWN_PENDING = new Set([
  'tour-dao-binh-ba-2n2d',
  'tour-dao-binh-ba-ninh-chu-2n2d',
  'tour-dao-binh-hung-ninh-chu-2n2d',
  'tour-dao-binh-hung-ninh-chu-3n2d',
]);

const ALLOWED_PHONES = new Set(['0902898726', '0913787647']);
const PRIVATE_CAR = /xe riêng|thuê (?:nguyên )?xe/i;

export function amounts(text = '') {
  const s = String(text ?? '');
  const out = (s.match(/\d{1,3}(?:\.\d{3})+/g) || []).map((x) => Number(x.replaceAll('.', '')));
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*triệu/gi)) out.push(Math.round(Number(m[1].replace(',', '.')) * 1e6));
  return out;
}

const blocks = (t) => (Array.isArray(t.content) ? t.content.filter((b) => b && typeof b === 'object') : []);

// Amounts that appear in price tables (a table whose header cell mentions "Giá").
export function priceTableAmounts(t) {
  const out = [];
  for (const b of blocks(t)) {
    for (const table of String(b.html ?? '').match(/<table[\s\S]*?<\/table>/gi) || []) {
      if (/<th[^>]*>[\s\S]*?giá/i.test(table)) out.push(...amounts(table.replace(/<[^>]+>/g, ' ')));
    }
  }
  return out;
}

export function referencePrices(t) {
  const pk = Array.isArray(t.offer_package_prices) ? t.offer_package_prices.flatMap((x) => (typeof x === 'number' ? [x] : amounts(x))) : [];
  return new Set([...amounts(t.price), ...pk, ...priceTableAmounts(t)]);
}

// Split `desc` into tour amounts and private-car amounts (only when the clause is explicit).
export function classifyDescAmounts(desc = '') {
  const tour = [];
  const car = [];
  for (const clause of String(desc).split(/,\s|[;·]|\.\s/)) {
    (PRIVATE_CAR.test(clause) ? car : tour).push(...amounts(clause));
  }
  return { tour, car };
}

export function validateTour(t) {
  const failures = [];
  const { tour, car } = classifyDescAmounts(t.desc);
  const ref = referencePrices(t);
  const inPrice = amounts(t.price);
  for (const a of new Set(tour)) {
    if (!ref.has(a)) failures.push(`desc has ${a} which is not in price/offer_package_prices/price table`);
  }
  if (tour.length) {
    if (!inPrice.length) failures.push(`price "${t.price}" is not numeric but desc has ${tour.join(', ')}`);
    else if (Math.min(...tour) !== inPrice[0]) failures.push(`price ${inPrice[0]} but desc lowest ${Math.min(...tour)}`);
  }
  const content = new Set(blocks(t).flatMap((b) => amounts(JSON.stringify(b))));
  for (const a of new Set(car)) {
    if (!ref.has(a) && !content.has(a)) failures.push(`private-car amount ${a} in desc is not found in content[]`);
  }
  return failures;
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
const tours = files.map((f) => ({
  slug: f.replace(/\.json$/, ''),
  ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
}));

test('every tour file is loaded: directory matches content/vi/tours.json order', (t) => {
  const order = JSON.parse(fs.readFileSync(orderFile, 'utf8')).order;
  assert.equal(tours.length, files.length);
  assert.equal(tours.length, order.length, `tours dir has ${tours.length} files, tours.json lists ${order.length}`);
  assert.deepEqual(tours.map((x) => x.slug).sort(), [...order].sort());
  assert.ok(tours.length >= 149, `expected >=149 tours, got ${tours.length}`);
  t.diagnostic(`tour files checked: ${tours.length}`);
});

test('KNOWN_PENDING is locked to exactly the 4 approved slugs', () => {
  const approved = [
    'tour-dao-binh-ba-2n2d',
    'tour-dao-binh-ba-ninh-chu-2n2d',
    'tour-dao-binh-hung-ninh-chu-2n2d',
    'tour-dao-binh-hung-ninh-chu-3n2d',
  ];
  assert.equal(KNOWN_PENDING.size, 4);
  assert.deepEqual([...KNOWN_PENDING].sort(), [...approved].sort());
});

test('every KNOWN_PENDING tour exists and still fails validation', () => {
  for (const slug of KNOWN_PENDING) {
    const t = tours.find((x) => x.slug === slug);
    assert.ok(t, `${slug} not found`);
    assert.ok(validateTour(t).length > 0, `${slug} is fixed: remove it from KNOWN_PENDING`);
  }
});

test('desc amounts agree with price data in all tours', (t) => {
  const failures = [];
  let withAmounts = 0;
  let checked = 0;
  for (const tour of tours) {
    if (KNOWN_PENDING.has(tour.slug)) continue;
    checked += 1;
    if (amounts(tour.desc).length) withAmounts += 1;
    for (const f of validateTour(tour)) failures.push(`${tour.slug}: ${f}`);
  }
  t.diagnostic(`validated ${checked} of ${tours.length} tours (${tours.length - checked} pending exceptions); ${withAmounts} have amounts in desc; failing: ${new Set(failures.map((x) => x.split(':')[0])).size}`);
  assert.deepEqual(failures, []);
});

test('desc only uses the standard public phone numbers and no personal names', () => {
  const failures = [];
  for (const tour of tours) {
    const desc = tour.desc || '';
    for (const m of desc.matchAll(/0\d{3}[ .]?\d{3}[ .]?\d{3}/g)) {
      if (!ALLOWED_PHONES.has(m[0].replace(/[ .]/g, ''))) failures.push(`${tour.slug}: phone ${m[0]}`);
    }
    if (/Anh Văn|Mr\.?\s*Văn|Giám đốc/i.test(desc)) failures.push(`${tour.slug}: personal name/title in desc`);
  }
  assert.deepEqual(failures, []);
});

// ---- validator behaviour on synthetic tours (no repo data involved) ----
const table = (...cells) => ({ type: 'html', html: `<table><thead><tr><th>Gói</th><th>Giá/khách</th></tr></thead><tbody>${cells.map((c) => `<tr><td>x</td><td>${c}</td></tr>`).join('')}</tbody></table>` });
const pkg = (desc, over = {}) => ({ price: '750.000đ/khách', desc, content: [table('750.000đ', '840.000đ', '890.000đ')], ...over });

test('validator: all packages in desc match the table', () => {
  assert.deepEqual(validateTour(pkg('3 gói 750.000đ · 840.000đ · 890.000đ/khách, chưa VAT.')), []);
});

test('validator: wrong 2nd package price is reported', () => {
  const f = validateTour(pkg('3 gói 750.000đ · 850.000đ · 890.000đ/khách.'));
  assert.equal(f.length, 1);
  assert.match(f[0], /850000/);
});

test('validator: wrong 3rd package price is reported', () => {
  const f = validateTour(pkg('3 gói 750.000đ · 840.000đ · 990.000đ/khách.'));
  assert.equal(f.length, 1);
  assert.match(f[0], /990000/);
});

test('validator: wrong lowest price is reported even if it sits in the table', () => {
  const f = validateTour(pkg('Từ 840.000đ/khách.'));
  assert.ok(f.some((x) => /lowest 840000/.test(x)));
});

test('validator: stale single price is reported (V287 case)', () => {
  const f = validateTour({ price: '2.990.000đ/khách', desc: 'Tour Nha Trang. Giá 4.250.000đ.', content: [] });
  assert.equal(f.length, 2);
});

test('validator: desc without amounts passes', () => {
  assert.deepEqual(validateTour({ price: '2.990.000đ/khách', desc: 'Tour Nha Trang. Hotline 0913 787 647.', content: [] }), []);
});

test('validator: price "Liên hệ báo giá" allows no amount in desc', () => {
  assert.deepEqual(validateTour({ price: 'Liên hệ báo giá', desc: 'Tour trăng mật Đà Lạt.', content: [] }), []);
  const f = validateTour({ price: 'Liên hệ báo giá', desc: 'Giá từ 9.390.000đ/khách.', content: [] });
  assert.ok(f.some((x) => /not numeric/.test(x)));
});

test('validator: private-car price is not a tour price', () => {
  const base = { price: '1.850.000đ/khách', content: [table('1.850.000đ'), { type: 'p', text: 'Xe riêng 2.600.000đ/khách' }] };
  assert.deepEqual(validateTour({ ...base, desc: 'Từ 1.850.000đ/khách, xe riêng 2.600.000đ/khách.' }), []);
  // a private-car amount lower than the tour price no longer breaks the "lowest" rule
  const low = { price: '1.850.000đ/khách', content: [table('1.850.000đ'), { type: 'p', text: 'Xe riêng 1.500.000đ' }] };
  assert.deepEqual(validateTour({ ...low, desc: 'Từ 1.850.000đ/khách, xe riêng 1.500.000đ.' }), []);
  // but a private-car amount that is not in the content is still reported
  const f = validateTour({ ...base, desc: 'Từ 1.850.000đ/khách, xe riêng 3.100.000đ/khách.' });
  assert.equal(f.length, 1);
  assert.match(f[0], /private-car amount 3100000/);
});

test('validator: "triệu" amounts are normalised', () => {
  assert.deepEqual(validateTour({ price: 'Tham khảo 76.900.000đ/khách', desc: 'Giá tham khảo 76,9 triệu.', content: [] }), []);
});
