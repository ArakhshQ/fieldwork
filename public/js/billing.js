// Buying and managing Pro. Checkout and billing changes happen on Stripe's own pages:
// the server makes a session and we send the browser there. Nothing about cards touches us.
//   #plans/monthly, #plans/season  start checkout (after sign-in if needed)
//   #plans/trial                   the monthly plan with 3 free days first (card on file, a first plan only)
//   #plans/thanks                  back from Stripe: wait for Pro to switch on
//   #plans/billing                 the Billing page (billing-page.js): plan, renewal, credits, payments, cancelling
import { $, el, toast, celebrate, shortDate } from './ui.js';
import { accessToken, getState, whenAccountsSettle } from './store.js';
import { refreshStatus, isPro, proStatus, tier } from './pro.js';
import { signInDialog } from './profile.js';
import { mountCreditCalc } from './credit-calc.js';
import { showBilling } from './billing-page.js';
import { noteTool, outcome } from './visit.js';
import { lastCheck } from './resume-result.js';
import { renderReceipt } from './offer-sheet.js';

const PENDING = 'fieldwork-pending-checkout';
let config = null;
let cycle = 'monthly';
let info = null;

export function initBilling(checkout) {
  config = checkout || null;
  for (const b of document.querySelectorAll('#cycle-toggle button')) b.addEventListener('click', () => setCycle(b.dataset.cycle));
  $('pro-cta')?.addEventListener('click', () => startCheckout(cycle));
  $('trial-cta')?.addEventListener('click', () => startCheckout('monthly', { trial: true }));
  $('week-cta')?.addEventListener('click', () => startCheckout('week'));
  // Someone who already pays for Pro moves up from the Billing page; everyone else checks out.
  $('diamond-cta')?.addEventListener('click', () => (status() === 'pro' && info?.canManage ? openBilling() : startCheckout('diamond')));
  $('manage-billing')?.addEventListener('click', openBilling);
  // Back from Google or an email link with a checkout waiting: carry on.
  window.addEventListener('fieldwork:account', resumePending);
  window.addEventListener('fieldwork:plan', paint);
  setCycle('monthly');
  resumePending();
  sealFollowsPointer();
}

/** Desktop: the Pro seal's brushed sheen turns toward the pointer. Presentation only; off with reduced motion and on touch. */
function sealFollowsPointer() {
  const card = document.querySelector('#view-plans .pl-pro');
  const seal = card?.querySelector('.pl-seal');
  if (!seal || !matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  card.addEventListener('pointermove', (e) => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = seal.getBoundingClientRect();
      const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
      seal.style.setProperty('--seal-angle', `${Math.round(deg + 90)}deg`);
    });
  });
}

function setCycle(c) {
  cycle = config?.plans?.includes(c) || !config ? c : 'monthly';
  $('view-plans')?.setAttribute('data-cycle', cycle);
  for (const b of document.querySelectorAll('#cycle-toggle button')) b.setAttribute('aria-pressed', String(b.dataset.cycle === cycle));
  const season = document.querySelector('#cycle-toggle [data-cycle="season"]');
  if (season) season.hidden = !!config && !config.plans.includes('season');
}

async function authHeaders() {
  const token = await accessToken();
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : null;
}

/** Whether someone has signed in on this browser before. */
function hadAccount() {
  try {
    return !!localStorage.getItem('fieldwork-last-account');
  } catch {
    return false;
  }
}

