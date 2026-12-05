import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ENV = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_PUBLISHABLE_KEY: 'pub',
  SUPABASE_SECRET_KEY: 'secret',
  ADMIN_EMAILS: 'Owner@Internium.app',
  CONTRACT_GOVERNING_LAW: 'New Hampshire',
};

// A small stand-in for Supabase: users, requests, contracts and the admin functions.
function fakeDb() {
  const inquiries = [{ id: 1, name: 'Ann Lee', email: 'ann@state.edu', school: 'State University', status: 'new', created_at: '2026-11-28T10:00:00Z' }];
  const contracts = [];
  const schools = [];
  const calls = [];
  const eq = (u, key) => decodeURIComponent((u.searchParams.get(key) || '').replace(/^eq\./, ''));
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push([init.method || 'GET', u.pathname + u.search, init.headers]);
    if (u.pathname === '/auth/v1/user') {
      const t = init.headers.Authorization.slice(7);
      return t === 'owner' ? json({ id: 'u-owner', email: 'owner@internium.app' }) : t === 'student' ? json({ id: 'u-1', email: 'sam@state.edu' }) : json({}, 401);
    }
    assert.equal(init.headers.Authorization, 'Bearer secret', 'admin changes always use the server key');
    if (u.pathname === '/rest/v1/school_inquiries') {
      if ((init.method || 'GET') === 'GET') return json(inquiries);
      const row = inquiries.find((i) => i.id === Number(eq(u, 'id')));
      Object.assign(row, body);
      return json([row]);
    }
    if (u.pathname === '/rest/v1/school_contracts') {
      const m = init.method || 'GET';
      if (m === 'GET') return json(contracts.filter((c) => (!u.searchParams.has('id') || c.id === eq(u, 'id')) && (!u.searchParams.has('token') || c.token === eq(u, 'token'))));
      if (m === 'POST') {
        const row = { id: `00000000-0000-0000-0000-00000000000${contracts.length + 1}`, token: 'a'.repeat(63) + (contracts.length + 1), status: 'draft', created_at: new Date().toISOString(), ...body };
        contracts.push(row);
        return json([row], 201);
      }
      const hits = contracts.filter((c) => (!u.searchParams.has('id') || c.id === eq(u, 'id')) && (!u.searchParams.has('token') || c.token === eq(u, 'token')) && (!u.searchParams.has('status') || c.status === eq(u, 'status')));
      hits.forEach((c) => Object.assign(c, body));
      return json(hits);
    }
    if (u.pathname === '/rest/v1/rpc/admin_schools') return json(schools);
    if (u.pathname === '/rest/v1/rpc/admin_activate_contract') {
      const c = contracts.find((x) => x.id === body.p_contract);
      if (c.status !== 'signed') return json({ message: `Only a signed contract can be activated (this one is ${c.status}).` }, 400);
      const school = { id: '11111111-1111-1111-1111-111111111111', name: c.school_name, code: '7F3A-90C2', seats: c.seats, pool: c.pool_credits, extra: c.extra_credits };
      schools.push(school);
      c.status = 'active';
      return json({ schoolId: school.id, code: school.code });
    }
    if (u.pathname === '/rest/v1/rpc/admin_update_school') {
      const s = schools.find((x) => x.id === body.p_school);
      if (body.p_patch.addCredits) s.extra += body.p_patch.addCredits;
      if (body.p_patch.rotateCode) s.code = 'NEW0-CODE';
      return json(s);
    }
    throw new Error('unexpected ' + u.pathname);
  };
  return { fetchImpl, inquiries, contracts, schools, calls };
}

async function start(t, env = ENV) {
  const world = fakeDb();
  const app = createApp({ env, fetchImpl: world.fetchImpl });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => app.close(r)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = (path, { method = 'GET', body, token = 'owner' } = {}) =>
    fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { base, call, ...world };
}

test('only the owner’s account gets into the admin API', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('/api/admin/overview', { token: '' })).status, 403);
  assert.equal((await call('/api/admin/overview', { token: 'student' })).status, 403, 'a signed-in student is turned away');
  assert.equal((await call('/api/admin/overview', { token: 'bad' })).status, 403);
  const ok = await call('/api/admin/overview');
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.inquiries[0].school, 'State University');
});

test('without ADMIN_EMAILS the admin page stays shut', async (t) => {
  const { call } = await start(t, { ...ENV, ADMIN_EMAILS: '' });
  const res = await call('/api/admin/me');
  assert.equal(res.status, 503);
});

