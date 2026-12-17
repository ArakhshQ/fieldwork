// A private count of visits to the website (supabase/023_site_visits.sql, /admin → Visitors).
//
// Each page reports itself once when it opens (public/js/visit.js), so crawlers that don't run
// scripts never count. Nothing identifying is kept: no cookie, no IP address, no account. The
// "visitor" is a one-way code made from the day, the IP address and the browser's name with a
// server secret, so it changes every day and can't be turned back into an address.
import { createHmac } from 'node:crypto';

const BOT = /bot|crawl|spider|slurp|monitor|sitewatch|headless|lighthouse|pagespeed|pingdom|uptime|externalhit|preview|scan|curl|wget|python|go-http|okhttp|axios|node-fetch|undici|java\/|libwww|phantom|puppeteer|playwright|selenium|gptbot|chatgpt-user|claudebot|perplexity|bytespider|ahrefs|semrush|dataprovider|censys|zgrab|masscan|nmap/i;
const PATH = /^\/[A-Za-z0-9/_.-]{0,119}$/;
const HOST = /^[a-z0-9.-]{1,60}$/;
const UTM = /^[a-z0-9_.-]{1,40}$/;

// The sites people come from, by a name the owner recognises.
const NAMED = [
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'Facebook'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)(reddit\.com|redd\.it)$/, 'Reddit'],
  [/(^|\.)snapchat\.com$/, 'Snapchat'],
  [/(^|\.)google\.[a-z.]{2,6}$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)yahoo\.[a-z.]{2,6}$/, 'Yahoo'],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)claude\.ai$/, 'Claude'],
];
// Apps that open links in their own browser and often hide where the link was.
const IN_APP = [
  [/Instagram/, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/musical_ly|TikTok|BytedanceWebview/i, 'TikTok'],
  [/Snapchat/, 'Snapchat'],
  [/LinkedInApp/, 'LinkedIn'],
];

/** Where a visit came from: a ?utm_source= tag, else the linking site, else the app it opened in. */
export function visitSource({ utm = '', ref = '', ua = '', host = '' } = {}) {
  const tag = String(utm).trim().toLowerCase();
  const from = String(ref).trim().toLowerCase().replace(/^www\./, '');
  const named = (h) => NAMED.find(([re]) => re.test(h))?.[1];
  if (UTM.test(tag)) return named(`${tag}.com`) || tag;
  if (HOST.test(from) && from.includes('.') && from !== String(host).toLowerCase().replace(/^www\./, '')) return named(from) || from;
  return IN_APP.find(([re]) => re.test(ua))?.[1] || 'Direct';
}

export const visitDevice = (ua = '') => (/iPad|Tablet|Android(?!.*Mobile)/.test(ua) ? 'tablet' : /Mobi|iPhone|Android/.test(ua) ? 'phone' : 'computer');

export function createVisits({ env = {}, fetchImpl = fetch, clock = Date.now } = {}) {
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') : '';
  const secret = env.SUPABASE_SECRET_KEY || '';
  const perMinute = new Map();

  /** POST /api/visit: { path, ref?, utm? }. Always answers 204; a visit that can't be saved is dropped. */
  async function handle(req, res, { headers = {}, readBody }) {
    const done = () => {
      res.writeHead(204, { ...headers, 'Cache-Control': 'no-store' });
      res.end();
    };
    try {
      if (!url || !secret) return done();
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return done();
      const ua = String(req.headers['user-agent'] || '').slice(0, 400);
      if (!ua || BOT.test(ua)) return done();
      const ip = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 80);
      const minute = Math.floor(clock() / 60000);
      const key = `${ip}:${minute}`;
      const n = (perMinute.get(key) || 0) + 1;
      if (perMinute.size > 5000) perMinute.clear();
      perMinute.set(key, n);
      if (n > 20) return done();
      const body = JSON.parse((await readBody(req, 2000)) || '{}');
      const path = String(body.path || '');
      if (!PATH.test(path) || /^\/(api|admin|contract)(\/|$)/.test(path)) return done();
      const day = new Date(clock()).toISOString().slice(0, 10);
      const visitor = createHmac('sha256', secret).update(`${day}|${ip}|${ua}`).digest('hex').slice(0, 24);
      const country = /^[A-Z]{2}$/.test(String(req.headers['cf-ipcountry'] || '')) && req.headers['cf-ipcountry'] !== 'XX' ? req.headers['cf-ipcountry'] : '';
      fetchImpl(`${url}/rest/v1/rpc/record_visit`, {
        method: 'POST',
        headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_visitor: visitor,
          p_path: path,
          p_source: visitSource({ utm: body.utm, ref: body.ref, ua, host: req.headers.host }),
          p_device: visitDevice(ua),
          p_country: country,
        }),
        signal: AbortSignal.timeout(10000),
      }).catch(() => {}); // before 023 is run, or Supabase is away: the visit just isn't counted
    } catch {
      /* a malformed report is dropped */
    }
    return done();
  }

  return { handle };
}
