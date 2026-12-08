import { renderMixedSandbox } from "./mixed-sandbox.mjs";
import { money, readDates, writeDates } from './date-cart.mjs';

const root = document.getElementById('dateCart');
const create = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });

function render() {
  const dates = readDates();
  root.replaceChildren();
  document.body.classList.toggle('has-custom-dates', dates.length > 0);
  if (!dates.length) return;
  root.append(create('h2', 'Customized boxes'));
  let subtotal = 0;
  for (const line of dates) {
    const { name, unitCents, customization } = line.result;
    const row = create('article', '');
    const edit = create('a', 'Edit box');
    edit.href = 'blind-date.html?' + new URLSearchParams({ edit: line.id, ...(line.preview ? { preview: '1' } : {}) });
    const remove = create('button', 'Remove box');
    remove.type = 'button';
    remove.onclick = () => {
      writeDates(readDates().filter(item => item.id !== line.id));
      render();
    };
    row.append(create('strong', name), create('span', customization.editionName + ' · ' + customization.mood),
      create('span', money(unitCents)), edit, remove);
    if (line.result.requiresReview) row.append(create('span', 'Needs a review of ingredient restrictions or food allergies.'));
    subtotal += unitCents;
    root.append(row);
  }
  root.append(create('p', 'Customized boxes subtotal · ' + money(subtotal)),
    create('p', 'Public checkout for customized boxes is currently disabled.'));
  renderMixedSandbox(root);
}

render();