/** Start Stripe Checkout for a plan, signing in first if needed. */
export async function startCheckout(plan, { trial = false } = {}) {
  if (!config) return toast('Pro checkout opens soon. Everything else is free to use now.');
  await whenAccountsSettle(); // arriving straight from a "Start free trial" link, sign-in isn't ready yet
  if (status() === 'pro') return plan === 'diamond' ? openBilling() : toast('You already have Pro.');
  const headers = await authHeaders();
  if (!headers) {
    try {
      localStorage.setItem(PENDING, JSON.stringify({ plan, trial, at: Date.now() }));
    } catch {
      /* storage blocked: they'll press Get Pro again after signing in */
    }
    signInDialog({
      title: trial ? 'Start your free trial' : plan === 'week' ? 'Get a week of Pro' : 'Get Internium Pro',
      why: trial
        ? 'First, an account, so Pro works on every device. Then you add a card on Stripe’s secure checkout. $0 today; $19.99 a month after 3 days unless you cancel.'
        : plan === 'week'
          ? 'First, an account, so Pro works on every device. Then one payment of $6.99 on Stripe’s secure checkout. It doesn’t renew.'
          : 'First, an account, so Pro works on every device. Then you go straight to Stripe’s secure checkout.',
      // Most people buying for the first time have no account yet.
      mode: hadAccount() ? 'signin' : 'signup',
    });
    return;
  }
  const btn = $(trial ? 'trial-cta' : plan === 'diamond' ? 'diamond-cta' : plan === 'week' ? 'week-cta' : 'pro-cta');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('is-busy');
  }
  try {
    const res = await fetch('/api/billing/checkout', { method: 'POST', headers, body: JSON.stringify({ plan, ...(trial ? { trial: true } : {}) }) });
    const data = await res.json().catch(() => ({}));
    noteTool(trial ? 'Opened checkout: free trial' : plan === 'diamond' ? 'Opened checkout: Diamond' : plan === 'week' ? 'Opened checkout: week pass' : 'Opened checkout: Pro', outcome(res.status, data.code));
    if (res.ok && data.url) {
      location.assign(data.url);
      return;
    }
    if (data.code === 'already_pro' || data.code === 'trial_used') {
      await refreshStatus();
      paint();
    }
    toast(data.error || 'Checkout didn’t open. Try again in a minute.');
  } catch {
    toast('Couldn’t reach Internium. Check your connection and try again.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('is-busy');
    }
  }
}

/** Internium's own Billing page: plan, renewal, credits, payments, and the only Cancel button. */
export function openBilling() {
  location.hash = '#plans/billing';
}

function resumePending() {
  let pending = null;
  try {
    pending = JSON.parse(localStorage.getItem(PENDING) || 'null');
  } catch {
    pending = null;
  }
  if (!pending || Date.now() - pending.at > 30 * 60000 || !getState().user) return;
  localStorage.removeItem(PENDING);
  location.hash = '#plans';
  if (pending.trial) startCheckout('monthly', { trial: true });
  else startCheckout(['season', 'diamond', 'week'].includes(pending.plan) ? pending.plan : 'monthly');
}

// The old pilot is Pro to use but not bought, so the Plans page still sells Pro to it. A free trial is a real plan.
const status = () => (proStatus().plan === 'pro' && !proStatus().pilot ? 'pro' : proStatus().plan === 'preview' ? 'preview' : 'free');

async function loadInfo() {
  const headers = config ? await authHeaders() : null;
  if (!headers) return (info = null);
  try {
    const res = await fetch('/api/billing/me', { headers });
    info = res.ok ? await res.json() : null;
  } catch {
    info = null;
  }
  return info;
}

function banner(nodes, tone = '') {
  const b = $('billing-banner');
  if (!b) return;
  b.className = `billing-banner ${tone}`;
  b.replaceChildren(...nodes);
  b.hidden = !nodes.length;
}

