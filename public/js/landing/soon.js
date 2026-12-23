// landing/soon.js: "Closing soon." The next REU deadlines, each read from the program's own page.
// From /api/atlas `soon` when the atlas data is there, else from the free research list.
import { h, glyph, daysTo, dateParts, programPlace, cleanProgram, getJSON } from './fx.js';

const MAX = 8;

function row(item, i) {
  const li = h('li', 'lp-soon-item');
  li.style.setProperty('--i', String(i));
  const a = h('a', 'lp-soon-row');
  a.href = item.url;
  if (/^https?:/.test(item.url)) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  const parts = dateParts(item.date);
  const date = h('span', 'lp-date');
  date.setAttribute('aria-hidden', 'true');
  date.append(h('span', 'lp-date-mon', parts?.mon || ''), h('strong', 'ds-num', parts?.day || ''));
  const main = h('span', 'lp-soon-main');
  main.append(h('strong', 'lp-soon-title', item.title), h('span', 'lp-soon-meta', [item.host, item.place].filter(Boolean).join(' · ')));
  const d = daysTo(item.date);
  const left = h('span', `lp-days ds-num${d !== null && d < 15 ? ' is-soon' : ''}`, d === 0 ? 'Today' : d === 1 ? '1 day' : `${d} days`);
  const label = h('span', 'visually-hidden', `Apply by ${parts?.mon} ${parts?.day}, ${d} days left. `);
  a.append(label, date, main, left, glyph('arrow', 'lp-glyph lp-soon-go'));
  li.append(a);
  return li;
}

function fromAtlas(data) {
  // The contract doesn't name what `c` holds, so a place is shown only when the entry spells it out.
  return (data?.soon || [])
    .map((s) => ({ date: s.d, title: s.t, host: s.h, place: s.p || (s.city ? [s.city, s.state].filter(Boolean).join(', ') : ''), url: s.u || '/reu-programs' }))
    .filter((s) => (daysTo(s.date) ?? -1) >= 0);
}

async function fromList() {
  const data = await getJSON('/api/research');
  const seen = new Set();
  return (data?.programs?.results || [])
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.deadline || '') && (daysTo(p.deadline) ?? -1) >= 0)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .map((p) => {
      const where = programPlace(p.snippet);
      return { date: p.deadline, title: cleanProgram(p.title), host: p.host || p.institution || '', place: where.city ? `${where.city}, ${where.state}` : '', url: p.url || '/reu-programs' };
    })
    .filter((p) => (seen.has(p.title) ? false : seen.add(p.title)));
}

let done = false;
export async function mountSoon(list, atlasData) {
  if (!list || done) return;
  done = true;
  let items = fromAtlas(atlasData);
  if (items.length < 4) items = await fromList();
  list.removeAttribute('aria-busy');
  if (!items.length) {
    list.replaceChildren(h('li', 'lp-soon-empty', 'No deadlines in the next few weeks on the programs’ own pages. Most REU deadlines fall between January and March.'));
    return;
  }
  list.replaceChildren(...items.slice(0, MAX).map(row));
}
