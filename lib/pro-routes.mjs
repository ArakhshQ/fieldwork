// HTTP routes for Internium Pro. Every route: same-origin JSON POST, AI
// configured, Pro access, one unit of that tool's monthly allowance, then the work.
import { AiError } from './ai.mjs';
import { gatherLab, writeBriefing, writeEmail } from './outreach.mjs';
import { sniff, docxText, MAX_UPLOAD_BYTES } from './docs.mjs';
import { transcribePdf, review, buildApplication, applicationEmail, interviewQuestions, interviewFeedback, letterKit, coachRequest } from './tools.mjs';
import { scoutWishes, runScout, localIntroEmail, BLOCKED } from './scout.mjs';
import { parseAts, greenhouseForm, fillForm, submitSteps } from './forms.mjs';
import { findApplyLinks } from './applylinks.mjs';
import { runConnect, writePersonEmail, PURPOSES } from './connect.mjs';
import { draftCoachRequest, editDraft, readParts } from './draft-coach.mjs';
import { resetDay } from './scout-limits.mjs';

const ROUTES = {
  '/api/pro/briefing': { action: 'briefing' },
  '/api/pro/email': { action: 'email' },
  '/api/pro/resume-import': { action: 'import', limit: Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 4096 },
  '/api/pro/review': { action: 'review' },
  '/api/pro/application': { action: 'application' },
  '/api/pro/interview/start': { action: 'interview' },
  '/api/pro/interview/answer': { action: 'chat' },
  '/api/pro/letter': { action: 'letter' },
  '/api/pro/coach': { action: 'chat', stream: true },
  '/api/pro/scout': { action: 'scout', stream: true },
  '/api/pro/local-email': { action: 'email' },
  '/api/pro/apply-email': { action: 'email' },
  '/api/pro/form': { action: 'form' },
  '/api/pro/connect': { action: 'connect' },
  '/api/pro/connect-email': { action: 'email' },
  '/api/pro/draft-coach': { action: 'chat' },
};

const PRO_ERRORS = {
  not_pro: [402, 'This is a Pro feature.', 'pro_required'],
  limit: [429, 'You’ve used this month’s Pro credits. They refill on the 1st.', 'pro_limit'],
  school_limit: [429, 'You’ve used this month’s AI credits from your school. They refill on the 1st.', 'pro_limit'],
  budget: [503, 'Pro tools are paused for today. Try again tomorrow.', 'pro_paused'],
  unavailable: [503, 'Couldn’t check your Pro plan. Try again.', 'pro_unavailable'],
};

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

async function readBody(req, limit) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw Object.assign(new Error('That’s too large to send.'), { status: 413 });
  }
  return raw;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function extractPage(url, { tavilyKey, fetchImpl }) {
  if (!tavilyKey) throw new AiError('Paste the listing text instead; page reading isn’t set up.', 422, 'paste_needed');
  const res = await fetchImpl('https://api.tavily.com/extract', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tavilyKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls: [url], extract_depth: 'basic' }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => ({})) : {};
  const text = String(data.results?.[0]?.raw_content || '');
  if (text.length < 200)
    throw new AiError('We couldn’t read that page. Copy the listing text from your browser and paste it instead.', 422, 'paste_needed');
  return text;
}

/**
 * Find a listing's own page from its title alone (a saved item or application with no link).
 * One basic Tavily search; job boards that hide postings are skipped. Returns '' when unsure.
 */
