// Shared bits for the standalone pages (pricing, schools, policies, program and guide pages): the logo
// mark, when Pro may be offered, the credit calculator where there is one, and the monthly/season switch on pricing.
import { mountBrandMarks } from './brand.js';
import { mountSpotlight, mountTilt } from './motion.js';
import { mountCreditCalc } from './credit-calc.js';
import { mountOffer } from './offer.js';
import { mountTrialOffer } from './trial-offer.js';
import { moment } from './moments.js';
import { countVisit, noteTool } from './visit.js';
import { downloadCalendar } from './ui.js';

mountBrandMarks();
mountOffer();
mountTrialOffer(); // the offer window, on these pages too (once per browser, after real use)
// Read most of a page: that counts as getting something out of it.
const readOn = () => {
  if (scrollY + innerHeight < document.documentElement.scrollHeight * 0.6 || scrollY < 200) return;
  removeEventListener('scroll', readOn);
  moment('read', { from: 'page' });
};
addEventListener('scroll', readOn, { passive: true });
countVisit();
mountSpotlight();
mountTilt();
mountCreditCalc(document.getElementById('credit-calc'));

// Pricing: switch between monthly and season prices; the buttons follow.
const toggle = document.querySelector('[data-cycle-toggle]');
if (toggle) {
  const set = (cycle) => {
    document.body.dataset.cycle = cycle;
    for (const b of toggle.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.cycle === cycle));
    const cta = document.getElementById('pro-cta');
    if (cta) cta.href = `/#plans/${cycle}`;
  };
  for (const b of toggle.querySelectorAll('button')) b.addEventListener('click', () => set(b.dataset.cycle));
  set('monthly');
}

// Opened from the phone app (…?app=1): show just the page, with no way on to pricing or checkout,
// because the app stores don't allow apps to point to purchases outside them.
if (new URLSearchParams(location.search).has('app')) {
  document.documentElement.classList.add('from-app');
  // Offers go altogether: unwrapping their link below would leave their words, with a price, on the page.
  for (const n of document.querySelectorAll('.offer-bar, .offer-dock')) n.remove();
  for (const a of document.querySelectorAll('a[href^="/pricing"], a[href^="/subscriptions"], a[href^="/#plans"]')) a.replaceWith(...a.childNodes);
  for (const a of document.querySelectorAll('a[href="/"]')) a.removeAttribute('href');
}

// "Save to my list" on a program's page: puts the program in the same list the app keeps in this
// browser, so it's waiting in Saved (and joins the account at the next sign-in). No account needed.
const SAVED = 'fieldwork-live-saved';
const savedList = () => {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const showSaved = (button) => {
  const a = document.createElement('a');
  a.className = button.className;
  a.href = '/#saved';
  a.textContent = button.classList.contains('seo-save') ? 'Saved' : 'Saved. Open my list';
  button.replaceWith(a);
};
for (const button of document.querySelectorAll('button[data-save]')) {
  let item = null;
  try {
    item = JSON.parse(button.dataset.save);
  } catch {
    /* not a program we can save */
  }
  if (!item || typeof item.id !== 'string') {
    button.hidden = true;
    continue;
  }
  if (savedList().some((s) => s && s.id === item.id)) {
    showSaved(button);
    continue;
  }
  button.addEventListener('click', () => {
    try {
      const list = savedList().filter((s) => s && s.id !== item.id);
      localStorage.setItem(SAVED, JSON.stringify([{ ...item, savedAt: new Date().toISOString() }, ...list].slice(0, 200)));
      noteTool('Saved an opportunity');
      moment('save', { from: 'page' });
      // The page has two Save buttons (top and the gold panel): both now say it's saved.
      for (const other of document.querySelectorAll('button[data-save]')) if (other.dataset.save === button.dataset.save) showSaved(other);
    } catch {
      location.href = '/'; // this browser won't store anything: the app explains and offers sign-in
    }
  });
}

// A program's deadline as a calendar file, with a reminder the day before.
for (const button of document.querySelectorAll('button[data-calendar]'))
  button.addEventListener('click', () => {
    try {
      downloadCalendar([JSON.parse(button.dataset.calendar)], 'deadline.ics');
      noteTool('Deadline to calendar');
      button.textContent = 'Added. Open the file';
    } catch {
      button.hidden = true;
    }
  });
for (const a of document.querySelectorAll('a[data-official]')) a.addEventListener('click', () => noteTool('Opened a program’s official page'));

// A program page's free email (lib/seo.mjs draftBox): the visitor types four things and the
// email to the person who runs the program writes itself. All in this page: nothing typed is sent
// anywhere. The visit count only hears that the draft was started, copied or opened in mail.
for (const box of document.querySelectorAll('[data-draft]')) {
  let t = null;
  try {
    t = JSON.parse(box.dataset.draft);
  } catch {
    continue;
  }
  const form = box.querySelector('form');
  const subject = box.querySelector('[data-subject]');
  const body = box.querySelector('[data-body]');
  const copy = box.querySelector('[data-copy]');
  const mail = box.querySelector('[data-mailto]');
  if (!form || !body || !Array.isArray(t.lines)) continue;
  const value = (k) => String(form.elements[k]?.value || '').trim().replace(/\s+/g, ' ');
  const fill = (line) => line.replace(/\{(first|year|major|school)\}/g, (_, k) => value(k) || t.blank[k]);
  const text = () => t.lines.map(fill);
  let started = false;
  const paint = () => {
    const lines = text();
    body.replaceChildren(
      ...lines.map((l) => {
        const p = document.createElement('p');
        l.split('\n').forEach((part, i) => {
          if (i) p.append(document.createElement('br'));
          p.append(part);
        });
        return p;
      }),
    );
    body.classList.toggle('filled', ['first', 'major', 'school'].every((k) => value(k)));
    if (mail) mail.href = `mailto:?subject=${encodeURIComponent(t.subject)}&body=${encodeURIComponent(lines.join('\n\n'))}`;
  };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => {
    paint();
    if (!started) {
      started = true;
      noteTool('Free email draft: started');
    }
  });
  if (subject) subject.textContent = t.subject;
  copy?.addEventListener('click', async () => {
    const all = `Subject: ${t.subject}\n\n${text().join('\n\n')}`;
    try {
      await navigator.clipboard.writeText(all);
      copy.textContent = 'Copied';
    } catch {
      // Clipboard blocked: select the email so the visitor can copy it themself.
      getSelection()?.selectAllChildren(body);
      copy.textContent = 'Selected: copy it now';
    }
    setTimeout(() => (copy.textContent = 'Copy email'), 2400);
    noteTool('Free email draft: copied');
    moment('result', { from: 'draft' });
  });
  mail?.addEventListener('click', () => noteTool('Free email draft: opened in mail'));
  paint();
}
