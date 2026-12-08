export function demoCatalog(seed) {
  const draft = structuredClone(seed);
  draft.published = true;
  draft.tiers.forEach((item, index) => Object.assign(item, { enabled: true, priceCents: [1800, 3500, 5800][index] }));
  draft.fragrances.forEach(item => Object.assign(item, {
    enabled: true, eligibleProductTypes: ['soap', 'bath-bomb', 'shower-steamer', 'pampering'],
  }));
  draft.upgrades.forEach(item => Object.assign(item, { enabled: true, priceCents: 500 }));
  return draft;
}