export async function findListing(title, { tavilyKey, fetchImpl }) {
  if (!tavilyKey || title.trim().length < 6) return '';
  const res = await fetchImpl('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tavilyKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `${title} application`, max_results: 5, search_depth: 'basic', exclude_domains: BLOCKED }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => ({})) : {};
  for (const r of Array.isArray(data.results) ? data.results : []) {
    try {
      const u = new URL(String(r?.url || ''));
      const host = u.hostname.replace(/^www\./, '');
      if (u.protocol === 'https:' && !BLOCKED.some((d) => host === d || host.endsWith(`.${d}`))) return u.href;
    } catch {
      /* not a link */
    }
  }
  return '';
}

/** What to say when a use was refused. Students who joined the old pilot keep its credits until it ends; they don't refill. */
function refusal(who, reason) {
  if (who.pass && reason === 'limit')
    return [429, 'You’ve used the 300 AI credits in your week pass. Pro has 1,000 a month, and free features keep working.', 'pro_limit'];
  if (who.kind === 'trial' && reason === 'limit')
    return [429, 'You’ve used the AI credits in your free trial. When the trial ends and your plan starts, you get 1,000 credits a month. Free features keep working.', 'pro_limit'];
  if (who.kind !== 'pilot' || reason !== 'limit') return PRO_ERRORS[reason] || PRO_ERRORS.unavailable;
  const { credits } = who.pilot;
  const left = credits ? `You have ${credits} credit${credits === 1 ? '' : 's'} left, and this needs more.` : 'You’ve used your pilot credits.';
  return [429, `${left} Thank you for testing Internium! Free features keep working, and Pro has 1,000 credits a month.`, 'pro_limit'];
}

/** Handles /api/pro/* routes. Returns true when it answered the request. */
export async function handlePro(req, res, url, ctx) {
  const route = ROUTES[url.pathname];
  if (!route || req.method !== 'POST') return false;
  const { send, ai, pro, research, env, fetchImpl, clock, gatherCache, lookup, limits } = ctx;
  if (!sameOrigin(req)) return send(403, { error: 'Cross-origin requests are not allowed.' }), true;
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Send JSON.' }), true;
  if (!ai.enabled) return send(503, { error: 'Pro tools aren’t switched on yet.', code: 'ai_not_configured' }), true;
  let input;
  try {
    input = obj(JSON.parse(await readBody(req, route.limit || 64 * 1024)));
  } catch (e) {
    return send(e.status || 400, { error: e.status ? e.message : 'Invalid JSON.' }), true;
  }
  const who = await pro.identify(req);
  // Connect's search has a few free uses a month for every account; everything else here is Pro.
  const freeUse = !!who && who.plan === 'free' && url.pathname === '/api/pro/connect' && !!limits?.claimConnect;
  if (!who || (who.plan === 'free' && !freeUse)) return send(402, { error: PRO_ERRORS.not_pro[1], code: 'pro_required' }), true;

  const profile = obj(input.profile);
  const resume = str(input.resume, 8000);

  // Validate before spending allowance.
  let lab = null;
  if (url.pathname === '/api/pro/briefing' || url.pathname === '/api/pro/email') {
    lab = await research.findLab(String(input.labId || ''));
    if (!lab) return send(404, { error: 'That lab isn’t in our list anymore. Search again.' }), true;
  }
  let coach = null;
  let edit = null;
  let wishes = null;
  try {
    if (route.action === 'chat' && route.stream) coach = coachRequest({ messages: input.messages, profile, resume, workspace: input.workspace, voice: input.voice === true });
    if (route.action === 'scout' || url.pathname === '/api/pro/local-email') wishes = scoutWishes(obj(input.wishes));
    if (route.action === 'scout' && !env.TAVILY_API_KEY)
      throw new AiError('Local Scout isn’t set up yet: page reading needs a TAVILY_API_KEY.', 503, 'ai_not_configured');
    if (route.action === 'form') {
      const pasted = str(input.text, 40000).trim();
      if (pasted.length < 80 && !/^https:\/\/[^\s]+$/.test(str(input.url, 2000)))
        throw new AiError('Add a link to their application form, or paste the form’s text.', 400, 'bad_request');
    }
    if (url.pathname === '/api/pro/apply-email' && !str(obj(input.listing).title, 300).trim())
      throw new AiError('Pick an application first.', 400, 'bad_request');
    if (url.pathname === '/api/pro/local-email' && !str(input.org, 120).trim())
      throw new AiError('Pick an organization first.', 400, 'bad_request');
    if (route.action === 'review' && str(input.text, 20000).trim().length < 80)
      throw new AiError('Add the full text to review (at least a few lines).', 400, 'bad_request');
    if (route.action === 'application') {
      const pasted = str(input.text, 40000).trim();
      // With only a title, Internium looks the listing up itself.
      const canLook = !!env.TAVILY_API_KEY && str(input.title, 300).trim().length >= 6;
      if (pasted.length < 200 && !/^https:\/\/[^\s]+$/.test(str(input.url, 2000)) && !canLook)
        throw new AiError('Add a listing link that starts with https://, or paste the listing text.', 400, 'bad_request');
    }
    if (route.action === 'chat' && url.pathname.endsWith('/answer') && str(input.answer, 4000).trim().length < 2)
      throw new AiError('Write an answer first.', 400, 'bad_request');
    if (url.pathname === '/api/pro/draft-coach') {
      edit = { parts: readParts(obj(input.parts)), messages: input.messages, about: str(input.about, 2000), voice: input.voice === true, profile, resume };
      draftCoachRequest(edit); // refuses an empty draft or question before any credits are used
    }
    if (route.action === 'connect' && str(input.ask, 600).trim().length < 8)
      throw new AiError('Tell us who you’re looking for, in a sentence.', 400, 'bad_request');
    if (url.pathname === '/api/pro/connect-email' && !str(obj(input.person).name, 100).trim())
      throw new AiError('Pick a person first.', 400, 'bad_request');
    if (route.action === 'letter' && !str(input.recommender, 100).trim())
      throw new AiError('Add who you’re asking.', 400, 'bad_request');
  } catch (e) {
    if (e instanceof AiError) return send(e.status, { error: e.message, code: e.code }), true;
    throw e;
  }

  // Local Scout has its own weekly budget on top of credits. Preview codes are shared, so they have only credits.
  const week = route.action === 'scout' && limits && who.kind !== 'preview' ? await limits.claim(who, wishes.places.length) : null;
  if (week && !week.ok) {
    const error =
      week.per === 'pass'
        ? `You’ve used the ${week.of} Local Scout searches in your week pass. Every other tool still works.`
        : week.per === 'day'
        ? `That’s ${week.of} Local Scout searches today, the fair-use limit. They start again tomorrow, and every other tool still works.`
        : week.per === 'month'
          ? `You’ve used this month’s ${week.of} Local Scout searches. They start again on ${resetDay(week)}. Your credits weren’t touched, and every other tool still works.`
          : `You’ve used this week’s Local Scout. It starts again on ${resetDay(week)}. Your credits weren’t touched, and every other tool still works.`;
    return send(429, { error, code: 'scout_week' }), true;
  }
  let free = null;
  if (freeUse) {
    if (pro.budgetLeft() <= 0) return send(429, { error: 'Free searches are busy right now. Try again tomorrow.', code: 'busy' }), true;
    free = await limits.claimConnect(who);
    if (!free.ok)
      return send(402, { error: `You’ve used your ${free.of} free Connect searches this month. They start again on ${resetDay(free)}. Pro has 1,000 credits a month.`, code: 'pro_required' }), true;
  }
  // Local Scout is included for paying subscribers (60 a month on Pro, no monthly limit on Diamond):
  // it counts against that allowance and spends no credits.
  const included = route.action === 'scout' && who.kind === 'subscriber' && !!week;
  // Included searches skip pro.consume, so they check the day's AI budget themselves.
  const quota = free ? { ok: true } : included ? (pro.budgetLeft() > 0 ? { ok: true, remaining: null } : { ok: false, reason: 'budget' }) : await pro.consume(who, route.action);
  if (!quota.ok) {
    await week?.release(false);
    const [status, error, code] = refusal(who, quota.reason);
    return send(status, { error, code }), true;
  }
  // Each extra city in one Local Scout search costs its own credits, all or nothing.
  const extraCities = route.action === 'scout' && !included ? wishes.places.length - 1 : 0;
  for (let i = 0; i < extraCities; i++) {
    const more = await pro.consume(who, 'scout_city');
    if (more.ok) {
      quota.remaining = more.remaining;
      continue;
    }
    await week?.release(false);
    await pro.refund(who, 'scout');
    for (let j = 0; j < i; j++) await pro.refund(who, 'scout_city');
    const [status, error, code] = refusal(who, more.reason);
    return send(status, { error: more.reason === 'limit' ? `Searching ${wishes.places.length} cities needs more credits than you have left this month. Try fewer cities.` : error, code }), true;
  }
  const refundScout = async () => {
    await week?.release(true);
    if (included) return;
    await pro.refund(who, 'scout');
    for (let i = 0; i < extraCities; i++) await pro.refund(who, 'scout_city');
  };
  const log = (cost) => {
    pro.record(cost, who, url.pathname.replace('/api/pro/', '').replace('/', '-'));
    console.log(`AI ${route.action} ${url.pathname} $${(cost || 0).toFixed(4)} (${who.kind})`);
  };

  if (route.action === 'scout') {
    res.writeHead(200, {
      ...ctx.headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    const emit = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    // Keep the connection alive through long searches.
    const beat = setInterval(() => res.write(': still working\n\n'), 15000);
    try {
      const result = await runScout(ai, {
        wishes,
        profile,
        resume,
        today: new Date(clock()).toISOString().slice(0, 10),
        tavilyKey: env.TAVILY_API_KEY,
        fetchImpl,
        progress: (stage, text) => emit({ stage, text }),
        mode: env.SCOUT_SEARCH === 'classic' ? 'classic' : 'split',
      });
      log(result.cost);
      await week?.settle(result.cost);
      let remaining = quota.remaining;
      if (!result.postings.length && !result.contacts.length) {
        await refundScout();
        remaining = undefined;
      }
      emit({ done: true, postings: result.postings, contacts: result.contacts, stats: result.stats, remaining, refunded: remaining === undefined });
    } catch (e) {
      log(e.cost || 0);
      await week?.settle(e.cost || 0);
      await refundScout();
      emit({ error: e instanceof AiError ? e.message : 'Something went wrong. Your credits were returned. Try again.' });
    } finally {
      clearInterval(beat);
    }
    res.end();
    return true;
  }

  if (route.stream) {
    res.writeHead(200, {
      ...ctx.headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    const emit = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    try {
      const { cost } = await ai.stream(coach, (t) => emit({ t }));
      log(cost);
      emit({ done: true, remaining: quota.remaining });
    } catch (e) {
      emit({ error: e instanceof AiError ? e.message : 'Something went wrong. Try again.' });
    }
    res.end();
    return true;
  }

  try {
    let out;
    switch (url.pathname) {
      case '/api/pro/briefing': {
        let cached = gatherCache.get(lab.id);
        if (!cached || clock() - cached.at > 86400000) {
          cached = { at: clock(), value: await gatherLab(lab, { fetchImpl, tavilyKey: env.TAVILY_API_KEY, mailto: env.CONTACT_EMAIL }) };
          gatherCache.set(lab.id, cached);
          if (gatherCache.size > 300) gatherCache.delete(gatherCache.keys().next().value);
        }
        const g = cached.value;
        const { briefing, cost } = await writeBriefing(ai, lab, g, profile, resume);
        log(cost);
        out = {
          briefing,
          emails: g.emails,
          labUrl: g.labUrl,
          papers: g.papers.map(({ title, year, venue, url: link }) => ({ title, year, venue, url: link })),
        };
        break;
      }
      case '/api/pro/email': {
        const { email, cost } = await writeEmail(ai, lab, obj(input.briefing), profile, resume, {
          kind: input.kind === 'followup' ? 'followup' : 'first',
          previous: str(input.previous, 4000),
        });
        log(cost);
        out = { email };
        break;
      }
      case '/api/pro/resume-import': {
        const buf = Buffer.from(str(input.data, route.limit), 'base64');
        if (!buf.length || buf.length > MAX_UPLOAD_BYTES) throw new AiError('Upload a file under 4 MB.', 413, 'too_large');
        const type = sniff(buf);
        let text = '';
        if (type === 'pdf') {
          const r = await transcribePdf(ai, buf.toString('base64'));
          log(r.cost);
          text = r.text;
        } else if (type === 'zip') {
          try {
            text = docxText(buf);
          } catch (e) {
            throw new AiError(e.message || 'We couldn’t read that Word file.', 422, 'unreadable');
          }
        } else if (type === 'text') {
          text = buf.toString('utf8');
        } else {
          throw new AiError('Upload a PDF, a Word (.docx) file or a text file.', 415, 'bad_type');
        }
        text = text.replace(/\r/g, '').trim().slice(0, 12000);
        if (text.length < 40) throw new AiError('We couldn’t find text in that file. Try pasting it instead.', 422, 'unreadable');
        out = { text };
        break;
      }
      case '/api/pro/review': {
        const r = await review(ai, {
          kind: input.kind === 'essay' ? 'essay' : 'resume',
          text: str(input.text, 20000),
          prompt: str(input.prompt, 3000),
          target: str(input.target, 6000),
          profile,
        });
        log(r.cost);
        out = { review: r.result };
        break;
      }
      case '/api/pro/application': {
        let target = /^https:\/\/[^\s]+$/.test(str(input.url, 2000)) ? str(input.url, 2000) : '';
        let located = '';
        if (!target && str(input.text, 40000).trim().length < 200) {
          located = await findListing(str(input.title, 300), { tavilyKey: env.TAVILY_API_KEY, fetchImpl });
          if (!located) throw new AiError('We couldn’t find this listing on the web. Add its link or paste its text.', 422, 'paste_needed');
          target = located;
        }
        // Read the page's own links at the same time: they are exact, unlike page text.
        const linksP = target ? findApplyLinks(target, fetchImpl, lookup ? { lookup } : {}).catch(() => ({ links: [], emails: [] })) : Promise.resolve({ links: [], emails: [] });
        const page = str(input.text, 40000).trim().length >= 200 ? str(input.text, 40000) : await extractPage(target, { tavilyKey: env.TAVILY_API_KEY, fetchImpl });
        const r = await buildApplication(ai, {
          page,
          url: target,
          title: str(input.title, 300),
          profile,
          resume,
          today: new Date(clock()).toISOString().slice(0, 10),
        });
        log(r.cost);
        const found = await linksP;
        const ap = r.result.apply;
        if (!ap.url && found.links[0]) ap.url = found.links[0].url;
        if (!ap.email && found.emails[0]) ap.email = found.emails[0];
        if (ap.method === 'unclear') ap.method = ap.url && !ap.email ? 'online' : ap.email && !ap.url ? 'email' : 'unclear';
        ap.links = found.links;
        ap.emails = found.emails;
        out = { application: r.result, ...(located ? { found: located } : {}) };
        break;
      }
      case '/api/pro/form': {
        const formUrl = str(input.url, 2000);
        const pasted = str(input.text, 40000).trim();
        const ats = pasted.length >= 80 ? null : parseAts(formUrl);
        const exact = ats?.ats === 'greenhouse' ? await greenhouseForm(ats, fetchImpl) : null;
        const page = exact ? '' : pasted.length >= 80 ? pasted : await extractPage(ats?.form || formUrl, { tavilyKey: env.TAVILY_API_KEY, fetchImpl });
        const l = obj(input.listing);
        const r = await fillForm(ai, {
          fields: exact?.fields,
          page,
          listing: { title: str(l.title, 300) || exact?.title || '', organization: str(l.organization, 200) || exact?.organization || '', summary: str(l.summary, 600) },
          profile,
          resume,
          email: str(input.email, 200),
          today: new Date(clock()).toISOString().slice(0, 10),
        });
        log(r.cost);
        out = { form: { source: exact ? 'exact' : 'read', ats: ats?.ats || '', formUrl: ats?.form || formUrl, fields: r.fields, coverLetter: r.coverLetter, steps: submitSteps(ats?.ats) } };
        break;
      }
      case '/api/pro/apply-email': {
        const l = obj(input.listing);
        const listing = {
          title: str(l.title, 300),
          organization: str(l.organization, 200),
          summary: str(l.summary, 600),
          requirements: (Array.isArray(l.requirements) ? l.requirements : []).slice(0, 12).map((r) => str(r, 200)),
          howToApply: str(l.howToApply, 400),
        };
        const r = await applicationEmail(ai, { listing, profile, resume, kind: input.kind === 'followup' ? 'followup' : 'apply', previous: str(input.previous, 3000) });
        log(r.cost);
        out = { email: r.email };
        break;
      }
      case '/api/pro/local-email': {
        const r = await localIntroEmail(ai, { org: str(input.org, 120), why: str(input.why, 240), wishes, profile, resume });
        log(r.cost);
        out = { email: r.email };
        break;
      }
      case '/api/pro/interview/start': {
        const r = await interviewQuestions(ai, { role: str(input.role, 300), details: str(input.details, 4000), profile, resume });
        log(r.cost);
        out = { interview: r.result };
        break;
      }
      case '/api/pro/interview/answer': {
        const r = await interviewFeedback(ai, { role: str(input.role, 300), question: str(input.question, 600), answer: str(input.answer, 4000), profile });
        log(r.cost);
        out = { feedback: r.result };
        break;
      }
      case '/api/pro/connect': {
        const r = await runConnect(ai, {
          ask: str(input.ask, 600),
          profile,
          resume,
          today: new Date(clock()).toISOString().slice(0, 10),
          fetchImpl,
          tavilyKey: env.TAVILY_API_KEY,
          oa: { key: env.OPENALEX_API_KEY || '', mailto: env.CONTACT_EMAIL || '' },
          lookup,
        });
        log(r.cost);
        out = { plan: r.plan, people: r.people, tips: r.tips };
        break;
      }
      case '/api/pro/connect-email': {
        const person = obj(input.person);
        const { email, linkedin, cost } = await writePersonEmail(ai, person, {
          purpose: PURPOSES.includes(input.purpose) ? input.purpose : 'research',
          profile,
          resume,
          note: str(input.note, 500),
          kind: input.kind === 'followup' ? 'followup' : 'first',
          previous: str(input.previous, 4000),
        });
        log(cost);
        out = { email, linkedin };
        break;
      }
      case '/api/pro/draft-coach': {
        const { reply, changes, suggestions, cost } = await editDraft(ai, edit);
        log(cost);
        out = { reply, changes, suggestions };
        break;
      }
      case '/api/pro/letter': {
        const r = await letterKit(ai, {
          recommender: str(input.recommender, 100),
          relation: str(input.relation, 200),
          knows: str(input.knows, 2000),
          target: str(input.target, 2000),
          deadline: str(input.deadline, 40),
          profile,
          resume,
        });
        log(r.cost);
        out = { letter: r.result };
        break;
      }
    }
    send(200, { ...out, remaining: quota.remaining, ...(free ? { freeLeft: free.left, freeOf: free.of } : {}) });
  } catch (e) {
    if (e?.cost) log(e.cost);
    // Nothing came back, so the student keeps their credits (or their free search).
    await free?.release(false);
    await pro.refund(who, route.action);
    if (e instanceof AiError) send(e.status, { error: e.message, code: e.code });
    else {
      console.error('Pro request failed:', e);
      send(500, { error: 'Something went wrong. Try again.' });
    }
  }
  return true;
}
