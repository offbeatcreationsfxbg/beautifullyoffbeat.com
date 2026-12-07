import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateDate } from './date-validation.mjs';

function fixture() {
  const catalog = JSON.parse(readFileSync(new URL('../date-builder-config.json', import.meta.url)));
  catalog.published = true;
  for (const tier of catalog.tiers) Object.assign(tier, { enabled: true, priceCents: 3500 });
  for (const scent of catalog.fragrances) Object.assign(scent, {
    enabled: true, eligibleProductTypes: ['soap', 'bath-bomb', 'shower-steamer', 'pampering'],
  });
  for (const upgrade of catalog.upgrades) Object.assign(upgrade, { enabled: true, priceCents: 500 });
  const input = { tier: 'date-night', edition: 'shower', mood: 'Romantic & Dreamy', mode: 'Surprise Me', upgrades: [] };
  return { catalog, input };
}

test('all tiers resolve edition-specific products and preserve quantities', () => {
  const { catalog, input } = fixture();
  for (const [tier, quantity] of [['first-date', 1], ['date-night', 2], ['spoil-me-rotten', 2]]) {
    for (const [edition, type] of [['bath', 'bath-bomb'], ['shower', 'shower-steamer']]) {
      const { customization } = validateDate(catalog, { ...input, tier, edition });
      assert.equal(customization.slots.filter(slot => slot.type === type).length, quantity);
      assert.equal(customization.slots.some(slot => slot.type === (edition === 'bath' ? 'shower-steamer' : 'bath-bomb')), false);
    }
  }
});

test('mix and match requires an eligible fragrance per included unit', () => {
  const { catalog, input } = fixture();
  Object.assign(input, { mode: 'Mix & Match', fragrances: {
    '0:0': 'velvet-rose', '1:0': 'midnight-bramble', '1:1': 'sweet-nothing', '2:0': 'great-escape',
  } });
  const { slots } = validateDate(catalog, input).customization;
  assert.equal(slots[1].fragrance.id, 'midnight-bramble');
  assert.equal(slots[2].fragrance.id, 'sweet-nothing');
  delete input.fragrances['1:1'];
  assert.throws(() => validateDate(catalog, input), /unavailable/);
});

test('perfect match applies across the box and rejects incompatible or disabled fragrances', () => {
  const { catalog, input } = fixture();
  Object.assign(input, { mode: 'Perfect Match', match: 'velvet-rose' });
  assert.ok(validateDate(catalog, input).customization.slots.every(slot => slot.fragrance.id === 'velvet-rose'));
  catalog.fragrances[0].eligibleProductTypes = ['soap'];
  assert.throws(() => validateDate(catalog, input), /unavailable/);
  catalog.fragrances[0].enabled = false;
  assert.throws(() => validateDate(catalog, input), /unavailable/);
});

test('uses catalog prices and retains only applicable conditional preferences', () => {
  const { catalog, input } = fixture();
  Object.assign(input, { upgrades: ['upgrade-1', 'upgrade-2'], unitCents: 1,
    genre: '3', personalization: { 'upgrade-2': ' Megan ' }, food: 'Tree nuts', message: 'Unused' });
  const result = validateDate(catalog, input);
  assert.equal(result.unitCents, 4500);
  assert.equal(result.requiresReview, true);
  assert.equal(result.customization.book.genre, 'Fantasy romance');
  assert.equal(result.customization.upgrades[1].personalization, 'Megan');
  assert.equal(result.customization.preferences.message, '');
  input.personalization['upgrade-2'] = 'A'.repeat(31);
  assert.throws(() => validateDate(catalog, input), /too long/);
  input.upgrades = [];
  assert.equal(validateDate(catalog, input).customization.book, null);
});

test('rejects draft catalogs, duplicate upgrades and incompatible editions', () => {
  const { catalog, input } = fixture();
  assert.throws(() => validateDate(catalog, { ...input, upgrades: ['upgrade-1', 'upgrade-1'] }), /Invalid upgrades/);
  assert.throws(() => validateDate(catalog, { ...input, upgrades: ['upgrade-3'] }), /unavailable/);
  catalog.published = false;
  assert.throws(() => validateDate(catalog, input), /unavailable/);
});
