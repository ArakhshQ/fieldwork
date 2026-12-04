// Deleting an account: stop any Stripe subscription first, so nobody is charged for an account
// that's gone, then delete the Supabase user. Every table that holds a student's data references
// auth.users with "on delete cascade", so their profile, saved items, applications, roadmap,
// credits and school memberships go with it. Stripe keeps its own invoices (needed for tax records).
import { stripeApi, subscriptionsFor, serviceDb } from './stripe.mjs';

const LIVE = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused']);

export async function deleteAccount({ user, env, stripe, fetchImpl = fetch }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY)
    throw Object.assign(new Error('Account deletion isn’t set up on this server yet.'), { status: 503 });
  const rows = await subscriptionsFor(user.id, env, fetchImpl);
  const open = rows.filter((r) => LIVE.has(r.status) && r.subscription_id);
  if (open.length && !stripe)
    throw Object.assign(new Error('Your Pro plan couldn’t be stopped right now, so nothing was deleted. Try again later.'), { status: 503 });
  for (const r of open) {
    try {
      await stripeApi(stripe, `/subscriptions/${encodeURIComponent(r.subscription_id)}`, { method: 'DELETE' }, fetchImpl);
    } catch (e) {
      if (e.status !== 404) throw Object.assign(new Error('Your Pro plan couldn’t be stopped, so nothing was deleted. Try again in a minute.'), { status: 502 });
    }
  }
  const res = await serviceDb(env, fetchImpl)(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw Object.assign(new Error('Your account couldn’t be deleted. Try again in a minute.'), { status: 502 });
  return { deleted: true, cancelled: open.length };
}
