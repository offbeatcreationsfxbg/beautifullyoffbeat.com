const productName = type => ({
  soap: 'Handmade soap',
  'bath-bomb': 'Bath bomb',
  'shower-steamer': 'Shower steamer',
  pampering: 'Pampering product',
  accessory: 'Accessory',
  keepsake: 'Keepsake',
  book: 'Mystery book',
})[type] ?? type;

export function packingList(item) {
  const date = item.customization;
  if (!date) return { instructions: [], review: [] };

  const instructions = [];
  const review = [];
  function add(label, value, target = instructions) {
    if (value) target.push(label + ' · ' + value);
  }
  add('Edition', date.editionName);
  add('Mood', date.mood);
  add('Fragrance experience', date.mode);
  const quantities = new Map();
  for (const slot of date.slots ?? []) {
    const label = [productName(slot.type), slot.fragrance?.name].filter(Boolean).join(' · ');
    quantities.set(label, (quantities.get(label) ?? 0) + 1);
  }
  for (const [label, quantity] of quantities) instructions.push(quantity + ' × ' + label);
  const { min, max } = date.mysteryGoodies ?? {};
  if (Number.isInteger(min) && Number.isInteger(max) && max > 0) {
    instructions.push((min === max ? min : min + '–' + max) + ' × Mystery goodies');
  }
  for (const upgrade of date.upgrades ?? []) {
    add('Upgrade', upgrade.name);
    add('Personalization', upgrade.personalization);
  }
  if (date.book) {
    add('Book genre', date.book.genre || 'Surprise me');
    add('Book spice level', date.book.spice);
    if (date.book.standalone) instructions.push('Choose a standalone book if available');
    add('Book notes', date.book.notes);
    add('Avoid in book', date.book.avoid);
  }
  const preferences = date.preferences ?? {};
  add('Avoid fragrances', preferences.fragranceDislikes);
  add('Other notes', preferences.notes);
  if (preferences.gift) add('Gift message', preferences.message || 'Gift order');
  add('Ingredient restrictions', preferences.ingredientRestrictions, review);
  add('Food allergies', preferences.foodAllergies, review);

  return { instructions, review };
}
