// The people we show (researchers in Connect, the professor behind a lab or program): their photo,
// their own page, email and LinkedIn, from /api/person (lib/people.mjs). A photo is only one their own
// university page labels with their name; an email is only one printed in a public record with their
// name on it. Whatever isn't found is simply left out. "Not them?" hides a photo for good.
import { el, externalLink, toast } from './ui.js';

const HIDDEN = 'fieldwork-photo-hidden';
const lookups = new Map();
const keyOf = (p) => `${p.name}|${p.org || ''}`.toLowerCase();
const hidden = () => {
  try {
    const list = JSON.parse(localStorage.getItem(HIDDEN));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
function hide(person) {
  try {
    localStorage.setItem(HIDDEN, JSON.stringify([keyOf(person), ...hidden()].slice(0, 300)));
  } catch {
    /* storage full or blocked */
  }
}

/**
 * { page, photo, email, linkedin } for a person, asked once per page load. deep also searches
 * directories and LinkedIn for what the quick lookup didn't find (used when the student opens details).
 */
export function lookupPerson({ name, org = '', page = '', orcid = '' }, { deep = false } = {}) {
  const k = `${name}|${org}|${page}`;
  const known = lookups.get(k);
  if (known && (known.deep || !deep)) return known.promise;
  const q = new URLSearchParams({ name, org });
  if (page) q.set('page', page);
  if (orcid) q.set('orcid', orcid);
  if (deep) q.set('deep', '1');
  const promise = fetch(`/api/person?${q}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  lookups.set(k, { promise, deep });
  return promise;
}

/** Start a lookup when the element scrolls into view (a long result list shouldn't look up everyone). */
function whenVisible(node, fn) {
  if (!('IntersectionObserver' in window)) return fn();
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { rootMargin: '200px' },
  );
  requestAnimationFrame(() => io.observe(node));
}

/**
 * A round photo that appears once we've found it, and takes no space until then (or if we don't).
 * Tap it to see it bigger. watch: an element on screen; we look up only once it scrolls into view.
 * onFound(data) gets the lookup.
 */
export function personPhoto(person, { size = 'md', watch = null, onFound } = {}) {
  const fig = el('figure', null, `person-photo ${size}`);
  fig.hidden = true;
  if (!person?.name) return fig;
  const go = () =>
    lookupPerson(person).then(async (data) => {
      if (data && onFound) onFound(data);
      const p = data?.photo;
      if (!p?.src || hidden().includes(keyOf(person))) return;
      const res = await fetch(p.src).catch(() => null);
      if (!res?.ok) return;
      const blob = await res.blob();
      if (!/^image\//.test(blob.type)) return;
      const img = el('img');
      img.alt = `Photo of ${person.name}`;
      img.decoding = 'async';
      img.src = URL.createObjectURL(blob);
      const frame = el('button', null, 'person-photo-frame');
      frame.type = 'button';
      frame.title = 'See it bigger';
      frame.setAttribute('aria-label', `See the photo of ${person.name} bigger`);
      frame.append(img);
      frame.addEventListener('click', () => fig.classList.toggle('big'));
      const credit = el('figcaption', null, 'person-photo-credit');
      credit.append(externalLink(`Photo: ${p.host}`, p.from, ''));
      const wrong = el('button', 'Not them?', 'link-button');
      wrong.type = 'button';
      wrong.addEventListener('click', () => {
        hide(person);
        fig.remove();
        toast('Photo hidden. Thanks for telling us.');
      });
      credit.append(wrong);
      fig.append(frame, credit);
      img.addEventListener(
        'load',
        () => {
          // The bigger view keeps the photo's own shape and never stretches it past its real size.
          fig.style.setProperty('--natural', `${img.naturalWidth}px`);
          fig.style.setProperty('--ratio', `${img.naturalWidth} / ${img.naturalHeight}`);
          fig.hidden = false;
        },
        { once: true },
      );
    });
  if (watch) whenVisible(watch, go);
  else go();
  return fig;
}

/**
 * Email, LinkedIn and their page, as links: only the ones we found. `known` is what the card already
 * has (an NSF grant lists the email). Returns an element that fills in, or stays empty.
 */
export function contactLinks(person, { known = {}, deep = true } = {}) {
  const box = el('div', null, 'person-contact');
  const paint = (data = {}) => {
    const email = known.email || data.email?.address || '';
    const linkedin = known.linkedin || data.linkedin || '';
    const page = known.page || data.page || '';
    box.replaceChildren();
    if (email) {
      const a = el('a', email, 'person-email');
      a.href = `mailto:${email}`;
      const row = el('p', null, 'person-contact-row');
      row.append(el('span', 'Email', 'person-contact-label'), a);
      box.append(row);
    }
    const links = el('div', null, 'person-contact-links');
    if (linkedin) links.append(externalLink('LinkedIn', linkedin, 'link-button'));
    if (page) links.append(externalLink('Their page', page, 'link-button'));
    if (links.childElementCount) box.append(links);
  };
  paint();
  if (!(known.email && known.linkedin && known.page)) lookupPerson(person, { deep }).then((d) => d && paint(d));
  return box;
}
