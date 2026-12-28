import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// V296: the honeymoon Đà Lạt tour must not name a 4-7 seat vehicle segment in any public text.
// Use neutral wording instead ("xe riêng", "phương tiện đưa đón riêng").

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../content/vi/tours/tour-da-lat-trang-mat-3n2d.json');
const tour = JSON.parse(fs.readFileSync(file, 'utf8'));

// Every public text field of the tour (name, desc, highlights, itinerary, content blocks).
function publicTexts(t) {
  const out = [];
  const walk = (v, p) => {
    if (typeof v === 'string') out.push([p, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
  };
  for (const key of ['name', 'desc', 'highlights', 'itinerary', 'content', 'quick_answer']) if (t[key] != null) walk(t[key], key);
  return out;
}

// A single digit 4-7 (or a range of them) followed by chỗ / ghế / seat, e.g. "7 chỗ", "4–7 chỗ", "4 đến 7 chỗ".
// Two-digit sizes such as 16 or 45 do not match.
export const FORBIDDEN = [
  /(?<![\d.])[4-7](?!\d)\s*(?:[-–—/]|đến|hoặc)?\s*(?:[4-7](?!\d)\s*)?(?:chỗ|ghế|seat)/i,
  /\b(?:sedan|suv|mpv|innova|xpander|xe con|xe hơi)\b/i,
];

export const forbiddenHits = (t) => publicTexts(t).filter(([, s]) => FORBIDDEN.some((re) => re.test(s))).map(([p]) => p);

test('Đà Lạt honeymoon tour does not mention a 4-7 seat vehicle anywhere', () => {
  assert.deepEqual(forbiddenHits(tour), []);
});

test('the same tour still describes a private vehicle in neutral words', () => {
  assert.match(tour.desc, /xe riêng/);
  assert.ok(tour.highlights.some((h) => /một xe/i.test(h)));
  assert.ok(tour.content.some((b) => /Xe riêng đón/.test(b.text ?? '')));
});

test('forbidden-phrase detector: catches 4-7 seat wording, ignores other vehicles', () => {
  for (const s of ['xe 7 chỗ', 'Xe riêng 7 chỗ đón', 'xe 4 chỗ', 'xe 5 chỗ', 'xe 4–7 chỗ', 'xe 4-7 chỗ', 'xe 4 đến 7 chỗ', 'xe 7 ghế', 'xe sedan', 'xe SUV']) {
    assert.ok(FORBIDDEN.some((re) => re.test(s)), s);
  }
  for (const s of ['xe riêng', 'phương tiện đưa đón riêng', 'xe 16 chỗ', 'xe 45 chỗ', 'xe 29 chỗ', 'xe 47 chỗ', 'xe 40 giường', 'Đà Lạt 2.700 m']) {
    assert.ok(!FORBIDDEN.some((re) => re.test(s)), s);
  }
});

test('forbidden phrase in any public field is located by path', () => {
  const bad = { ...tour, highlights: ['xe 7 chỗ'], content: [{ type: 'p', text: 'Xe 4-7 chỗ' }] };
  assert.deepEqual(forbiddenHits(bad), ['highlights[0]', 'content[0].text']);
});