/** Paint the Plans page for who you are: buy, manage, or the preview. */
export async function paint() {
  const cta = $('pro-cta');
  if (!cta) return;
  mountCreditCalc($('credit-calc'));
  const s = status();
  const manage = $('manage-billing');
  cta.hidden = s === 'pro';
  cta.textContent = config ? `Get Pro: ${cycle === 'season' ? '$79 for 4 months' : '$19.99 a month'}` : 'Pro opens soon';
  cta.disabled = !config;
  $('cycle-toggle').hidden = s === 'pro';
  const trialBtn = $('trial-cta');
  if (trialBtn) {
    trialBtn.hidden = !config || s === 'pro' || cycle !== 'monthly' || proStatus().trialOffer === false;
    // One clear first choice: the free days while they're possible, else Get Pro.
    cta.classList.toggle('ghost', !trialBtn.hidden);
    if (!trialBtn.hidden) cta.textContent = 'Or get Pro now: $19.99 a month';
  }
  // The dated receipt beside the trial button, computed on this device: today $0.00, day 3 $19.99.
  const receipt = $('trial-receipt');
  if (receipt) {
    receipt.hidden = !trialBtn || trialBtn.hidden;
    if (!receipt.hidden) receipt.replaceChildren(renderReceipt());
  }
  $('view-plans')?.setAttribute('data-who', s);
  const week = $('week-offer');
  if (week) week.hidden = !config?.plans?.includes('week') || s === 'pro';
  const diamond = $('diamond-cta');
  if (diamond) {
    const open = !!config?.plans?.includes('diamond');
    const mine = tier() === 'diamond';
    diamond.hidden = mine;
    diamond.disabled = !open;
    diamond.textContent = !open ? 'Diamond opens soon' : s === 'pro' ? 'Move up to Diamond' : 'Get Diamond: $49.99 a month';
    $('diamond-tag').textContent = mine ? 'Active' : open ? 'Available' : 'Opening soon';
  }
  if (s === 'pro' || (config && getState().user)) await loadInfo();
  manage.hidden = !info?.canManage;
  if (s === 'pro' && info?.active) {
    const when = info.periodEnd ? shortDate(info.periodEnd) : '';
    const line = el('p');
    if (info.plan === 'week') line.append(el('strong', 'You have a week of Pro.'), document.createTextNode(when ? ` It ends on ${when}, by itself.` : ''));
    else
      line.append(
        el('strong', info.plan === 'diamond' ? 'You have Diamond.' : `You have Pro, ${info.plan === 'season' ? 'season plan' : 'monthly plan'}.`),
        document.createTextNode(
          when ? (info.cancelAtPeriodEnd ? ` It ends on ${when} and won’t renew.` : ` It renews on ${when}.`) : '',
        ),
      );
    banner([line], 'ok');
  } else if (location.hash !== '#plans/thanks') banner([]);
}

/** Called by the router for #plans and #plans/<sub>. */
export function showPlans(sub) {
  showBilling(sub === 'billing');
  if (sub === 'billing') return;
  paint();
  if (sub === 'trial') {
    history.replaceState(null, '', '#plans');
    if (config) startCheckout('monthly', { trial: true });
    else window.addEventListener('fieldwork:config', () => startCheckout('monthly', { trial: true }), { once: true });
  } else if (sub === 'monthly' || sub === 'season' || sub === 'diamond' || sub === 'week') {
    if (sub === 'monthly' || sub === 'season') setCycle(sub);
    history.replaceState(null, '', '#plans');
    // Config may still be loading on a fresh page; wait for it once.
    if (config) startCheckout(sub);
    else window.addEventListener('fieldwork:config', () => startCheckout(sub), { once: true });
  } else if (sub === 'thanks') waitForPro();
}

/** Back from Stripe: the webhook usually lands within seconds. */
async function waitForPro() {
  banner([el('p', 'Payment received. Switching on Pro…')], 'wait');
  for (let i = 0; i < 20; i++) {
    await refreshStatus();
    if (isPro() && proStatus().plan === 'pro' && !proStatus().pilot) {
      const t = proStatus().trial;
      const pass = proStatus().pass;
      if (pass) {
        banner([el('p', `Your week of Pro has started: ${pass.credits} AI credits and ${pass.scouts} Local Scout searches until ${shortDate(pass.endsAt)}. It ends by itself.`)], 'ok');
        celebrate();
        history.replaceState(null, '', '#plans');
        await paint();
        return;
      }
      banner([el('p', t ? `Your free trial has started. Every Pro tool is on, with ${t.cap} AI credits to try them.${t.endsAt ? ` Your card is charged $19.99 on ${shortDate(t.endsAt)} unless you cancel on the Billing page before then.` : ''}` : tier() === 'diamond' ? 'Diamond is on. Thank you! Your 2,500 credits are ready.' : 'Pro is on. Thank you! Your 1,000 credits are ready.')], 'ok');
      celebrate();
      history.replaceState(null, '', '#plans');
      await paint();
      const check = lastCheck();
      if (check) {
        const go = el('a', 'Open all my résumé fixes', 'button small');
        go.href = '#ai/resume';
        banner([el('p', t ? `Your free trial has started, with ${t.cap} AI credits.${t.endsAt ? ` Your card is charged $19.99 on ${shortDate(t.endsAt)} unless you cancel on the Billing page before then.` : ''}` : 'Pro is on. Thank you!'), go], 'ok');
      }
      return;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  const p = el('p', 'Your payment went through, but Pro hasn’t switched on yet. Refresh in a minute; if it’s still off, reply to your receipt email and we’ll fix it.');
  banner([p], 'warn');
}
