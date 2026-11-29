// For Schools page: the contact email and the pilot request form.
const $ = (id) => document.getElementById(id);

fetch('/api/config')
  .then((r) => r.json())
  .then((config) => {
    const email = config?.schools?.email;
    if (!email) return;
    const p = $('sch-email');
    const a = document.createElement('a');
    a.href = `mailto:${email}?subject=${encodeURIComponent('Fieldwork pilot')}`;
    a.textContent = email;
    p.append('Or email us at ', a, '.');
    p.hidden = false;
  })
  .catch(() => {});

const form = $('sch-form');
const status = $('sch-status');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if ((data.name || '').trim().length < 2 || (data.school || '').trim().length < 2) {
    status.textContent = 'Add your name and your school.';
    return;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((data.email || '').trim())) {
    status.textContent = 'Add a valid work email.';
    form.elements.email.focus();
    return;
  }
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  button.textContent = 'Sending…';
  status.textContent = '';
  try {
    const res = await fetch('/api/schools/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The request didn’t go through. Try again.');
    const done = document.createElement('div');
    done.className = 'sch-done sch-wide';
    const h = document.createElement('h3');
    h.textContent = 'Request sent';
    const p = document.createElement('p');
    p.textContent = `Thanks, ${data.name.trim().split(' ')[0]}. We’ll write to ${data.email.trim()} within two working days.`;
    done.append(h, p);
    form.replaceChildren(done);
  } catch (err) {
    button.disabled = false;
    button.textContent = 'Send request';
    status.textContent = err.message;
  }
});