test('request → contract → sent → accepted online → active school with its code', async (t) => {
  const { call, inquiries, contracts, schools } = await start(t);
  // Draft from the request: a custom plan, priced by the same rules as the public page.
  const res = await call('/api/admin/contracts', {
    method: 'POST',
    body: { inquiryId: 1, schoolName: 'State University', contactName: 'Ann Lee', contactEmail: 'ann@state.edu', plan: 'custom', students: 1200, small: 1, years: 2, startsOn: '2027-01-15' },
  });
  assert.equal(res.status, 201);
  const draft = await res.json();
  assert.equal(draft.plan, 'custom');
  assert.equal(draft.seats, 1200);
  assert.equal(draft.price_per_year, Math.round((2000 + 10000 + 200 * 7 + 2000) * 0.9));
  assert.equal(draft.extra_credits, 10000);
  assert.equal(draft.ends_on, '2029-01-15', 'two years from the start');
  assert.equal(draft.governing_law, '', 'filled in before sending');
  assert.equal(inquiries[0].status, 'contract');

  // Can't send until the essentials are there.
  let r = await call(`/api/admin/contracts/${draft.id}/send`, { method: 'POST', body: {} });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /governing law/);
  r = await call(`/api/admin/contracts/${draft.id}`, { method: 'PATCH', body: { governingLaw: 'New Hampshire', domains: 'state.edu, @cs.state.edu', staffEmail: 'Career@State.edu', priceOverride: 15000 } });
  const edited = await r.json();
  assert.deepEqual(edited.domains, ['state.edu', 'cs.state.edu']);
  assert.equal(edited.staff_email, 'career@state.edu');
  assert.equal(edited.price_per_year, 15000, 'the owner can set a negotiated price');
  r = await call(`/api/admin/contracts/${draft.id}/send`, { method: 'POST', body: {} });
  assert.equal((await r.json()).status, 'sent');

  // The school opens its link: no internal notes, and it can accept once.
  const link = `/api/contract/${draft.token}`;
  const view = await call(link, { token: '' }).then((x) => x.json());
  assert.equal(view.schoolName, 'State University');
  assert.equal(view.pricePerYear, 15000);
  assert.equal(view.notes, undefined);
  assert.equal(view.token, undefined);
  assert.equal((await call(link + '/accept', { method: 'POST', token: '', body: { name: 'Ann Lee', title: 'Director', email: 'ann@state.edu' } })).status, 400, 'must tick the box');
  const signed = await call(link + '/accept', { method: 'POST', token: '', body: { name: 'Ann Lee', title: 'Director, Career Center', email: 'ann@state.edu', agree: true } });
  assert.equal(signed.status, 200);
  assert.equal((await signed.json()).accepted.name, 'Ann Lee');
  assert.equal(contracts[0].status, 'signed');
  assert.ok(contracts[0].accepted_ip);
  assert.equal((await call(link + '/accept', { method: 'POST', token: '', body: { name: 'X Y', title: 'Dean', email: 'x@state.edu', agree: true } })).status, 409, 'only once');
  assert.equal((await call(`/api/admin/contracts/${draft.id}`, { method: 'PATCH', body: { seats: 5 } })).status, 409, 'signed terms can’t change');

  // One click makes the school, with its access code.
  const act = await call(`/api/admin/contracts/${draft.id}/activate`, { method: 'POST', body: {} }).then((x) => x.json());
  assert.deepEqual(act, { schoolId: schools[0].id, code: '7F3A-90C2' });

  // Later: sell a bundle and change the code.
  const s = await call(`/api/admin/schools/${act.schoolId}`, { method: 'PATCH', body: { addCredits: 10000, rotateCode: true } }).then((x) => x.json());
  assert.equal(s.extra, 20000);
  assert.equal(s.code, 'NEW0-CODE');
});

test('contract links that don’t exist or are still drafts show nothing', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('/api/contract/not-a-token', { token: '' })).status, 404);
  const draft = await call('/api/admin/contracts', { method: 'POST', body: { schoolName: 'Pilot College', plan: 'pilot' } }).then((x) => x.json());
  assert.equal(draft.price_per_year, 0);
  assert.equal(draft.seats, 100);
  assert.equal((await call(`/api/contract/${draft.token}`, { token: '' })).status, 404, 'a draft isn’t visible to the school');
});

test('the admin and contract pages are served and not indexed', async (t) => {
  const { base } = await start(t);
  const admin = await fetch(base + '/admin').then((r) => r.text());
  assert.match(admin, /noindex/);
  const contract = await fetch(base + '/contract/' + 'b'.repeat(64)).then((r) => r.text());
  assert.match(contract, /noindex/);
  assert.equal((await fetch(base + '/contract/../server.mjs')).status, 404);
});
