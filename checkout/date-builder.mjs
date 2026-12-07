import { includedItems, eligibleFragrances, modes, validateDate } from './date-validation.mjs';
import { money, readDates, writeDates } from './date-cart.mjs';

const $ = id => document.getElementById(id);
const make = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });
const panel = $('panel');
const form = $('builder');
const params = new URLSearchParams(location.search);
const previewHost = ['localhost', '127.0.0.1', 'blind-date-builder.beautifullyoffbeat-com.pages.dev'].includes(location.hostname);
const preview = previewHost && params.get('preview') === '1';
const editId = params.get('edit');
const previous = readDates().find(line => line.id === editId);
const state = previous?.input ?? { mode: modes[0], upgrades: [], fragrances: {}, personalization: {} };
const notice = document.querySelector('.notice');
let config;
let step = 0;

function enabled(items) {
  return items.filter(item => item.enabled === true);
}

function choices(parent, label, key, items, values = state, multiple = false, refresh) {
  const group = make('fieldset');
  group.append(make('legend', label));
  const grid = make('div');
  grid.className = 'option-grid';
  for (const item of items) {
    const id = item.id ?? item.name;
    const card = make('label');
    card.className = 'option';
    const control = make('input');
    control.type = multiple ? 'checkbox' : 'radio';
    control.name = key;
    control.required = !multiple;
    control.checked = multiple ? values[key].includes(id) : values[key] === id;
    control.onchange = () => {
      if (multiple) values[key] = control.checked ? [...values[key], id] : values[key].filter(value => value !== id);
      else values[key] = id;
      if (refresh) {
        render();
        Array.from(panel.querySelectorAll('input')).find(input => input.name === key && input.value === id)?.focus();
      } else renderTotal();
    };
    control.value = id;
    if (item.image) {
      const image = make('img');
      image.src = item.image;
      image.alt = '';
      card.append(image);
    }
    const title = make('span', item.name);
    title.className = 'option-title';
    card.append(control, title);
    if (item.description || item.scent) card.append(make('small', item.description || item.scent));
    if (Number.isInteger(item.priceCents)) {
      const amount = make('span', money(item.priceCents));
      amount.className = 'option-price';
      card.append(amount);
    }
    grid.append(card);
  }
  group.append(grid);
  if (!items.length) group.append(make('p', 'No options are available.'));
  parent.append(group);
}

function field(label, key, values = state, limit = 500, required = false) {
  const wrapper = make('label', label);
  const input = make(limit > 100 ? 'textarea' : 'input');
  input.maxLength = limit;
  input.required = required;
  input.value = values[key] ?? '';
  input.oninput = () => values[key] = input.value;
  wrapper.append(input);
  panel.append(wrapper);
}

function checkbox(label, key, refresh = false) {
  const wrapper = make('label');
  const input = make('input');
  input.type = 'checkbox';
  input.checked = state[key] === true;
  input.onchange = () => {
    state[key] = input.checked;
    if (refresh) {
      render();
      $('giftChoice').focus();
    }
  };
  if (refresh) input.id = 'giftChoice';
  wrapper.append(input, document.createTextNode(' ' + label));
  panel.append(wrapper);
}

const names = {
  tier: 'Choose your date', edition: 'Bath or shower?', fragrance: 'Choose your fragrance experience',
  mood: 'Choose your mood', extras: 'A little something extra', book: 'Your mystery book',
  preferences: 'Special preferences', review: 'Review your date',
};

const prompts = {
  tier: 'How much of the evening are you keeping for yourself?',
  edition: 'A long soak or a steamy escape?',
  fragrance: 'Keep one scent throughout, pair your favorites, or let us surprise you.',
  mood: 'What kind of night are we setting up for you?',
  extras: 'Add something to unwrap, read, or keep.',
  book: 'Tell us what keeps you turning the pages. The title stays a surprise.',
  preferences: 'Let us know what to leave out and whether we’re wrapping this for someone else.',
  review: 'Take one last look at your picks. Some things are still a surprise.',
};

const tierNotes = {
  'first-date': 'A handmade soap, a bath or shower treat, and a mystery goodie.',
  'date-night': 'Make an evening of it with two bath or shower treats and extra pampering.',
  'spoil-me-rotten': 'The full night in, with extra pampering and a keepsake.',
};

