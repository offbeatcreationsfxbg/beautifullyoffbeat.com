const key = 'bo-date-cart';

export function readDates() {
  try {
    const dates = JSON.parse(localStorage.getItem(key));
    return Array.isArray(dates) ? dates : [];
  } catch {
    return [];
  }
}

export function writeDates(dates) {
  localStorage.setItem(key, JSON.stringify(dates));
}

export const money = cents => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD',
}).format(cents / 100);
