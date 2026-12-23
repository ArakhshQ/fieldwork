// The app shell around every view: the Saved counts in the rail and the top bar (they spring up
// by one on a save), the sign-in button in the phone top bar, and the shortlist pill that appears
// after the first save ("3 saved · next deadline Mar 15").
import { $, daysUntil, reducedMotion } from './ui.js';

let lastCount = null;

const PILL_VIEWS = new Set(['discover', 'home']);

/** "Mar 15" for yyyy-mm-dd, in the visitor's own calendar. */
function monthDay(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The nearest deadline still ahead among saved items, or null. */
export function nextDeadline(saved = []) {
  let best = null;
  for (const s of saved) {
    const d = daysUntil(s.deadline);
    if (d === null || d < 0) continue;
    if (!best || d < best.days) best = { days: d, date: s.deadline, title: s.title };
  }
  return best;
}

function bump(node) {
  if (!node || reducedMotion()) return;
  node.classList.remove('bump');
  void node.offsetWidth;
  node.classList.add('bump');
}

/** Called on every state change and view change. */
export function paintShell(state) {
  const saved = state?.saved || [];
  const n = saved.length;
  const counts = [$('saved-count'), $('top-saved-count')].filter(Boolean);
  for (const c of counts) {
    c.textContent = String(n);
    c.hidden = n === 0;
  }
  if (lastCount !== null && n > lastCount) counts.forEach(bump);
  lastCount = n;
  const top = $('top-saved');
  if (top) top.setAttribute('aria-label', n ? `Saved: ${n}` : 'Saved');
  // The phone top bar mirrors the rail's Sign in button.
  const signin = $('top-signin');
  const account = $('account-button');
  if (signin && account) signin.hidden = account.hidden;

  const pill = $('shortlist-pill');
  if (!pill) return;
  const view = document.body.dataset.view || 'home';
  const show = n > 0 && PILL_VIEWS.has(view);
  if (show) {
    const next = nextDeadline(saved);
    $('shortlist-text').textContent = `${n} saved${next ? ` · next deadline ${monthDay(next.date)}` : ''}`;
    pill.classList.toggle('soon', !!next && next.days <= 14);
    pill.setAttribute('aria-label', `Your shortlist: ${n} saved${next ? `, next deadline ${monthDay(next.date)}` : ''}`);
  }
  pill.hidden = !show;
}

export function mountShell() {
  const signin = $('top-signin');
  if (signin) signin.addEventListener('click', () => $('account-button')?.click());
  // A hairline under the top bar once the page has scrolled.
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      document.documentElement.classList.toggle('scrolled', scrollY > 4);
      ticking = false;
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
