export const modes = ['Perfect Match', 'Mix & Match', 'Surprise Me'];

export function includedItems(tier, edition) {
  return tier.slots.flatMap((slot, index) => {
    if (!Number.isInteger(slot.quantity) || slot.quantity < 0 || slot.quantity > 20) {
      throw Error('Invalid included quantity.');
    }
    const type = slot.type === 'edition-treat' ? edition.treatType : slot.type;
    return Array.from({ length: slot.quantity }, (_, item) => ({
      key: index + ':' + item, type, scented: slot.scented ?? !['accessory', 'keepsake', 'book'].includes(type),
    }));
  });
}

export function eligibleFragrances(config, items) {
  return config.fragrances.filter(fragrance => fragrance.enabled === true &&
    items.every(item => fragrance.eligibleProductTypes?.includes(item.type)));
}

export function validateDate(config, input) {
  if (!config || config.published !== true || !input || typeof input !== 'object') {
    throw Error('The date builder is unavailable.');
  }
  function pick(items, id) {
    const item = items.find(option => option.enabled === true && (option.id ?? option.name) === id);
    if (!item) throw Error('A selection is unavailable.');
    return item;
  }
  function price(item) {
    if (!Number.isSafeInteger(item.priceCents) || item.priceCents < 0 || item.priceCents > 1000000) {
      throw Error('A price is unavailable.');
    }
    return item.priceCents;
  }
  function clean(value, limit = 500) {
    value ??= '';
    if (typeof value !== 'string' || value.length > limit) throw Error('A preference is too long or invalid.');
    return value.trim();
  }
  const tier = pick(config.tiers, input.tier);
  const edition = config.editions.find(option => option.id === input.edition && option.enabled !== false &&
    (!tier.editions || tier.editions.includes(option.id)));
  if (!edition) throw Error('That edition is unavailable for this tier.');
  const mood = pick(config.moods, input.mood);
  const items = includedItems(tier, edition);
  if (!items.length || (edition.id === 'shower' && items.some(item => item.type === 'bath-bomb'))) {
    throw Error('The included products are unavailable for this edition.');
  }
  const scented = items.filter(item => item.scented);
  if (!modes.includes(input.mode)) throw Error('Choose a fragrance experience.');
  const matching = input.mode === 'Perfect Match' && scented.length
    ? pick(eligibleFragrances(config, scented), input.match) : null;
  const slots = items.map(item => {
    const fragrance = item.scented && input.mode === 'Mix & Match'
      ? pick(eligibleFragrances(config, [item]), input.fragrances?.[item.key])
      : item.scented ? matching : null;
    return { ...item, fragrance: fragrance ? { id: fragrance.id, name: fragrance.name } : null };
  });
  if (!Array.isArray(input.upgrades) || input.upgrades.length > config.upgrades.length ||
      new Set(input.upgrades).size !== input.upgrades.length) throw Error('Invalid upgrades.');
  const upgrades = input.upgrades.map(id => {
    const upgrade = pick(config.upgrades, id);
    if (upgrade.editions && !upgrade.editions.includes(edition.id)) throw Error('An upgrade is unavailable for this edition.');
    const limit = upgrade.personalizationLimit;
    const personalization = Number.isInteger(limit) && limit > 0 && limit <= 500
      ? clean(input.personalization?.[id], limit) : '';
    if (limit && upgrade.personalizationRequired && !personalization) throw Error('Fill in the personalization for ' + upgrade.name + '.');
    return { id, name: upgrade.name, priceCents: price(upgrade), personalization };
  });
  let book = null;
  if (tier.includesBook || items.some(item => item.type === 'book') ||
      config.upgrades.some(upgrade => upgrade.includesBook && input.upgrades.includes(upgrade.id))) {
    const genres = config.genres ?? [];
    book = {
      genre: input.genre ? pick(genres, input.genre).name : '',
      spice: clean(input.spice, 80), avoid: clean(input.bookAvoid),
      standalone: input.standalone === true, notes: clean(input.bookNotes),
    };
  }
  const preferences = {
    fragranceDislikes: clean(input.avoid), ingredientRestrictions: clean(input.ingredients),
    foodAllergies: clean(input.food), notes: clean(input.notes),
    gift: input.gift === true, message: input.gift === true ? clean(input.message) : '',
  };
  return {
    name: 'Blind Date with Myself — ' + tier.name,
    quantity: 1,
    unitCents: price(tier) + upgrades.reduce((sum, upgrade) => sum + upgrade.priceCents, 0),
    requiresReview: Boolean(preferences.ingredientRestrictions || preferences.foodAllergies),
    customization: {
      tier: tier.id, tierName: tier.name, edition: edition.id, editionName: edition.name,
      mood: mood.name, mode: input.mode, slots, upgrades, book, preferences, mysteryGoodies: tier.mysteryGoodies,
    },
  };
}