const editionDetails = {
  bath: { description: 'Drop in a bath bomb and settle in for a soak.', image: 'assets/category-bath-bombs.png' },
  shower: { description: 'Add a shower steamer and take your time.', image: 'assets/category-shower-steamers.png' },
};

function current() {
  const tier = enabled(config.tiers).find(item => item.id === state.tier);
  const editions = config.editions.filter(item => item.enabled !== false && (!tier?.editions || tier.editions.includes(item.id)));
  const edition = editions.find(item => item.id === state.edition);
  const slots = tier && edition ? includedItems(tier, edition) : [];
  const extras = enabled(config.upgrades).filter(item => !item.editions || item.editions.includes(state.edition));
  const selected = extras.filter(item => state.upgrades.includes(item.id));
  const hasBook = tier?.includesBook || slots.some(item => item.type === 'book') || selected.some(item => item.includesBook);
  return { tier, editions, slots, extras, selected, steps: Object.keys(names).filter(key => key !== 'book' || hasBook) };
}

function renderTotal() {
  const { tier, selected } = current();
  $('runningTotal').textContent = tier
    ? 'Subtotal before shipping and tax · ' + money(tier.priceCents + selected.reduce((sum, item) => sum + item.priceCents, 0))
    : '';
}

function review(show = true) {
  const line = validateDate(config, state);
  const date = line.customization;
  const items = make('ul');
  const rows = [
    date.tierName, date.editionName, date.mode, date.mood,
    ...date.slots.map(item => item.type.replaceAll('-', ' ') + (item.fragrance ? ' · ' + item.fragrance.name : '')),
    ...date.upgrades.map(item => item.name + ' · ' + money(item.priceCents) + (item.personalization ? ' · ' + item.personalization : '')),
  ];
  if (date.book) {
    rows.push(...[date.book.genre, date.book.spice, date.book.avoid, date.book.notes].filter(Boolean));
    if (date.book.standalone) rows.push('Standalone book preferred');
  }
  for (const [label, value] of Object.entries({
    'Fragrances to avoid': date.preferences.fragranceDislikes,
    'Ingredient restrictions': date.preferences.ingredientRestrictions,
    'Food allergies': date.preferences.foodAllergies,
    'Gift': date.preferences.gift && (date.preferences.message || 'Yes'),
    'Other preferences': date.preferences.notes,
  })) if (value) rows.push(label + ' · ' + value);
  items.append(...rows.map(row => make('li', row)));
  if (!show) return line;
  panel.append(items);
  if (line.requiresReview) panel.append(make('p', 'Contact Beautifully Offbeat before purchasing so Megan can review these restrictions.'));
  return line;
}

