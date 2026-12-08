import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseShippingParcel, dateShippingUnits, productShippingUnit } from './shipping-parcel.mjs';

const box = {
  length_in: 9, width_in: 7, height_in: 5,
  outside_length_in: 10, outside_width_in: 8, outside_height_in: 6, weight_oz: 3,
};
const catalog = {
  tiers: [{ id: 'date', name: 'Date Night', package: { lengthIn: 8, widthIn: 6, heightIn: 3, weightOz: 14 } }],
  upgrades: [{ id: 'bookmark', name: 'Bookmark', package: { lengthIn: 6, widthIn: 2, heightIn: 0.5, weightOz: 2 } }],
};
const date = { customization: { tier: 'date', upgrades: [{ id: 'bookmark' }] } };

test('packs a mixed order with the tier, upgrades, product and outer box included', () => {
  const soap = productShippingUnit({ length_in: 3, width_in: 2, height_in: 1, weight_oz: 4 });
  const parcel = chooseShippingParcel([...dateShippingUnits(date, catalog), soap], [box]);
  assert.deepEqual(parcel.outside, [10, 8, 6]);
  assert.equal(parcel.weight, 23);
});

test('identifies missing upgrade measurements for Workshop', () => {
  const draft = structuredClone(catalog);
  delete draft.upgrades[0].package;
  assert.throws(() => dateShippingUnits(date, draft), /Packed measurements are missing for Bookmark/);
});

test('returns no quoteable parcel for an unmeasured or oversized cart', () => {
  assert.equal(chooseShippingParcel([], [box]), null);
  assert.equal(chooseShippingParcel([{ size: [2, 2, 2], weight: 0 }], [box]), null);
  assert.equal(chooseShippingParcel([{ size: [11, 8, 5], weight: 4 }], [box]), null);
});
