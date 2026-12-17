// The owner's admin page (/admin) and the school-facing contract links (/contract/<token>).
//
// Admin: only signed-in accounts whose email is in ADMIN_EMAILS get in. Every
// change goes through this server with SUPABASE_SECRET_KEY, so the browser never
// touches contracts or schools directly.
//
// Contracts: drafted on /admin from a school's request, sent as a private link,
// accepted online by the school (name, title, email, time and IP are recorded),
// then activated into a school with its own access code.
import { contractQuote } from '../public/js/school-pricing.js';
import { stripeConfig, stripeApi, APP } from './stripe.mjs';
import { scoutWishes, runScout } from './scout.mjs';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const TOKEN = /^[0-9a-f]{64}$/i;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createAdmin({ env = {}, fetchImpl = fetch, clock = Date.now, ai = null } = {}) {
  let compareDay = '';
  let compares = 0;
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const pub = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
  const secret = env.SUPABASE_SECRET_KEY || '';
  const admins = String(env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => EMAIL.test(e));
  const provider = String(env.CONTRACT_PROVIDER || 'Internium').slice(0, 200);
  const governingLaw = String(env.CONTRACT_GOVERNING_LAW || '').slice(0, 80);
  const ready = () => !!(url && pub && secret && admins.length);

  async function db(path, { method = 'GET', body, prefer } = {}) {
    const res = await fetchImpl(`${url}${path}`, {
      method,
      headers: {
        apikey: secret,
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new HttpError(res.status >= 500 ? 502 : 400, data?.message || `Database error ${res.status}`);
    return data;
  }

  // Who is asking: their Supabase account, checked against ADMIN_EMAILS.
  const seen = new Map();
  async function isAdmin(req) {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !ready()) return false;
    const hit = seen.get(token);
    if (hit && clock() - hit.at < 60000) return hit.ok;
    let ok = false;
    try {
      const res = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: pub, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
      const user = res.ok ? await res.json() : null;
      ok = !!user?.email && admins.includes(String(user.email).toLowerCase());
    } catch {
      ok = false;
    }
    if (seen.size > 200) seen.clear();
    seen.set(token, { ok, at: clock() });
    return ok;
  }

  async function readJson(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 20000) throw new HttpError(413, 'That’s too large to send.');
    }
    try {
      return JSON.parse(raw || '{}');
    } catch {
      throw new HttpError(400, 'Send JSON.');
    }
  }

  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const int = (v, min, max) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  };
  const addMonths = (iso, months) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  };

  /** Build a contract row from what the admin typed. */
  function contractRow(input, existing = {}) {
    const merged = { ...existing, ...input };
    const plan = ['pilot', 'department', 'campus', 'custom'].includes(merged.plan) ? merged.plan : 'custom';
    const years = Number(merged.years) === 2 ? 2 : 1;
    const q = contractQuote({
      plan,
      students: merged.students ?? merged.seats,
      small: merged.small ?? merged.small_bundles,
      large: merged.large ?? merged.large_bundles,
      launch: merged.launch ?? merged.launch_support,
      years,
    });
    const today = new Date(clock()).toISOString().slice(0, 10);
    const startsOn = DATE.test(merged.startsOn || '') ? merged.startsOn : existing.starts_on || today;
    const endsOn = DATE.test(merged.endsOn || '')
      ? merged.endsOn
      : existing.ends_on && !('plan' in input) && !('years' in input) && !('startsOn' in input)
        ? existing.ends_on
        : addMonths(startsOn, plan === 'pilot' ? 5 : 12 * years);
    if (endsOn <= startsOn) throw new HttpError(400, 'The end date must be after the start date.');
    const override = merged.priceOverride === '' || merged.priceOverride == null ? null : int(merged.priceOverride, 0, 10000000);
    const domains = (Array.isArray(merged.domains) ? merged.domains : String(merged.domains || '').split(/[\s,]+/))
      .map((d) => String(d).trim().toLowerCase().replace(/^@/, ''))
      .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
      .slice(0, 10);
    const row = {
      provider: str(merged.provider, 200) || existing.provider || provider,
      governing_law: str(merged.governingLaw ?? merged.governing_law, 80),
      school_name: str(merged.schoolName ?? merged.school_name, 160),
      domains,
      contact_name: str(merged.contactName ?? merged.contact_name, 100),
      contact_email: str(merged.contactEmail ?? merged.contact_email, 200),
      staff_email: str(merged.staffEmail ?? merged.staff_email, 200).toLowerCase(),
      plan,
      seats: q.seats,
      pool_credits: q.pool,
      extra_credits: q.extra,
      small_bundles: int(merged.small ?? merged.small_bundles, 0, 10),
      large_bundles: int(merged.large ?? merged.large_bundles, 0, 10),
      launch_support: !!(merged.launch ?? merged.launch_support),
      years,
      price_per_year: override ?? q.perYear,
      starts_on: startsOn,
      ends_on: endsOn,
      payment_terms: str(merged.paymentTerms ?? merged.payment_terms, 200) || 'Net 30 from invoice',
      notes: str(merged.notes, 4000) || null,
    };
    if (row.school_name.length < 2) throw new HttpError(400, 'Add the school’s name.');
    if (row.contact_email && !EMAIL.test(row.contact_email)) throw new HttpError(400, 'The contact email doesn’t look right.');
    if (row.staff_email && !EMAIL.test(row.staff_email)) throw new HttpError(400, 'The staff email doesn’t look right.');
    return row;
  }

  // What the school sees on its contract link (no internal notes).
  const publicContract = (c) => ({
    status: c.status,
    provider: c.provider,
    governingLaw: c.governing_law,
    schoolName: c.school_name,
    domains: c.domains,
    contactName: c.contact_name,
    contactEmail: c.contact_email,
    staffEmail: c.staff_email,
    plan: c.plan,
    seats: c.seats,
    pool: c.pool_credits + c.extra_credits,
    small: c.small_bundles,
    large: c.large_bundles,
    launch: c.launch_support,
    years: c.years,
    pricePerYear: c.price_per_year,
    startsOn: c.starts_on,
    endsOn: c.ends_on,
    paymentTerms: c.payment_terms,
    sentAt: c.sent_at,
    accepted: c.accepted_at ? { name: c.accepted_name, title: c.accepted_title, email: c.accepted_email, at: c.accepted_at } : null,
  });

  async function getContract(id) {
    const rows = await db(`/rest/v1/school_contracts?id=eq.${id}&select=*`);
    if (!rows?.length) throw new HttpError(404, 'Contract not found.');
    return rows[0];
  }

  // ---- Admin routes ---------------------------------------------------------------
  async function adminRoute(req, reqUrl, send) {
    if (!ready()) throw new HttpError(503, 'The admin page needs ADMIN_EMAILS, SUPABASE_URL, the publishable key and SUPABASE_SECRET_KEY.');
    if (!(await isAdmin(req))) throw new HttpError(403, 'This page is for the Internium owner only.');
    const parts = reqUrl.pathname.split('/').filter(Boolean).slice(2); // after /api/admin
    const m = req.method;

    if (parts[0] === 'me' && m === 'GET') return send(200, { admin: true, provider, governingLaw });

    if (parts[0] === 'overview' && m === 'GET') {
      const [inquiries, contracts, schools] = await Promise.all([
        db('/rest/v1/school_inquiries?select=*&order=created_at.desc&limit=500'),
        db('/rest/v1/school_contracts?select=*&order=created_at.desc&limit=500'),
        db('/rest/v1/rpc/admin_schools', { method: 'POST', body: {} }),
      ]);
      return send(200, { inquiries, contracts, schools });
    }

    if (parts[0] === 'quote' && m === 'POST') {
      const body = await readJson(req);
      return send(200, contractQuote(body));
    }

    if (parts[0] === 'inquiries' && /^\d+$/.test(parts[1] || '') && m === 'PATCH') {
      const body = await readJson(req);
      const patch = {};
      if (['new', 'talking', 'contract', 'won', 'closed'].includes(body.status)) patch.status = body.status;
      if (typeof body.notes === 'string') patch.notes = body.notes.slice(0, 4000);
      const rows = await db(`/rest/v1/school_inquiries?id=eq.${parts[1]}`, { method: 'PATCH', body: patch, prefer: 'return=representation' });
      return send(200, rows?.[0] || null);
    }

    if (parts[0] === 'contracts' && !parts[1] && m === 'POST') {
      const body = await readJson(req);
      const row = contractRow(body);
      if (/^\d+$/.test(String(body.inquiryId || ''))) row.inquiry_id = Number(body.inquiryId);
      const rows = await db('/rest/v1/school_contracts', { method: 'POST', body: row, prefer: 'return=representation' });
      if (row.inquiry_id) await db(`/rest/v1/school_inquiries?id=eq.${row.inquiry_id}`, { method: 'PATCH', body: { status: 'contract' } });
      return send(201, rows[0]);
    }

    if (parts[0] === 'contracts' && UUID.test(parts[1] || '')) {
      const id = parts[1];
      const c = await getContract(id);
      const action = parts[2] || '';
      const update = async (patch) =>
        (await db(`/rest/v1/school_contracts?id=eq.${id}`, { method: 'PATCH', body: { ...patch, updated_at: new Date(clock()).toISOString() }, prefer: 'return=representation' }))[0];

      if (!action && m === 'PATCH') {
        if (!['draft', 'sent'].includes(c.status)) throw new HttpError(409, 'A signed or active contract can’t be edited. Cancel it and draft a new one.');
        const body = await readJson(req);
        // Any change to a sent contract takes it back to draft, so the school
        // never accepts terms that changed under them.
        return send(200, await update({ ...contractRow(body, c), status: 'draft', sent_at: null }));
      }
      if (action === 'send' && m === 'POST') {
        if (!['draft', 'sent'].includes(c.status)) throw new HttpError(409, `This contract is already ${c.status}.`);
        if (!c.governing_law) throw new HttpError(400, 'Add the governing law (for example, the state you’re based in) before sending.');
        if (!c.domains?.length) throw new HttpError(400, 'Add the school’s email domain before sending.');
        if (!EMAIL.test(c.staff_email || '')) throw new HttpError(400, 'Add the email of the school’s first staff admin before sending.');
        return send(200, await update({ status: 'sent', sent_at: new Date(clock()).toISOString() }));
      }
      if (action === 'mark-signed' && m === 'POST') {
        if (c.status !== 'sent') throw new HttpError(409, 'Send the contract first, then mark it signed.');
        const body = await readJson(req);
        const name = str(body.name, 100);
        if (name.length < 2) throw new HttpError(400, 'Add the name of the person who signed.');
        return send(200, await update({ status: 'signed', accepted_name: name, accepted_title: str(body.title, 100) || null, accepted_email: str(body.email, 200) || null, accepted_at: new Date(clock()).toISOString(), accepted_ip: 'signed on paper' }));
      }
      if (action === 'cancel' && m === 'POST') {
        if (c.status === 'active') throw new HttpError(409, 'This contract is active. Change or end the school in Schools instead.');
        return send(200, await update({ status: 'cancelled' }));
      }
      if (action === 'activate' && m === 'POST') {
        const result = await db('/rest/v1/rpc/admin_activate_contract', { method: 'POST', body: { p_contract: id } });
        return send(200, result);
      }
    }

    if (parts[0] === 'schools' && UUID.test(parts[1] || '') && m === 'PATCH') {
      const body = await readJson(req);
      const patch = {};
      if (DATE.test(body.endsOn || '')) patch.endsOn = body.endsOn;
      if (body.seats != null) patch.seats = int(body.seats, 1, 200000);
      if (body.pool != null) patch.pool = int(body.pool, 0, 10000000);
      if (body.addCredits != null) patch.addCredits = int(body.addCredits, -10000000, 10000000);
      if (Array.isArray(body.domains)) patch.domains = body.domains.map((d) => String(d).trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
      if (body.rotateCode === true) patch.rotateCode = true;
      if (EMAIL.test(body.staffEmail || '')) patch.staffEmail = body.staffEmail;
      const school = await db('/rest/v1/rpc/admin_update_school', { method: 'POST', body: { p_school: parts[1], p_patch: patch } });
      return send(200, school);
    }

    // ---- What AI really costs (017), and students still using credits from the old pilot (018) ----
    if (parts[0] === 'costs' && !parts[1] && m === 'GET') {
      const [costs, report] = await Promise.all([
        db('/rest/v1/rpc/admin_ai_costs', { method: 'POST', body: { p_days: 30 } }),
        db('/rest/v1/rpc/admin_pilots', { method: 'POST', body: {} }).catch(() => null),
      ]);
      const today = clock();
      const members = (report?.members || []).filter((x) => new Date(x.ends_at).valueOf() > today);
      return send(200, { costs, members });
    }

    // ---- Local Scout, old search against new, on one real request (costs real AI money) ----
    if (parts[0] === 'scout-compare' && !parts[1] && m === 'POST') {
      if (!ai?.enabled || !env.TAVILY_API_KEY) throw new HttpError(503, 'This needs ANTHROPIC_API_KEY and TAVILY_API_KEY.');
      const today = new Date(clock()).toISOString().slice(0, 10);
      if (compareDay !== today) (compareDay = today), (compares = 0);
      if (++compares > 20) throw new HttpError(429, 'That’s 20 comparisons today (about $35 of AI). Try again tomorrow.');
      let wishes;
      try {
        wishes = scoutWishes(await readJson(req), { maxPlaces: 1 });
      } catch (e) {
        throw new HttpError(400, e.message);
      }
      const run = async (mode) => {
        const started = clock();
        try {
          const r = await runScout(ai, { wishes, profile: {}, resume: '', today, tavilyKey: env.TAVILY_API_KEY, fetchImpl, mode });
          return { mode, ok: true, usd: r.cost, seconds: Math.round((clock() - started) / 1000), found: r.stats.found, open: r.postings.length, confirmed: r.postings.filter((p) => p.details?.status === 'open').length, contacts: r.contacts.length, postings: r.postings.map((p) => ({ title: p.title, employer: p.employer, url: p.url, fit: p.fit ?? null })) };
        } catch (e) {
          return { mode, ok: false, usd: e.cost || 0, seconds: Math.round((clock() - started) / 1000), error: String(e.message || e).slice(0, 200), found: 0, open: 0, confirmed: 0, contacts: 0, postings: [] };
        }
      };
      const [classic, split] = await Promise.all([run('classic'), run('split')]);
      const key = (u) => String(u).replace(/[#?].*$/, '').replace(/[/]$/, '').toLowerCase();
      const both = split.postings.filter((p) => classic.postings.some((q) => key(q.url) === key(p.url))).length;
      console.log(`AI scout-compare $${(classic.usd + split.usd).toFixed(4)} classic $${classic.usd.toFixed(4)} (${classic.open} open) split $${split.usd.toFixed(4)} (${split.open} open)`);
      return send(200, { wishes: { field: wishes.field, city: wishes.city, state: wishes.state }, classic, split, both });
    }

    // ---- The dashboard: everyone with an account, what they did, and checkout tries (020) ----
    // ---- Visits to the website, counted without cookies or IP addresses (023) ----
    if (parts[0] === 'visits' && !parts[1] && m === 'GET') return send(200, await db('/rest/v1/rpc/admin_visits', { method: 'POST', body: { p_days: 30 } }));

    if (parts[0] === 'people' && !parts[1] && m === 'GET') {
      const [people, activity, tries] = await Promise.all([
        db('/rest/v1/rpc/admin_people', { method: 'POST', body: {} }),
        db('/rest/v1/rpc/admin_activity', { method: 'POST', body: { p_days: 30 } }),
        checkouts().catch((err) => ({ error: err.message })),
      ]);
      return send(200, { people, activity, checkouts: tries });
    }
    if (parts[0] === 'people' && UUID.test(parts[1] || '') && m === 'GET') {
      return send(200, await db('/rest/v1/rpc/admin_activity', { method: 'POST', body: { p_days: 365, p_user: parts[1] } }));
    }
    if (parts[0] === 'feedback' && !parts[1] && m === 'GET') {
      const [site, report] = await Promise.all([
        db('/rest/v1/rpc/admin_feedback', { method: 'POST', body: {} }),
        db('/rest/v1/rpc/admin_pilots', { method: 'POST', body: {} }).catch(() => ({ feedback: [] })),
      ]);
      return send(200, { site, pilot: report?.feedback || [] });
    }
    if (parts[0] === 'feedback' && /^\d+$/.test(parts[1] || '') && m === 'PATCH') {
      const body = await readJson(req);
      if (!['new', 'seen', 'done'].includes(body.status)) throw new HttpError(400, 'Status is new, seen or done.');
      await db('/rest/v1/rpc/admin_feedback_status', { method: 'POST', body: { p_id: Number(parts[1]), p_status: body.status } });
      return send(200, { ok: true });
    }

    throw new HttpError(404, 'Not found.');
  }

  // Internium's Stripe Checkout pages from the last few hundred, newest first. "complete" is paid;
  // "expired" means they opened checkout and left; "open" is less than a day old and not paid yet.
  let tryCache = null;
  async function checkouts() {
    const cfg = stripeConfig(env);
    if (!cfg) return null;
    if (tryCache && clock() - tryCache.at < 60000) return tryCache.rows;
    const rows = [];
    let after = '';
    for (let i = 0; i < 3; i++) {
      const page = await stripeApi(cfg, `/checkout/sessions?limit=100${after ? `&starting_after=${after}` : ''}`, {}, fetchImpl);
      const list = Array.isArray(page?.data) ? page.data : [];
      for (const s of list) {
        if (s.metadata?.app !== APP) continue;
        rows.push({
          id: s.id,
          at: new Date(Number(s.created) * 1000).toISOString(),
          status: s.status,
          paid: s.payment_status === 'paid' || s.status === 'complete',
          amount: Number(s.amount_total || 0) / 100,
          currency: String(s.currency || 'usd').toUpperCase(),
          plan: s.metadata?.plan || '',
          user_id: s.client_reference_id || s.metadata?.user_id || '',
          email: s.customer_details?.email || s.customer_email || '',
        });
      }
      if (!page?.has_more || !list.length) break;
      after = list[list.length - 1].id;
    }
    rows.sort((a, b) => (a.at < b.at ? 1 : -1));
    tryCache = { at: clock(), rows };
    return rows;
  }

  // ---- For every student: the days they opened Internium, and the feedback form ----------
  const touched = new Map();
  /** Note that a signed-in student opened Internium today (at most every 30 minutes each). */
  function touch(userId) {
    if (!UUID.test(String(userId || '')) || !url || !secret) return;
    const last = touched.get(userId);
    if (last && clock() - last < 30 * 60000) return;
    if (touched.size > 5000) touched.clear();
    touched.set(userId, clock());
    db('/rest/v1/rpc/touch_active', { method: 'POST', body: { p_user: userId } }).catch(() => {}); // before 020 is run
  }

  const KINDS = ['idea', 'problem', 'praise', 'other'];
  const tries = new Map();
  /** POST /api/feedback: { kind, message, page?, email? }. who is the signed-in student, or null. */
  async function feedback(req, who, send) {
    if (!url || !secret) return send(503, { error: 'Feedback isn’t available right now. Email support@internium.app instead.' });
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not allowed.' });
      } catch {
        return send(403, { error: 'Cross-origin requests are not allowed.' });
      }
    }
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 80);
    const hour = Math.floor(clock() / 3600000);
    const key = `${who?.id || ip}:${hour}`;
    const n = (tries.get(key) || 0) + 1;
    if (tries.size > 5000) tries.clear();
    tries.set(key, n);
    if (n > 8) return send(429, { error: 'Thanks! That’s a lot of feedback for one hour. Try again later.' });
    let body;
    try {
      body = await readJson(req);
    } catch (err) {
      return send(err.status || 400, { error: err.message });
    }
    const message = str(body.message, 2000);
    if (message.length < 3) return send(400, { error: 'Write a few words first.' });
    const kind = KINDS.includes(body.kind) ? body.kind : 'other';
    const typed = str(body.email, 200);
    if (typed && !EMAIL.test(typed)) return send(400, { error: 'That email doesn’t look right. Leave it empty if you don’t want a reply.' });
    const email = who?.email || typed;
    const page = str(body.page, 100).replace(/[^\w#/.-]/g, '');
    try {
      await db('/rest/v1/rpc/submit_site_feedback', { method: 'POST', body: { p_user: who?.id || null, p_email: email, p_kind: kind, p_message: message, p_page: page } });
    } catch (err) {
      console.error('feedback', err.message);
      return send(502, { error: 'That didn’t send. Try again, or email support@internium.app.' });
    }
    return send(200, { ok: true });
  }

  // ---- Contract links (for schools) ------------------------------------------------
  const accepts = new Map();
  async function contractRoute(req, reqUrl, send) {
    if (!url || !secret) throw new HttpError(503, 'Contracts aren’t available right now.');
    const [, , , token, action] = reqUrl.pathname.split('/'); // /api/contract/<token>[/accept]
    if (!TOKEN.test(token || '')) throw new HttpError(404, 'This contract link isn’t valid.');
    const rows = await db(`/rest/v1/school_contracts?token=eq.${token}&select=*`);
    const c = rows?.[0];
    if (!c || ['draft', 'cancelled'].includes(c.status)) throw new HttpError(404, 'This contract link isn’t valid, or the contract was withdrawn.');
    if (!action && req.method === 'GET') return send(200, publicContract(c));
    if (action === 'accept' && req.method === 'POST') {
      if (c.status !== 'sent') throw new HttpError(409, 'This contract has already been accepted.');
      const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 80);
      const n = (accepts.get(ip) || 0) + 1;
      accepts.set(ip, n);
      if (n > 20) throw new HttpError(429, 'Too many tries. Try again later.');
      const body = await readJson(req);
      const name = str(body.name, 100);
      const title = str(body.title, 100);
      const email = str(body.email, 200);
      if (name.length < 2) throw new HttpError(400, 'Type your full name to sign.');
      if (title.length < 2) throw new HttpError(400, 'Add your job title.');
      if (!EMAIL.test(email)) throw new HttpError(400, 'Add your work email.');
      if (body.agree !== true) throw new HttpError(400, 'Tick the box to confirm you agree and can sign for your school.');
      const updated = await db(`/rest/v1/school_contracts?token=eq.${token}&status=eq.sent`, {
        method: 'PATCH',
        body: { status: 'signed', accepted_name: name, accepted_title: title, accepted_email: email, accepted_at: new Date(clock()).toISOString(), accepted_ip: ip, updated_at: new Date(clock()).toISOString() },
        prefer: 'return=representation',
      });
      if (!updated?.length) throw new HttpError(409, 'This contract has already been accepted.');
      console.log(`CONTRACT SIGNED ${c.school_name} by ${name} (${title})`);
      return send(200, publicContract(updated[0]));
    }
    throw new HttpError(404, 'Not found.');
  }

  /** Returns true when it handled the request. */
  async function handle(req, res, reqUrl, headers) {
    const isAdminApi = reqUrl.pathname.startsWith('/api/admin/');
    const isContractApi = reqUrl.pathname.startsWith('/api/contract/');
    if (!isAdminApi && !isContractApi) return false;
    const send = (status, body) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
      res.end(JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          send(403, { error: 'Cross-origin requests are not allowed.' });
          return true;
        }
      } catch {
        send(403, { error: 'Cross-origin requests are not allowed.' });
        return true;
      }
    }
    if (req.method !== 'GET' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
      send(415, { error: 'Send JSON.' });
      return true;
    }
    try {
      await (isAdminApi ? adminRoute(req, reqUrl, send) : contractRoute(req, reqUrl, send));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('admin', err);
      send(err instanceof HttpError ? err.status : 500, { error: err instanceof HttpError ? err.message : 'Something went wrong.' });
    }
    return true;
  }

  return { handle, touch, feedback };
}
