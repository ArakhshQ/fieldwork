import { findApplyLinks, publicHttps } from './lib/applylinks.mjs';
import { createPeople } from './lib/people.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createSearchService, SearchError } from './lib/search.mjs';
import { createCatalog } from './lib/internships.mjs';
import { createResearchCatalog } from './lib/research.mjs';
import { dataUrlFor } from './lib/datasets.mjs';
import { createAi } from './lib/ai.mjs';
import { createPro, CREDIT_COST } from './lib/pro.mjs';
import { handlePro } from './lib/pro-routes.mjs';
import { createScoutLite } from './lib/scout-lite.mjs';
import { townState, stateName } from './lib/locations.mjs';
import { createScoutLimits } from './lib/scout-limits.mjs';
import { createAdmin } from './lib/admin.mjs';
import { createVisits } from './lib/visits.mjs';
import { stripeConfig, publicBilling, billingReady, verifyStripeSignature, handleEvent, startCheckout, openPortal, billingDetails, setCancel, subscriptionsFor, isActive, siteOrigin } from './lib/stripe.mjs';
import { startStripeSetup, refreshPortal } from './lib/stripe-setup.mjs';
import { deleteAccount } from './lib/account.mjs';
import { sendMail, accountDeletedEmail } from './lib/mailer.mjs';
import { createVoice } from './lib/voice.mjs';
import { createSpeech } from './lib/speech.mjs';
import { createTranscriber } from './lib/transcribe.mjs';
import { createSeo } from './lib/seo.mjs';
import { createResumeCheck } from './lib/resume-check.mjs';
import { withPhrase } from './lib/phrase.mjs';
import { createAtlas, handleAtlas, fillBoard } from './lib/atlas.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

// Only these file types are ever served from /public. Anything else is a 404.
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};
// Old addresses that moved.
const REDIRECTS = { '/upgrade': '/pricing', '/upgrade.html': '/pricing', '/resume': '/resume-check', '/resume-checker': '/resume-check' };
// Friendly URLs for the policy pages.
const ALIASES = {
  '/': '/index.html',
  '/about': '/about.html',
  '/terms': '/terms.html',
  '/privacy': '/privacy.html',
  '/subscriptions': '/subscriptions.html',
  '/pricing': '/pricing.html',
  '/resume-check': '/resume-check.html',
  '/schools': '/schools.html',
  '/admin': '/admin.html',
};

const equal = (a, b) => {
  const aa = Buffer.from(a || ''),
    bb = Buffer.from(b || '');
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};

/** The Supabase project origin, only if it is a well-formed https URL. */
/** Where the phone app's pages run: Android (Capacitor, https scheme) and iPhone. */
export const APP_ORIGINS = new Set(['https://localhost', 'capacitor://localhost']);

/**
 * Where a page request should move to so the site has one public address, or '' to stay.
 * Only GET/HEAD page loads on `www.<SITE_URL host>` or a `*.onrender.com` host move; API calls
 * (the phone app, Stripe's webhook) and every other host are left alone.
 */
export function canonicalRedirect(siteUrl, req) {
  let site;
  try {
    site = new URL(String(siteUrl || '').trim());
  } catch {
    return '';
  }
  if (site.protocol !== 'https:') return '';
  if (req.method !== 'GET' && req.method !== 'HEAD') return '';
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const path = String(req.url || '/');
  if (!host || host === site.hostname || path.startsWith('/api/') || path === '/health') return '';
  if (host !== `www.${site.hostname}` && !host.endsWith('.onrender.com')) return '';
  return `${site.origin}${path.startsWith('/') ? path : '/'}`;
}

export function supabaseOrigin(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.origin : null;
  } catch {
    return null;
  }
}

/** A Google OAuth web client ID, when sending from Gmail is switched on. */
export function gmailClientId(env) {
  const id = String(env.GOOGLE_CLIENT_ID || '').trim();
  return /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) ? id : '';
}

/** Where Google's own sign-in button may be shown: the site's public address, when Google is set up. */
export function googleButtonOrigin(env) {
  const site = supabaseOrigin(String(env.SITE_URL || '').trim());
  return site && gmailClientId(env) ? site : '';
}

