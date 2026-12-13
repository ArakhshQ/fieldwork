// Photos of the people we show: researchers in Connect, and the professor behind a lab or program.
// The server (lib/photos.mjs) only returns an image that the person's own university or organization
// page labels with their name, so the photo is them, not someone who shares the name. When it can't be
// sure, there is simply no photo. Each photo says where it came from, and "Not them?" hides it for good.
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

/** { photo, page } for a person; asked once per page load. */
export function lookupPhoto({ name, org = '', page = '' }) {
  const k = `${name}|${org}|${page}`;
  if (!lookups.has(k)) {
    const q = new URLSearchParams({ name, org });
    if (page) q.set('page', page);
    lookups.set(
      k,
      fetch(`/api/photo?${q}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return lookups.get(k);
}

/**
 * A round photo that appears once we've found it, and takes no space until then (or if we don't).
 * Tap it to see it bigger. onPage(url) gets their own page when the lookup found one.
 */
export function personPhoto(person, { size = 'md', onPage } = {}) {
  const fig = el('figure', null, `person-photo ${size}`);
  fig.hidden = true;
  if (!person?.name || hidden().includes(keyOf(person))) return fig;
  lookupPhoto(person).then(async (data) => {
    if (data?.page && onPage) onPage(data.page);
    const p = data?.photo;
    if (!p?.src) return;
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
  return fig;
}