function render(focus = false) {
  const { editions, slots, extras, selected, steps } = current();
  const key = steps[step];
  const heading = make('h2', names[key]);
  heading.tabIndex = -1;
  const intro = make('p', prompts[key]);
  intro.className = 'step-intro';
  panel.replaceChildren(heading, intro);
  $('progress').max = steps.length;
  $('progress').value = step + 1;
  $('progressLabel').textContent = 'Step ' + (step + 1) + ' of ' + steps.length;
  $('back').disabled = step === 0;
  $('next').textContent = key === 'review' ? (editId ? 'Save box' : 'Add to cart') : 'Continue';
  $('builderError').textContent = '';
  switch (key) {
    case 'tier':
      choices(panel, 'Date tiers', 'tier', enabled(config.tiers).map(item => ({ description: tierNotes[item.id], ...item })));
      break;
    case 'edition':
      choices(panel, 'Editions', 'edition', editions.map(item => ({ ...editionDetails[item.id], ...item })));
      break;
    case 'fragrance': {
      const scented = slots.filter(item => item.scented);
      choices(panel, 'Fragrance options', 'mode', modes.map(name => ({ name })), state, false, true);
      if (state.mode === modes[0] && scented.length) {
        choices(panel, 'Fragrance collection', 'match', eligibleFragrances(config, scented));
      }
      if (state.mode === modes[1]) {
        scented.forEach((item, index) => choices(panel, (index + 1) + '. ' + item.type.replaceAll('-', ' '),
          item.key, eligibleFragrances(config, [item]), state.fragrances));
      }
      break;
    }
    case 'mood':
      choices(panel, 'Moods', 'mood', enabled(config.moods));
      break;
    case 'extras':
      choices(panel, 'Upgrades', 'upgrades', extras, state, true, true);
      for (const item of selected) if (item.personalizationLimit) {
        field('Personalization for ' + item.name, item.id, state.personalization, item.personalizationLimit, item.personalizationRequired);
      }
      break;
    case 'book': {
      const genres = [...enabled(config.genres ?? []), { id: '', name: 'Surprise me' }];
      state.genre ??= '';
      choices(panel, 'Genre', 'genre', genres);
      state.spice ??= 'No preference';
      choices(panel, 'Spice level', 'spice', ['No preference', 'Low', 'Medium', 'High'].map(name => ({ name })));
      field('Content or themes to avoid', 'bookAvoid');
      checkbox('Prefer a standalone book', 'standalone');
      field('Additional reading preferences', 'bookNotes');
      break;
    }
    case 'preferences':
      field('Fragrances to avoid', 'avoid');
      field('Ingredient restrictions', 'ingredients');
      field('Food allergies', 'food');
      panel.append(make('p', 'Entering restrictions does not guarantee an allergen-free product or workspace.'));
      checkbox('This is a gift', 'gift', true);
      if (state.gift) field('Gift message', 'message');
      field('Additional preferences', 'notes');
      break;
    case 'review':
      try { review(); } catch (error) { $('builderError').textContent = error.message; }
      break;
  }
  renderTotal();
  if (focus) heading.focus();
}

form.onsubmit = event => {
  event.preventDefault();
  const { tier, editions, extras, steps } = current();
  const key = steps[step];
  try {
    if (key === 'tier') {
      if (!tier) throw Error('Choose an available tier.');
      if (!editions.some(item => item.id === state.edition)) state.edition = '';
    }
    if (key === 'edition') {
      if (!state.edition) throw Error('Choose an available edition.');
      state.upgrades = state.upgrades.filter(id => extras.some(item => item.id === id));
    }
    if (key === 'review') {
      const result = review(false);
      const lines = readDates();
      const line = { id: editId ?? crypto.randomUUID(), input: state, result, preview };
      writeDates([...lines.filter(item => item.id !== line.id), line]);
      location.href = 'cart.html';
      return;
    }
    step++;
    render(true);
  } catch (error) {
    $('builderError').textContent = error.message;
  }
};
$('back').onclick = () => { step--; render(true); };

async function load() {
  if (preview) {
    const response = await fetch(new URL('../date-builder-config.json', import.meta.url));
    if (!response.ok) throw Error('The preview catalog is unavailable.');
    const draft = await response.json();
    draft.published = true;
    draft.tiers.forEach((item, index) => Object.assign(item, { enabled: true, priceCents: [1800, 3500, 5800][index] }));
    draft.fragrances.forEach(item => Object.assign(item, { enabled: true, eligibleProductTypes: ['soap', 'bath-bomb', 'shower-steamer', 'pampering'] }));
    draft.upgrades.forEach(item => Object.assign(item, { enabled: true, priceCents: 500 }));
    return draft;
  }
  const key = 'sb_publishable_FKxLA2wuSeEauCYWFx3vJA_mjJ7Az6X';
  const response = await fetch('https://stkhsfxtmeeiepxnzgym.supabase.co/rest/v1/bo_date_builder_config?id=eq.1&select=config',
    { headers: { apikey: key } });
  if (!response.ok) throw Error('The date builder is currently unavailable.');
  const [row] = await response.json();
  return row?.config;
}

try {
  config = await load();
  if (config?.published !== true || !enabled(config.tiers).length) throw Error('Blind Date with Myself is coming soon.');
  notice.textContent = preview ? 'Demo selections and sample prices. Checkout is disabled.' : '';
  notice.hidden = !preview;
  form.hidden = false;
  $('progress').hidden = false;
  render();
} catch (error) {
  notice.textContent = error.message;
}
