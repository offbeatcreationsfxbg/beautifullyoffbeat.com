import { money, readDates } from './date-cart.mjs';

const previewHost = 'blind-date-builder.beautifullyoffbeat-com.pages.dev';
const project = 'https://stkhsfxtmeeiepxnzgym.supabase.co';
const key = 'sb_publishable_FKxLA2wuSeEauCYWFx3vJA_mjJ7Az6X';

function cartPayload(includeSample) {
  const dates = readDates();
  const products = JSON.parse(localStorage.getItem('bo-cart') || '{}');
  if (includeSample) products['sandbox-sample-soap'] = 1;
  if (!Object.keys(products).length || !dates.length || dates.some(line => !line.preview)) {
    throw Error('Add a demo box and a store product to this cart.');
  }
  return { dates: dates.map(line => line.input), products };
}

export function renderMixedSandbox(root) {
  if (location.hostname !== previewHost || !readDates().some(line => line.preview)) return;
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = 'Mixed-cart sandbox test';
  const help = document.createElement('p');
  help.textContent = 'Workshop administrators only. Use sample preferences. Test postage is $6.00 with no tax or inventory changes.';
  const sampleLabel = document.createElement('label');
  const sample = document.createElement('input');
  sample.type = 'checkbox';
  sampleLabel.append(sample, document.createTextNode(' Add one sample soap · $8.00'));
  const login = document.createElement('a');
  login.href = 'workspace.html?sandbox=1';
  login.textContent = 'Sign in to the Workshop';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Create Square test checkout';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const checkout = document.createElement('a');
  checkout.target = '_blank';
  checkout.rel = 'noopener';
  checkout.hidden = true;
  checkout.textContent = 'Open Square Sandbox';
  let previousPayload;
  let attempt;

  button.onclick = async () => {
    button.disabled = true;
    checkout.hidden = true;
    status.textContent = '';
    try {
      const payload = cartPayload(sample.checked);
      const fingerprint = JSON.stringify(payload);
      if (fingerprint !== previousPayload) {
        previousPayload = fingerprint;
        attempt = crypto.randomUUID();
      }
      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.57.0');
      const auth = createClient(project, key, { auth: { storageKey: 'beautifully-offbeat-auth', detectSessionInUrl: false } });
      const { data: { session } } = await auth.auth.getSession();
      if (!session) throw Error('Sign in to the Workshop, then return to this cart.');
      const response = await fetch(project + '/functions/v1/bo-sandbox-admin-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ ...payload, action: 'mixedCart', attempt }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.error === 'Start a new sandbox attempt.') previousPayload = undefined;
        throw Error(result.error || 'Square Sandbox is unavailable.');
      }
      const url = new URL(result.url);
      if (url.origin !== 'https://sandbox.square.link') throw Error('The checkout link is outside Square Sandbox.');
      checkout.href = url.href;
      checkout.hidden = false;
      status.textContent = 'Square Sandbox total · ' + money(result.totalCents);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  section.append(heading, help, sampleLabel, document.createElement('br'), login, document.createTextNode(' '), button, status, checkout);
  root.append(section);
}