export function securityHeaders(env) {
  const supabase = supabaseOrigin(env.SUPABASE_URL);
  // Sending from Gmail loads Google's sign-in script and talks to the Gmail API from the browser.
  const google = gmailClientId(env) ? 'https://accounts.google.com/gsi/' : '';
  const connect = ["'self'", supabase, google, google && 'https://gmail.googleapis.com'].filter(Boolean).join(' ');
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src 'self'${google ? ' https://accounts.google.com/gsi/client' : ''}`,
      `style-src 'self'${google ? ' https://accounts.google.com/gsi/style' : ''}`,
      "font-src 'self'",
      // Photos of the people we show are fetched from /api/photo/image and shown from a blob: URL.
      "img-src 'self' data: blob:",
      // Spoken lines arrive as fetched audio and play from a blob: URL; data: is a silent clip that
      // unlocks audio playback on the first tap (Safari).
      "media-src 'self' blob: data:",
      `connect-src ${connect}`,
      ...(google ? [`frame-src ${google}`] : []),
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  };
}

/** Map a request path to a file inside /public, or null if it must not be served. */
export function resolveStatic(pathname) {
  let p;
  try {
    // Contract links (/contract/<token>) all show the same page; it reads the token.
    p = /^\/contract\/[0-9a-f]{64}$/i.test(pathname) ? '/contract.html' : decodeURIComponent(ALIASES[pathname] || pathname);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.split('/').some((part) => part.startsWith('.'))) return null;
  const ext = path.extname(p).toLowerCase();
  if (!MIME[ext]) return null;
  const file = path.resolve(root, '.' + p);
  if (!file.startsWith(root + path.sep)) return null;
  return { file, mime: MIME[ext], immutable: /^\/(vendor|fonts)\//.test(p) };
}

export function createApp({
  env = process.env,
  search = createSearchService({ apiKey: env.TAVILY_API_KEY }),
  catalog = createCatalog({ remoteBase: dataUrlFor(env) }),
  research = createResearchCatalog({ remoteBase: dataUrlFor(env) }),
  ai = createAi({ apiKey: env.ANTHROPIC_API_KEY }),
  pro = createPro({ env }),
  fetchImpl = fetch,
  clock = () => Date.now(),
  lookup = undefined,
} = {}) {
  let active = 0,
    day = '',
    daily = 0;
  const rates = new Map();
  const catalogRates = new Map();
  const linkRates = new Map();
  let linkDay = '';
  let linkDaily = 0;
  const maxDaily = Number(env.MAX_SEARCHES_PER_DAY) || 100,
    maxConcurrent = Number(env.MAX_CONCURRENT_SEARCHES) || 3;
  const headers = securityHeaders(env);
  const stripe = stripeConfig(env);
  // With only STRIPE_SECRET_KEY set, this creates (or finds) the product, prices, webhook and portal.
  const stripeSetup = stripe?.auto ? startStripeSetup(stripe, { env, fetchImpl }) : null;
  if (stripe && !stripe.auto) stripe.status = 'ready';
  // Diamond is sold only once the database gives it its credits (supabase/022_diamond.sql). Ask now,
  // then every ten minutes until it says yes.
  if (stripe && env.SUPABASE_URL) {
    const askDiamond = async () => {
      try {
        const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
        const r = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/rpc/internium_plans`, {
          method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: '{}',
          signal: AbortSignal.timeout(10000),
        });
        const plans = r.ok ? await r.json() : [];
        stripe.diamondReady = Array.isArray(plans) && plans.includes('diamond');
        if (stripe.diamondReady && stripeSetup) stripeSetup.done.then(() => refreshPortal(stripe, { env, fetchImpl })).catch((e) => console.error('Stripe portal:', e.message));
      } catch {
        /* ask again later */
      }
      if (!stripe.diamondReady) setTimeout(askDiamond, 10 * 60_000).unref?.();
    };
    askDiamond();
  }
  const gatherCache = new Map(); // labId -> { at, value }; saves repeat lookups for 24 h
  const limits = createScoutLimits({ env, fetchImpl, clock });
  const scoutLite = createScoutLite({ limits, clock });
  const voice = createVoice({ env });
  const speech = createSpeech({ env });
  const transcriber = createTranscriber({ env });
  const seo = createSeo({ catalog, research, clock });
  const atlas = createAtlas({ catalog, research, clock }); // the night map on Home (/api/atlas, /atlas/us.svg, board rows)
  const resumeCheck = createResumeCheck({ env, clock });
  const admin = createAdmin({ env, fetchImpl, clock, ai });
  const visits = createVisits({ env, fetchImpl, clock });
  const people = createPeople({ env, fetchImpl, lookup, clock });

  async function readBody(req, limit) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (Buffer.byteLength(raw) > limit) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    }
    return raw;
  }

  const supabaseUrl = supabaseOrigin(env.SUPABASE_URL);
  const supabaseKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
  // For Schools: where pilot requests go. SCHOOLS_CONTACT_EMAIL is shown on the
  // page; requests are also saved to school_inquiries when the secret key is set.
  const schoolsEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.SCHOOLS_CONTACT_EMAIL || '') ? env.SCHOOLS_CONTACT_EMAIL : null;
  let inquiryDay = '';
  let inquiries = 0;
  async function schoolInquiry(req, res) {
    const send = (status, body) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not allowed.' });
      } catch {
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      }
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' });
    let input;
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 6000) return send(413, { error: 'That’s too long to send.' });
      }
      input = JSON.parse(raw || '{}');
    } catch {
      return send(400, { error: 'Send JSON.' });
    }
    const field = (k, n) => (typeof input?.[k] === 'string' ? input[k].trim().slice(0, n) : '');
    const row = {
      name: field('name', 100),
      email: field('email', 200),
      school: field('school', 160),
      role: field('role', 100) || null,
      students: field('students', 40) || null,
      message: field('message', 2000) || null,
    };
    if (field('website', 200)) return send(200, { ok: true }); // filled in by bots only
    if (row.name.length < 2 || row.school.length < 2) return send(400, { error: 'Add your name and your school.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return send(400, { error: 'Add a valid work email.' });
    const day = new Date(clock()).toISOString().slice(0, 10);
    if (day !== inquiryDay) (inquiryDay = day), (inquiries = 0);
    if (++inquiries > 40) return send(429, { error: schoolsEmail ? `Too many requests today. Email us at ${schoolsEmail}.` : 'Too many requests today. Try again tomorrow.' });
    let saved = false;
    if (supabaseUrl && env.SUPABASE_SECRET_KEY) {
      try {
        const r = await fetchImpl(`${supabaseUrl}/rest/v1/school_inquiries`, {
          method: 'POST',
          headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify(row),
          signal: AbortSignal.timeout(10000),
        });
        saved = r.ok;
      } catch {
        saved = false;
      }
    }
    // Never lose a request: without the database it goes to the server log.
    if (!saved) console.log('SCHOOL INQUIRY', JSON.stringify({ ...row, at: new Date(clock()).toISOString() }));
    return send(200, { ok: true });
  }

  // Which sign-in methods are switched on in Supabase (Authentication → Sign In /
  // Providers), so the Google button shows up by itself once Google is enabled.
  let providers = { at: 0, google: false, email: true };
  async function signInMethods() {
    if (!supabaseUrl || !supabaseKey) return { google: false, email: false };
    if (clock() - providers.at < 10 * 60 * 1000) return providers;
    try {
      const res = await fetchImpl(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseKey }, signal: AbortSignal.timeout(5000) });
      const data = res.ok ? await res.json() : {};
      providers = { at: clock(), google: !!data?.external?.google, email: data?.external?.email !== false };
    } catch {
      providers = { at: clock() - 9 * 60 * 1000, google: providers.google, email: providers.email }; // retry in a minute
    }
    return providers;
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, {
        ...headers,
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(data));
    };
    const url = new URL(req.url, 'http://localhost');

    // The phone app's pages are bundled inside the app, so its API calls come from the app's own
    // origin. Allow exactly those origins (CORS), and from then on treat the call like one from
    // this site, so the same-site checks below apply unchanged. Sign-in is a bearer token, never a
    // cookie, so this lets nothing else through.
    if (url.pathname.startsWith('/api/') && APP_ORIGINS.has(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Pro-Code, X-Search-Access-Code');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, headers);
        return res.end();
      }
      req.headers.origin = `https://${req.headers.host}`;
    }

    if (req.method === 'GET' && url.pathname === '/health')
      return send(200, { status: 'ok', searchConfigured: !!env.TAVILY_API_KEY });

    // One public address: pages opened on www or the old Render address move to SITE_URL.
    const canonical = canonicalRedirect(env.SITE_URL, req);
    if (canonical) {
      res.writeHead(301, { Location: canonical, 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (req.method === 'GET' && (url.pathname === '/api/internships' || url.pathname === '/api/research')) {
      // Free catalog searches: no provider calls, so only a light per-address limit.
      const ip = req.socket.remoteAddress || 'unknown';
      const b = catalogRates.get(ip) || { count: 0, until: clock() + 60000 };
      if (clock() > b.until) Object.assign(b, { count: 0, until: clock() + 60000 });
      if (++b.count > 90) return send(429, { error: 'Too many searches. Wait a minute.', code: 'rate_limited' });
      catalogRates.set(ip, b);
      if (catalogRates.size > 10000) for (const [k, v] of catalogRates) if (v.until < clock()) catalogRates.delete(k);
      const param = (k, max) => (url.searchParams.get(k) || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max);
      // Whole phrases work: "computer science internships in boston for undergrads".
      const { query, understood } = withPhrase({
        q: param('q', 240),
        city: param('city', 80),
        state: param('state', 40),
        radius: Math.min(Math.max(Number.parseInt(param('radius', 4), 10) || 0, 0), 500),
        remote: url.searchParams.get('remote') === 'true',
        season: param('season', 40),
        level: param('level', 40),
      }, clock());
      try {
        const data =
          url.pathname === '/api/research'
            ? await research.search({ ...query, limit: 60 })
            : await catalog.search({ ...query, limit: 80 });
        return send(200, { ...data, understood });
      } catch {
        return send(500, { error: 'Search failed. Try again.' });
      }
    }

    // ---- Billing (Stripe) ----------------------------------------------------------------
    if (req.method === 'POST' && url.pathname === '/api/stripe/webhook') {
      if (!stripe) return send(404, { error: 'Billing is not set up.' });
      let raw;
      try {
        raw = await readBody(req, 512 * 1024);
      } catch {
        return send(413, { error: 'Too large.' });
      }
      if (!stripe.webhookSecret) return send(503, { error: 'Billing is starting up.' }); // Stripe retries
      if (!verifyStripeSignature(raw, req.headers['stripe-signature'], stripe.webhookSecret, { now: clock() }))
        return send(400, { error: 'Bad signature.' });
      let event;
      try {
        event = JSON.parse(raw);
      } catch {
        return send(400, { error: 'Invalid JSON.' });
      }
      try {
        return send(200, { ok: true, result: await handleEvent(event, { cfg: stripe, env, fetchImpl }) });
      } catch (e) {
        console.error('Stripe webhook failed:', e.message);
        return send(500, { error: 'Could not save.' }); // Stripe retries for three days
      }
    }

    // ---- Account -------------------------------------------------------------------------
    if (req.method === 'POST' && url.pathname === '/api/account/delete') {
      if (!req.headers.origin || (() => { try { return new URL(req.headers.origin).host !== req.headers.host; } catch { return true; } })())
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      const user = await pro.user(req);
      if (!user) return send(401, { error: 'Sign in again, then delete your account.', code: 'signin_required' });
      let confirm = '';
      try {
        confirm = String(JSON.parse(await readBody(req, 1024)).confirm || '');
      } catch {
        return send(400, { error: 'Invalid JSON.' });
      }
      if (confirm !== 'DELETE') return send(400, { error: 'Type DELETE to confirm.' });
      try {
        const result = await deleteAccount({ user, env, stripe, fetchImpl });
        const mail = await sendMail(env, accountDeletedEmail(user.email), fetchImpl);
        console.log(`Account deleted (${result.cancelled} subscription(s) stopped, goodbye email ${mail.sent ? 'sent' : `not sent: ${mail.reason}`})`);
        return send(200, result);
      } catch (e) {
        if (e.status && e.status < 600) return send(e.status, { error: e.message });
        console.error('Account deletion failed:', e.message);
        return send(502, { error: 'Your account couldn’t be deleted. Try again in a minute.' });
      }
    }

    if (url.pathname.startsWith('/api/billing/')) {
      if (req.headers.origin && (() => { try { return new URL(req.headers.origin).host !== req.headers.host; } catch { return true; } })())
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      if (!billingReady(stripe)) return send(503, { error: 'Pro checkout isn’t open yet.', code: 'billing_off' });
      const user = await pro.user(req);
      if (!user) return send(401, { error: 'Sign in first, so Pro is attached to your account.', code: 'signin_required' });
      const origin = siteOrigin(env, req);
      try {
        if (req.method === 'GET' && url.pathname === '/api/billing/me') {
          const rows = await subscriptionsFor(user.id, env, fetchImpl);
          const cur = rows.find((r) => isActive(r, clock())) || null;
          return send(200, {
            active: !!cur,
            plan: cur?.plan || null,
            status: cur?.status || null,
            periodEnd: cur?.current_period_end || null,
            cancelAtPeriodEnd: !!cur?.cancel_at_period_end,
            canManage: rows.some((r) => r.customer_id),
          });
        }
        if (req.method === 'POST' && url.pathname === '/api/billing/checkout') {
          let plan = '';
          let trial = false;
          try {
            const b = JSON.parse(await readBody(req, 1024));
            plan = String(b.plan || '');
            trial = b.trial === true;
          } catch {
            return send(400, { error: 'Invalid JSON.' });
          }
          return send(200, await startCheckout({ cfg: stripe, env, user, plan, origin, trial, fetchImpl, now: clock() }));
        }
        // The Billing page (#plans/billing): plan, renewal, credits left, every payment and refund.
        if (req.method === 'GET' && url.pathname === '/api/billing/details') {
          const [details, who] = await Promise.all([billingDetails({ cfg: stripe, env, user, fetchImpl, now: clock() }), pro.identify(req)]);
          const left = who && who.kind !== 'free' ? await pro.remaining(who) : null;
          return send(200, {
            ...details,
            credits: left ? { left: left.credits, cap: left.cap, kind: who.kind } : null,
          });
        }
        if (req.method === 'POST' && (url.pathname === '/api/billing/cancel' || url.pathname === '/api/billing/resume')) {
          let reason = '';
          try {
            reason = String(JSON.parse((await readBody(req, 1024)) || '{}').reason || '');
          } catch {
            return send(400, { error: 'Invalid JSON.' });
          }
          const cancel = url.pathname === '/api/billing/cancel';
          return send(200, await setCancel({ cfg: stripe, env, user, cancel, reason, fetchImpl, now: clock() }));
        }
        if (req.method === 'POST' && url.pathname === '/api/billing/portal') {
          let flow = 'card';
          try {
            flow = String(JSON.parse((await readBody(req, 1024)) || '{}').flow || 'card');
          } catch {
            return send(400, { error: 'Invalid JSON.' });
          }
          return send(200, await openPortal({ cfg: stripe, env, user, origin, flow, fetchImpl, now: clock() }));
        }
        return send(404, { error: 'Not found.' });
      } catch (e) {
        if (e.status && e.status < 500) return send(e.status, { error: e.message, ...(e.code ? { code: e.code } : {}) });
        console.error('Billing error:', e.message);
        return send(502, { error: 'Stripe didn’t answer. Try again in a minute.' });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/pro/status') {
      const who = await pro.identify(req);
      if (who && who.kind !== 'preview') admin.touch(who.id); // the days they opened Internium (020)
      const [remaining, scout, connect] = await Promise.all([
        who && who.plan !== 'free' ? pro.remaining(who) : null,
        who && who.kind !== 'preview' ? limits.status(who) : null,
        who && who.plan === 'free' ? limits.connectStatus(who) : null,
      ]);
      if (scout && 'open' in scout) scout.open = scout.open && pro.budgetLeft() > 0;
      return send(200, {
        aiReady: ai.enabled,
        plan: who?.plan || null,
        tier: who ? who.tier || (who.plan === 'free' ? 'free' : 'pro') : null,
        remaining,
        scout,
        connect: connect || { left: limits.connects, of: limits.connects },
        costs: CREDIT_COST,
        school: who?.school || null,
        pilot: who?.pilot || null,
        trial: who?.trial || null,
        pass: who?.pass || null,
        // The free trial is for a first plan only: anyone who has had one before isn't offered it.
        trialOffer: billingReady(stripe) &&(!who || (who.plan === 'free' && !who.hadPlan)),
      });
    }

    if (url.pathname === '/api/schools/inquiry' && req.method === 'POST') return schoolInquiry(req, res);
    if (url.pathname === '/api/feedback' && req.method === 'POST') return admin.feedback(req, await pro.user(req), send);

    if (url.pathname === '/api/visit' && req.method === 'POST') return visits.handle(req, res, { headers, readBody }); // the private visit count (023)
    if (url.pathname.startsWith('/api/admin/') || url.pathname.startsWith('/api/contract/')) return admin.handle(req, res, url, headers);
    if (url.pathname === '/api/voice/speak' && req.method === 'POST') return speech.handle(req, res, { send, pro, fetchImpl, clock, readBody, headers });
    if (url.pathname === '/api/voice/transcribe' && req.method === 'POST') return transcriber.handle(req, res, { send, pro, fetchImpl, clock });
    if (url.pathname === '/api/voice/report' && req.method === 'POST') return transcriber.report(req, res, { send, readBody });
    if (url.pathname === '/api/layout/report' && req.method === 'POST') return transcriber.layout(req, res, { send, readBody });
    if (url.pathname === '/api/voice/parse' && req.method === 'POST') return voice.handle(req, res, { send, ai, pro, fetchImpl, clock, readBody });
    if (url.pathname === '/api/person' || url.pathname === '/api/photo/image') return people.handle(req, res, url, { send, headers });
    // "Boston" → Boston, MA; "Texas" → the state. So search boxes can ask for a town or a state in one field.
    if (url.pathname === '/api/place' && req.method === 'GET') {
      const t = townState(String(url.searchParams.get('q') || '').slice(0, 100));
      return send(200, { city: t.city, state: t.state, stateName: stateName(t.state), many: t.many });
    }
    if (url.pathname === '/api/scout/lite' && req.method === 'POST')
      return scoutLite.handle(req, res, { send, ai, pro, env, fetchImpl, headers });

    if ((url.pathname === '/api/resume-check' || url.pathname === '/api/resume-check/open') && req.method === 'POST')
      return resumeCheck.handle(req, res, url, { send, ai, pro, readBody });

    if (url.pathname.startsWith('/api/pro/') && req.method === 'POST') {
      const handled = await handlePro(req, res, url, { send, ai, pro, research, env, fetchImpl, clock, gatherCache, headers, lookup, limits });
      if (handled) return;
    }

    if (req.method === 'POST' && url.pathname === '/api/apply-links') {
      // Free: reads one listing's links (no AI). Limited per address and per day.
      if (req.headers.origin && (() => { try { return new URL(req.headers.origin).host !== req.headers.host; } catch { return true; } })())
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      const today = new Date(clock()).toISOString().slice(0, 10);
      if (linkDay !== today) (linkDay = today), (linkDaily = 0), linkRates.clear();
      const ip = req.socket.remoteAddress || 'unknown';
      const n = (linkRates.get(ip) || 0) + 1;
      if (n > 40 || linkDaily >= 3000) return send(429, { error: 'Too many lookups today. Try again tomorrow.', code: 'rate_limited' });
      let target = '';
      try {
        target = String(JSON.parse(await readBody(req, 4096)).url || '').slice(0, 2000);
      } catch {
        return send(400, { error: 'Invalid JSON.' });
      }
      if (!publicHttps(target)) return send(400, { error: 'Use a public https:// link.' });
      linkRates.set(ip, n);
      linkDaily++;
      return send(200, await findApplyLinks(target, fetchImpl, lookup ? { lookup } : {}));
    }

    // The night map's data and the dot-matrix US (lib/atlas.mjs).
    if ((url.pathname === '/api/atlas' || url.pathname === '/atlas/us.svg') && (await handleAtlas(req, res, url, { atlas, headers }))) return;

    if (req.method === 'GET' && url.pathname === '/api/config')
      return send(200, {
        searchConfigured: !!env.TAVILY_API_KEY,
        accessCodeRequired: !!env.SEARCH_ACCESS_CODE,
        // Publishable values only: safe for the browser by design.
        accounts:
          supabaseUrl && supabaseKey ? { url: supabaseUrl, key: supabaseKey, ...(({ google, email }) => ({ google, email, ...(google && googleButtonOrigin(env) ? { googleOrigin: googleButtonOrigin(env) } : {}) }))(await signInMethods()) } : null,
        internships: await catalog.info().catch(() => ({ size: 0, generatedAt: null })),
        research: await research.info().catch(() => ({ programs: 0, labs: 0, generatedAt: null })),
        pro: { ai: ai.enabled, preview: pro.previewEnabled, checkout: publicBilling(stripe) },
        freeWebSearch: env.FREE_WEB_SEARCH === 'on',
        schools: { email: schoolsEmail },
        scoutLite: ai.enabled && !!env.TAVILY_API_KEY,
        voice: ai.enabled,
        naturalVoice: ai.enabled && speech.enabled,
        voiceTranscribe: ai.enabled && transcriber.enabled,
        gmail: gmailClientId(env) ? { clientId: gmailClientId(env), replies: env.GMAIL_REPLY_CHECK === 'on' } : null,
      });

    if (req.method === 'POST' && url.pathname === '/api/search') {
      const origin = req.headers.origin;
      if (origin) {
        try {
          if (new URL(origin).host !== req.headers.host)
            return send(403, { error: 'Cross-origin searches are not allowed.' });
        } catch {
          return send(403, { error: 'Invalid origin.' });
        }
      }
      if (
        env.SEARCH_ACCESS_CODE &&
        !equal(req.headers['x-search-access-code'], env.SEARCH_ACCESS_CODE)
      )
        return send(401, { error: 'Enter the beta access code.', code: 'access_required' });
      if (!String(req.headers['content-type'] || '').startsWith('application/json'))
        return send(415, { error: 'Send JSON.' });
      let raw = '';
      try {
        for await (const chunk of req) {
          raw += chunk;
          if (Buffer.byteLength(raw) > 4096)
            throw new SearchError('Search request is too large.', 413);
        }
      } catch (e) {
        return send(e.status || 400, { error: e.message });
      }
      let input;
      try {
        input = JSON.parse(raw);
      } catch {
        return send(400, { error: 'Invalid JSON.' });
      }
      const today = new Date(clock()).toISOString().slice(0, 10);
      if (day !== today) {
        daily = 0;
        day = today;
      }
      // Deliberately ignore untrusted forwarded IP headers. Behind a proxy this is a conservative shared limit.
      const ip = req.socket.remoteAddress || 'unknown',
        bucket = rates.get(ip) || { count: 0, until: clock() + 60000 };
      if (clock() > bucket.until) {
        bucket.count = 0;
        bucket.until = clock() + 60000;
      }
      if (bucket.count >= 10 || daily >= maxDaily)
        return send(429, {
          error: 'Search limit reached. Try again later.',
          code: 'rate_limited',
        });
      if (active >= maxConcurrent)
        return send(429, {
          error: 'A few searches are already running. Try again in a moment.',
          code: 'busy',
        });
      if (!env.TAVILY_API_KEY)
        return send(503, {
          error: 'Search is temporarily unavailable. Try again later.',
          code: 'setup_required',
        });
      // The live web search costs money per query, so it's part of Pro. Free search
      // uses the catalogs, which cost nothing per student. FREE_WEB_SEARCH=on opens it to everyone.
      if (env.FREE_WEB_SEARCH !== 'on') {
        const who = await pro.identify(req);
        if (!who || who.plan === 'free')
          return send(402, { error: 'Searching the whole web is part of Pro.', code: 'pro_required' });
      }
      bucket.count++;
      rates.set(ip, bucket);
      daily++;
      active++;
      if (rates.size > 10000) for (const [k, v] of rates) if (v.until < clock()) rates.delete(k);
      try {
        const data = await search(input);
        return send(200, data);
      } catch (e) {
        return send(e.status || 500, {
          error: e instanceof SearchError ? e.message : 'Search could not complete. Try again.',
          code: e.code || 'search_failed',
        });
      } finally {
        active--;
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD')
      return send(405, { error: 'Method not allowed.' });

    // Pages are re-checked on every visit; an unchanged one answers 304 instead of downloading again.
    const sendPage = (type, body, cache = 'no-cache') => {
      const etag = `"${createHash('sha1').update(body).digest('base64url')}"`;
      const same = String(req.headers['if-none-match'] || '')
        .split(',')
        .some((t) => t.trim().replace('W/', '') === etag);
      res.writeHead(same ? 304 : 200, { ...headers, 'Content-Type': type, 'Cache-Control': cache, ETag: etag });
      return res.end(same || req.method === 'HEAD' ? undefined : body);
    };

    // Search engines: what to crawl, and the public pages.
    if (url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml') {
      const origin = siteOrigin(env, req);
      const body =
        url.pathname === '/robots.txt'
          ? `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /contract/\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`
          : await seo.sitemap(origin);
      res.writeHead(200, { ...headers, 'Content-Type': url.pathname.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (REDIRECTS[url.pathname]) {
      res.writeHead(301, { ...headers, Location: REDIRECTS[url.pathname] });
      return res.end();
    }
    // One address per page: /pricing.html and /guides/ move to /pricing and /guides.
    const tidy =
      Object.keys(ALIASES).find((k) => ALIASES[k] === url.pathname) || (/^[/][a-z0-9][a-z0-9/-]*[/]$/.test(url.pathname) && !url.pathname.includes('//') ? url.pathname.slice(0, -1) : '');
    if (tidy) {
      res.writeHead(301, { ...headers, Location: tidy + url.search });
      return res.end();
    }
    const article = !ALIASES[url.pathname] && !path.extname(url.pathname) && !url.pathname.startsWith('/api/') && (await seo.render(url.pathname, siteOrigin(env, req)).catch((e) => console.error('seo page failed:', e?.message)));
    if (article) return sendPage('text/html; charset=utf-8', article);
    const notFound = async () => {
      if (url.pathname.startsWith('/api/')) return send(404, { error: 'Not found.' });
      const page = await readFile(path.join(root, '404.html')).catch(() => null);
      if (!page) return send(404, { error: 'Not found.' });
      res.writeHead(404, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : page);
    };
    const target = resolveStatic(url.pathname);
    if (!target) return notFound();
    let bytes;
    try {
      bytes = await readFile(target.file);
    } catch {
      return notFound();
    }
    // Home: the freshest postings go into the board as plain HTML, so the proof shows before any script runs.
    if (url.pathname === '/') bytes = fillBoard(bytes, await atlas.boardRows(6).catch(() => ''));
    return sendPage(target.mime, bytes, target.immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  });
  server.on('close', () => stripeSetup?.stop());
  server.stripeReady = stripeSetup?.done || Promise.resolve();
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portArg = process.argv.indexOf('--port');
  const hostArg = process.argv.indexOf('--host');
  const port =
    Number(process.env.PORT) || (portArg >= 0 ? Number(process.argv[portArg + 1]) : 3000);
  const host = hostArg >= 0 ? process.argv[hostArg + 1] : '0.0.0.0';
  const app = createApp();
  app.listen(port, host, () => {
    console.log('Internium server ready');
    // Warm the catalogs so the first visitor doesn't wait for the download.
    fetch(`http://127.0.0.1:${port}/api/config`)
      .then(() => fetch(`http://127.0.0.1:${port}/api/atlas`)) // and the night map, built once from them
      .catch(() => {});
  });
  process.on('SIGTERM', () => app.close(() => process.exit(0)));
}
