import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `desc` of a tour is reused for <meta description>, og:description, twitter:description,
// the page intro and JSON-LD Product.description. A price hard-coded in `desc` that differs
// from the `price` field (the one shown in Body and JSON-LD Offer) produced the V287 mismatch.
// Rule: every amount written in `desc` must be consistent with `price`
// (the lowest amount in `desc` equals the amount in `price`; no amount at all when `price` is
// not numeric). The safest practice is to keep prices out of `desc` altogether.

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../content/vi/tours');

// Known pending (V295 scope excluded Bình Ba / Bình Hưng). Remove each slug once its `desc` is fixed.
const KNOWN_PENDING = new Set([
  'tour-dao-binh-ba-2n2d',
  'tour-dao-binh-ba-ninh-chu-2n2d',
  'tour-dao-binh-hung-ninh-chu-2n2d',
  'tour-dao-binh-hung-ninh-chu-3n2d',
]);

const ALLOWED_PHONES = new Set(['0902898726', '0913787647']);

export function amounts(text = '') {
  const out = (text.match(/\d{1,3}(?:\.\d{3})+/g) || []).map((x) => Number(x.replaceAll('.', '')));
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*triệu/gi)) out.push(Math.round(Number(m[1].replace(',', '.')) * 1e6));
  return out;
}

const tours = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({
  slug: f.replace(/\.json$/, ''),
  ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
}));

test('tour JSON files are present', () => {
  assert.ok(tours.length >= 149, `expected >=149 tours, got ${tours.length}`);
});

test('desc never carries a price that disagrees with price', () => {
  const failures = [];
  for (const t of tours) {
    if (KNOWN_PENDING.has(t.slug)) continue;
    const inDesc = amounts(t.desc);
    if (!inDesc.length) continue;
    const inPrice = amounts(t.price);
    if (!inPrice.length) failures.push(`${t.slug}: price "${t.price}" is not numeric but desc has ${inDesc.join(', ')}`);
    else if (Math.min(...inDesc) !== inPrice[0]) failures.push(`${t.slug}: price ${inPrice[0]} but desc lowest ${Math.min(...inDesc)}`);
  }
  assert.deepEqual(failures, []);
});

test('KNOWN_PENDING only lists tours that still need a fix', () => {
  for (const slug of KNOWN_PENDING) {
    const t = tours.find((x) => x.slug === slug);
    assert.ok(t, `${slug} not found`);
    const inDesc = amounts(t.desc);
    const inPrice = amounts(t.price);
    const stale = inDesc.length && (!inPrice.length || Math.min(...inDesc) !== inPrice[0]);
    assert.ok(stale, `${slug} is fixed: remove it from KNOWN_PENDING`);
  }
});

test('desc only uses the standard public phone numbers and no personal names', () => {
  const failures = [];
  for (const t of tours) {
    const desc = t.desc || '';
    for (const m of desc.matchAll(/0\d{3}[ .]?\d{3}[ .]?\d{3}/g)) {
      if (!ALLOWED_PHONES.has(m[0].replace(/[ .]/g, ''))) failures.push(`${t.slug}: phone ${m[0]}`);
    }
    if (/Anh Văn|Mr\.?\s*Văn|Giám đốc/i.test(desc)) failures.push(`${t.slug}: personal name/title in desc`);
  }
  assert.deepEqual(failures, []);
});
