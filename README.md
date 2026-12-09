# Internium: live opportunity search

A portable, dependency-free Node.js app for **GitHub → Render**, replacing the earlier fixed-list prototype. Every submitted search invokes public-web search, then reads discovered pages. No prefilled opportunity database, hard-coded company list or app-level search-result cache is used.

## Run locally

Requires Node 22 or 24.

```sh
npm ci
cp .env.example .env
# Set TAVILY_API_KEY in .env using your editor.
npm test
npm start
```

Visit http://localhost:3000. Without a key the interface works, but live search returns a clear setup error. It never substitutes demonstration listings.

## Deploy to Render

1. Create a GitHub repository, e.g. `fieldwork`, and push this directory's contents to it. Private is suitable for initial development. Do not upload a ZIP as the repository's sole file; Render needs `package.json` at the repository root.
2. In Render, choose **New → Blueprint**, connect the repository and use the included `render.yaml`. Alternatively choose **New → Web Service** and set:
   - Runtime: Node
   - Build command: `npm ci && npm run check && npm test`
   - Start command: `npm start`
   - Health check: `/health`
   - Node version: `22.16.0`
3. Add **TAVILY_API_KEY** through Render's environment settings. Get a key from https://app.tavily.com . Keep it out of GitHub, the browser and chat.
4. Optionally set `SEARCH_ACCESS_CODE` for a small private beta. The page will request this code; the Tavily key is never exposed.
5. Deploy. Open the resulting `onrender.com` address and run a real search before inviting students. A successful health check proves the server runs; it does not prove the provider key or billing works.
6. Later add the purchased domain in Render's Custom Domains settings and configure the exact DNS records Render gives you. No domain purchase is required now.

The blueprint requests Render's free web-service plan. Confirm current availability and limits in your account. Search API usage may incur charges; set provider-side quotas/spend controls before a public launch. The application makes 2–4 search calls plus up to one extract call per request, with at most 16 pages submitted for extraction. Provider credits are not equivalent to HTTP call counts.

## Accounts (optional)

Students can browse, search the catalogs and save without an account. The free daily Local Scout search needs one. Signing in (Google, or an email link) syncs their profile, saved opportunities and applications across devices through Supabase; anything saved in that browser beforehand is moved into the account on first sign-in, and signing out removes the browser's copy.

1. Create a Supabase project and run `supabase/001_accounts.sql` in its SQL Editor. It creates the three tables, row-level security (each student can only read or change their own rows), per-student row caps and `updated_at` triggers. It is safe to re-run.
2. In Supabase → Authentication → URL Configuration, set the Site URL to the deployed address and add `https://<your-site>/**` and `http://localhost:3000/**` as redirect URLs.
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or the legacy anon key) on Render. Without them the Sign in button stays hidden and the app works locally as before.
4. **Google sign-in** (recommended; Supabase's built-in email only reaches the project's own team members): in Google Cloud Console → APIs & Services → Credentials, create an OAuth client ID (Web application) with the authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste its client ID and secret into Supabase → Authentication → Sign In / Providers → Google and enable it. The server reads `/auth/v1/settings` every 10 minutes, so the "Continue with Google" button appears on its own.

The browser talks to Supabase directly with the publishable key. The CSP's `connect-src` is widened only to the configured Supabase origin, and only when it is a valid https URL. Supabase's built-in email sender only delivers to members of the Supabase project's team (about 2 an hour); everyone else gets "Email address not authorized", which the sign-in dialog explains in plain words. Connect a custom SMTP provider (Authentication → Emails → SMTP Settings) before relying on email sign-in.

**Profile and account page** (`#profile`):
- **Top bar.** Signed out, it shows the profile button and Sign in. Signed in, only the profile button (photo or initial, plus name).
- **Signed in as.** The profile page shows which email is signed in, with Sign out.
- **Profile photo (optional).** It's cropped to a 256 × 256 JPEG in the browser (`public/js/photo.js`) and saved on the profile row as a data URL of at most 90 KB (`supabase/012_profile_photo.sql`). Until 012 is run, the rest of the profile still saves.
- **Delete account** (`POST /api/account/delete`, typed DELETE to confirm):
  1. It stops any live Stripe subscription. If Stripe can't, nothing is deleted.
  2. Then it deletes the Supabase user with `SUPABASE_SECRET_KEY`. Every table cascades from `auth.users`.
  3. Stripe keeps its invoices for tax records.

## Internium for Schools

`/schools` is the page for career centers and research offices: what students and the office get, privacy, yearly plans (Pilot: free for one semester, 100 students; Department: $2,500 a year, 100 students; Campus: $6,000 a year for up to 500 students), a **Build your own plan** calculator (100 to 50,000 students, one- or two-year agreements with 10% off for two years, AI credit bundles of 10,000 credits a month for $2,000 a year or 50,000 for $9,500, and launch support for $750), how a pilot runs, and a request form. Prices live in `public/js/school-pricing.js`; a custom plan always costs more than the fixed plan of the same size, and the tests check every size keeps at least a 40% margin even if every credit is used. Requests go to `POST /api/schools/inquiry`, which saves them to `school_inquiries` with the secret key (or prints `SCHOOL INQUIRY {...}` in the server log without it). Set `SCHOOLS_CONTACT_EMAIL` to show an email address on the page too.

### The admin page (`/admin`)

Only accounts listed in `ADMIN_EMAILS` get in (checked on the server with the secret key; everyone else sees "owner only"). Sign in to Internium with that account, then open `/admin`:

- **Requests**: every pilot or plan request from `/schools`, with a status, private notes and a reply link. Requests built with the plan calculator open as a matching draft.
- **Contracts**: draft from a request (prices come from `public/js/school-pricing.js`, or type a negotiated price), then **Send to school**. The school gets a private link (`/contract/<token>`): an order form and terms they can print or save as PDF and sign online (name, title, email, time and IP are kept). Signed on paper instead? Use **Signed on paper**. Changing a sent contract takes it back to draft.
- **Activate school** turns a signed contract into a live school with its own **access code** and first staff admin, and drafts the email to send them.
- **Schools**: students joined, AI credits used, the access code (copy or change), credit bundles (+10,000 or +50,000 a month), and edits (end date for renewals, seats, domains, more staff).

Set `CONTRACT_PROVIDER` (your legal name or company) and `CONTRACT_GOVERNING_LAW` (your state) so new contracts start with them. The contract wording is a plain-language starting point; have a lawyer review it before real schools sign.

**Access codes**: students join a school only with an email at its domain *and* its access code (`008_admin_contracts.sql`; 10 wrong tries a day, then locked until tomorrow). Faculty and staff added by email don't need it. Staff see and change the code in Campus office → Faculty and staff.

Schools can also be managed in the SQL Editor:

```sql
select public.create_school('Dartmouth College', array['dartmouth.edu'], 'pilot', 'career.office@dartmouth.edu', '2027-06-30');
-- plans: 'pilot' and 'department' (100 seats), 'campus' (pass seats as a 6th argument)
-- custom plans (007_custom_plans.sql), with seats and the monthly pool from the quote:
select public.create_custom_school('State University', array['state.edu'], 'career@state.edu', '2027-08-31', 1200, 48500);
-- a credit bundle on any plan (negative to remove it when it ends):
select public.add_school_credits('State University', 10000);
```

- **Students** who sign in with an email at that domain (or a subdomain) and enter the access code join, up to the seat count, and get Pro (`kind: 'school'` in `lib/pro.mjs`). Credits come from `consume_school_credits()`: up to 300 per student a month, inside the school's monthly pool (60 credits a seat for pilots, 80 for departments, 40 for campus plans).
- **Staff** (the email you pass, plus anyone they add) see Campus office: an anonymous outcomes dashboard (`school_dashboard()`: weekly activity, by major and class year, CSV export), the campus board, local employers, and the faculty and staff list. Groups under 5 students are folded together; employers under 3 students aren't shown.
- **Faculty** post openings on the campus board and see how many students are interested in their own posts.
- The app records steps for the dashboard with `school_track()` and `school_track_employer()` (saves, Local Scout runs, emails sent, replies, applied, interview, offer), capped per day. Only security-definer functions read these tables.

## Applying, step by step (`#applications/<id>`)

Every card on the Applications board opens a workspace with five steps: **Read the listing** (eligibility with quotes from the page, the deadline, everything they ask for, and how to apply), **Get your résumé ready** (a score and line fixes for this listing), **Write it** (drafted short answers and the application email or cover note), **Send it** (from Gmail, or the student's own email app, or a copy kit for an online form) and **Follow up** (a date a week out, then a drafted follow-up). On Pro each step is one button and uses credits (`application`, `review`, `email`). On Free the same steps are a guide the student works through by hand, with templates. Progress is kept in the browser (`fieldwork-assist` in localStorage). Search results and Local Scout cards have **Add to Applications** / **Apply with Internium**, which lead here. Lab cards keep the professor flow: learn about the lab, email the professor, follow up.

**Fill out their form for me** (Pro, 30 credits) in step 4 reads exactly what the application form asks and drafts an answer for every field plus a cover letter (downloadable as a Word file), then lists how to submit. Greenhouse links (`boards.greenhouse.io/<board>/jobs/<id>` and `job-boards.greenhouse.io/...`) use Greenhouse's public Job Board API, so the fields, required marks and dropdown options are exact. Lever, Ashby and other forms are read from the page with Tavily, or from text the student pastes when the form is behind a login. Dropdown answers must match an option exactly. Work authorization, sponsorship, identity and demographic questions, salary, signatures and consent are never answered for the student: they're marked "Only you". Code: `lib/forms.mjs`, `public/js/docx.js`.

**How to apply** in step 1 is filled in as soon as the workspace opens: `POST /api/apply-links` (free, no AI, 40 lookups a day per address) fetches the listing's HTML and reads its own links and email addresses: links to hiring systems (Greenhouse, Lever, Workday and others) or labeled Apply come first, and `mailto:` addresses and careers/jobs/internship addresses beat generic ones. It only fetches public `https` pages: it checks DNS so a name can't point at a private address, doesn't follow redirects to one, and reads at most 1.5 MB. When nothing is found it says so, and the student can paste the link or email. The Pro read uses the same lookup alongside the AI. The student's résumé PDF is kept in the browser (IndexedDB), shown in step 2 with View, Replace and Remove, and attached automatically to emails sent from Gmail.

The workspace shows one step at a time: a sticky bar of five numbered dots, each finished step folded into a one-line summary, and a **Next** button at the end of each step.

Internium never submits an employer's online form for the student: Greenhouse, Lever and Ashby all require the employer's own API key to submit, so Internium prepares the answers and opens the form. The "how to apply" email address and form link are only kept when they appear word for word on the listing page.

### Send from Gmail (optional)

With `GOOGLE_CLIENT_ID` set, every email editor gets **Connect Gmail and send**. It uses Google's token flow in the browser with the single `gmail.send` scope: Internium can send mail the student wrote and clicked Send on, but cannot read the inbox. The token lives in the tab's memory for up to an hour and never reaches the server. Each browser is capped at 25 sends a day, and the student can attach a résumé PDF.

Setup in Google Cloud (the same project as Google sign-in is fine):

1. **APIs & Services → Library**: enable the **Gmail API**.
2. **OAuth consent screen → Data access**: add the scope `https://www.googleapis.com/auth/gmail.send`.
3. **Credentials**: open the Web client (or create one) and add your site under **Authorized JavaScript origins**, e.g. `https://internium.app` (no path).
4. Put the client ID in Render as `GOOGLE_CLIENT_ID`.

With `SITE_URL` set too, the website signs people in with Google's own button, so Google's window names your address instead of the Supabase one. Use the same client ID as in Supabase → Authentication → Google.

`gmail.send` is a *sensitive* scope (not restricted), so it needs Google's app verification before the public can use it, but no paid security assessment. Until it's verified, keep the consent screen in **Testing** and add up to 100 test users' emails; everyone else still has the Open in Gmail and Outlook buttons.

## Experience roadmap (`#roadmap`)

Students pick their year, field, place and goal (research, internships or both) and get a 12-month plan in four phases (right now, winter applications, spring, summer). It's built by `public/js/roadmap-plan.js` with no AI and no cost: it follows the recruiting calendar (summer research programs mostly close in February), scales targets by year (first-years email 3 professors, juniors 6) and links each step to the tool that does it (Local Scout, a Discover search, Résumé review, Interview practice). Steps tick themselves off from a small activity log on the device (emails sent, replies, applications, offers, saved programs, Local Scout runs), counted from the start of each phase; any step can be ticked by hand. Dates export to any calendar. Roadmaps sync to the `roadmaps` table when signed in (`supabase/009_roadmaps_nudges.sql`), and school dashboards count students with a roadmap and steps finished.

## Messages to groups of students

Staff in Campus office → Messages write to a group chosen by class year, major and a condition (hasn't applied anywhere, hasn't emailed a professor, no activity in 30 days, no roadmap). The database counts the group and refuses fewer than 5 students; staff see only how many a message reached, read and opened (`school_nudge_preview`, `school_send_nudge`, `school_nudges_sent`). Students see messages on Home (`my_nudges`, `nudge_mark`). Up to 10 messages a week per school.

## Live data (no redeploys)

Three free catalogs answer searches instantly. GitHub Actions on `main` rebuild them on a schedule and publish them to the `data` branch:

| File on `data` | Built by | Refresh | Source |
|---|---|---|---|
| `internships.json` | `scripts/collect-internships.mjs` | every 4 hours | Public Greenhouse, Lever and Ashby job boards for `data/employers.json` |
| `research.json` | `scripts/collect-research.mjs` | daily | NSF Award Search API (active REU sites, research grants from the last 120 days) and NIH RePORTER (undergraduate R25 programs, new research grants) |

In production the server downloads each file from `https://raw.githubusercontent.com/ArakhshQ/fieldwork/data/` every 20 minutes (`lib/datasets.mjs`). A failed or older download never replaces the copy in memory. Set `DATA_URL` to use another https location, or to an empty string to turn remote refresh off. Locally and in tests remote refresh is off unless `DATA_URL` is set.

Searches: `GET /api/internships` and `GET /api/research` (both take `q`, `city`, `state`, `radius`, `remote`, `season`). Neither calls a paid provider. The paid web search (`POST /api/search`) runs alongside for research and on request for internships.

Note: GitHub pauses scheduled workflows in public repositories after 60 days without repository activity. If the data stops updating, re-enable the workflows from the Actions tab.

## Pro: AI Studio

Pro students get a team of AI tools (`lib/tools.mjs`, routes in `lib/pro-routes.mjs`). All of them use the student's profile and résumé, fence fetched or pasted text as data, and clamp every output.

| Tool | Route | Model |
| --- | --- | --- |
| Lab briefing + professor email | `/api/pro/briefing`, `/api/pro/email` | Claude Opus 5.5 (effort medium) |
| Résumé / essay review (score, line fixes, tailoring or a revised essay) | `/api/pro/review` | Claude Opus 5.5 |
| Résumé import (PDF read by Claude; .docx unzipped on the server, never stored) | `/api/pro/resume-import` | Claude Haiku 5.5 for PDFs |
| Application builder (eligibility, deadline, checklist, drafted answers, plan) | `/api/pro/application` | Claude Opus 5.5 |
| Interview practice (5 questions, feedback per answer) | `/api/pro/interview/start`, `/answer` | Claude Sonnet 5.5 |
| Recommendation-letter kit (request email, brag sheet, timeline) | `/api/pro/letter` | Claude Sonnet 5.5 |
| Coach chat, streamed over SSE | `/api/pro/coach` | Claude Sonnet 5.5 |
| Local Scout: open internships near a city, streamed progress | `/api/pro/scout` | Opus 5.5 + web search to find, Haiku 5.5 to check each page, Sonnet 5.5 to rank |
| Intro email to a local employer that doesn't post internships | `/api/pro/local-email` | Claude Sonnet 5.5 |

**Local Scout** (`lib/scout.mjs`): Opus searches the web (Anthropic's `web_search` tool, at most 8 searches, localized with `user_location`, LinkedIn/Indeed/Glassdoor and similar boards blocked) for postings on employers' own sites plus local organizations worth emailing. Every page is fetched with Tavily extract; Haiku reports the facts with exact quotes; code keeps only open, in-area, undergraduate-friendly postings, and keeps pay, deadline and eligibility only when the quote is on the page. Apply links must come from the page or its site. Sonnet ranks what's left with a fit score. A run costs about $0.60–1.00; empty or failed runs refund the credits.

**Scout Lite** (`/api/scout/lite`, free, `lib/scout-lite.mjs`): 4 searches a month per signed-in student; guests are asked to sign in and the search runs when they come back. Sonnet with 3 web searches, up to 8 postings, the same page checks, no profile or résumé sent, no fit ranking or contacts, closest first. About $0.10–0.20 a run. Limits are in `lib/scout-limits.mjs` and `supabase/017_scout_limits.sql` (server-only functions; in memory without them): `FREE_SCOUTS_PER_MONTH` (4) per student, `PRO_SCOUT_WEEKLY_USD` ($2 a week of real cost for each Pro or school student, shown to them only as a share used; what a search goes over comes off the next week), and `FREE_SCOUT_DAILY_USD` ($3) a day for all free searches together, where unused money carries over to busier days in the month. If you change the 4, change the text on the pricing, terms and Plans pages too. An empty or failed search is given back, up to as much again as the limit. When a search can’t run, the page shows matches from our own catalog instead of an error.

Search results carry a match grade: Platinum when every search word is in the title, Gold when every word matches somewhere, Silver for a partial match (`lib/match.mjs`).

The application builder only shows a deadline when its quote appears word for word on the page, and drops quotes it can't find. Lab emails are only shown when the address appears verbatim on an academic page. Internium never sends email; drafts open in the student's own Gmail or Outlook.

Access (`lib/pro.mjs`): Pro preview codes (`PRO_PREVIEW_CODES`) work now; once accounts are on, an active Stripe subscription unlocks Pro. Pro is **1,000 AI credits a month** (500 for preview codes). Each tool spends credits in line with what it costs (about one cent of AI per credit): Scout 90, application 25, review 20, briefing 15, email 10, interview 5, letter 5, coach message 2, import 1. So the most any Pro student can cost is about $10 of AI a month. Subscribers spend credits through `consume_ai_credits()` in the database (`supabase/004_credits.sql`); failed runs are refunded by the server with `refund_ai_credits()`. Inputs are validated before credits are spent. `AI_DAILY_BUDGET_USD` (default 25) pauses all AI calls for the rest of the UTC day once reached. Each call's cost is logged to the server log.

Free search costs nothing per student: it reads our own internship and research catalogs. The one paid thing free visitors get is Scout Lite, capped at a few dollars a day in total. The live web search (Tavily) is Pro-only unless `FREE_WEB_SEARCH=on`. Undergraduates don't see PhD, master's or MBA-only internships.

Billing (`lib/stripe.mjs`, `/pricing`, `#plans`): Stripe Checkout and the Customer Portal, with no Stripe script on our pages: the server creates the session and the browser goes to Stripe's page.

- `POST /api/billing/checkout` (`{plan: "monthly" | "season"}`) needs a signed-in student, refuses a second active Pro (409 `already_pro`), reuses their Stripe customer if it still exists (or makes one, tagged `app=fieldwork`), and puts `app`, `plan` and their user id on the subscription's metadata. In test mode only tester accounts may check out (403 `test_mode`). Return links go to `#plans/thanks` (or `#plans` if they leave).
- `POST /api/billing/portal` opens the Customer Portal (change plan, card, invoices, cancel). `GET /api/billing/me` says whether Pro is on, the plan, the period end and whether it's set to cancel.
- `POST /api/stripe/webhook` verifies `Stripe-Signature` (HMAC-SHA256 of `t.body`, 5-minute window), then re-reads the subscription from Stripe with a pinned API version (`2025-03-31.basil`, where the billing period lives on the subscription item) and upserts it into `public.subscriptions` with `SUPABASE_SECRET_KEY`. Events: `checkout.session.completed`, `customer.subscription.created/updated/deleted/paused/resumed`, `invoice.paid`, `invoice.payment_failed`.
- `/upgrade` redirects to `/pricing`.

Run `supabase/001_accounts.sql` through `012_profile_photo.sql` in order (or `fieldwork-all-in-one.sql`). `010` renames the Paddle columns to `subscription_id` and `customer_id`; `011` adds the table that keeps the webhook's signing secret.

### Stripe setup (automatic)

You don't create anything in Stripe by hand. On every start the server (`lib/stripe-setup.mjs`) makes sure the Stripe account has everything Internium needs, and creates what's missing:

- the product **Internium Pro** (found again by its metadata `fieldwork_plan=pro`)
- two prices, found by lookup key: `fieldwork_pro_month_2500` (**$25 every month**) and `fieldwork_pro_season_7900` (**$79 every 4 months**). If you change an amount in `PLANS`, a new price is made and takes over the lookup key.
- a webhook endpoint at `<SITE_URL or Render's address>/api/stripe/webhook`. Stripe shows its signing secret only once, so the server keeps it in `public.stripe_webhooks` (only the server's secret key can read it).
- Internium's own Customer Portal settings (cancel at period end, switch between the two prices, card, invoices). Portal sessions use these by id; the account's **default** portal settings are never changed.
- Stripe Tax: used at checkout if it's switched on in Stripe (Settings → Tax).

The Render log says what it found, e.g. `Stripe ready (test mode): monthly and season prices, portal bpc_…, tax off, webhook https://…/api/stripe/webhook (new)`.

**Sharing one Stripe account with another site (Readily).** Everything above is found by Internium's own metadata and lookup keys, so the two sites never touch each other's products, prices, webhook or portal. Every webhook endpoint gets every event in the account, so Internium saves only subscriptions on its own prices (or tagged `app=fieldwork`), and answers 200 to the rest. Readily does the same with Internium's. Checkout pages and receipts show the account's public business name; if you want them to say Internium, add a second account under the same login (Stripe dashboard → account menu → New account) and use its key here.

What you do:

1. In Supabase, run `supabase/011_stripe_setup.sql` (after `010_stripe.sql`).
2. In Render → Environment, add `STRIPE_SECRET_KEY` (the test key `sk_test_…` first) and check `SUPABASE_SECRET_KEY` is there. Save; Render restarts and the log shows `Stripe ready`.
3. Test mode: only accounts in `STRIPE_TEST_EMAILS` (or, if that's empty, `ADMIN_EMAILS`) can check out, so nobody gets Pro with a test card. Sign in as yourself, check out with card `4242 4242 4242 4242`, and watch Pro turn on.
4. Going live: swap `STRIPE_SECRET_KEY` for the live key (`sk_live_…`) and save. Live mode is a separate world in Stripe, so the server creates the live product, prices, webhook and portal on that start.
5. Optional: `STRIPE_SMALL_BUSINESS=on` prints the § 19 UStG small-business line on every invoice (or set your own `STRIPE_INVOICE_FOOTER`). Set `SITE_URL` once you move to your own domain; on the next start the webhook moves with it.

A restricted key (`rk_…`) works too, with write access to Products, Prices, Customers, Checkout Sessions, Customer portal and Webhook endpoints, and read access to Subscriptions and Tax settings. To manage things by hand instead, set `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_SEASON`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PORTAL_CONFIG`; values set by hand always win, and `STRIPE_AUTO_SETUP=off` turns the setup off.

## Phone app (`mobile/`)

The Android app (iPhone next) is the same Internium pages in a [Capacitor](https://capacitorjs.com) shell. App ID `com.arakhshq.internships` is neutral, so the brand name can change later; the app's display name is in `mobile/capacitor.config.json` and `android/app/src/main/res/values/strings.xml`.

- **Building.** `mobile/scripts/build-web.mjs` copies `public/` into `mobile/www` and adds three things:
  - `app-config.js`: the server address and the sign-in return address
  - `app-shell.js` and `app.css`
  - a strict CSP
- **What `app-shell.js` changes inside the app:**
  - API calls go to `FIELDWORK_SITE`.
  - The app sells nothing, as the app stores require. Checkout, prices, preview codes and the Plans page are off. Pro bought on the website works after signing in.
  - Google sign-in opens in the phone's browser (Google blocks it inside apps) and returns to `com.arakhshq.internships://auth`, where the session is set.
  - Website pages (terms, privacy) and outside links open in the browser. Policy pages opened with `?app=1` hide their links to pricing.
  - Downloads (Word, calendar, export, résumé) go to the share sheet.
  - Gmail sending is off; drafts open in the phone's mail app.
- **Server.** It allows CORS for exactly `https://localhost` (Android) and `capacitor://localhost` (iPhone) on `/api/`, and treats those calls as same-site. Sign-in is a bearer token, never a cookie.
- **Builds.** The **Android app** GitHub Action builds a debug APK on every change; download it from the run's Artifacts. Once the upload key secrets exist, it also builds a signed `.aab` for Google Play. The secrets are `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The version code is the run number.
- **Supabase.** Under Authentication → URL Configuration, add `com.arakhshq.internships://auth` to the redirect URLs, or Google sign-in in the app can't return.
- **Working on it locally** (needs Node 24, plus Android Studio for running it):
  1. `cd mobile && npm ci && npm run sync`
  2. `npx cap open android`
  3. Icons and splash come from `mobile/resources` (`npm run assets`).

## Search flow

1. Validate a short query and preferences for type, geography, remote work, funding, and optional public social discovery.
2. Generate broad opportunity, university-research and employer-internship queries as applicable, using the current year and next year unless the student specifies a year.
3. Call Tavily Search in parallel; merge canonical URLs and remove tracking parameters.
4. Request full text for up to 16 relevant results via Tavily Extract.
5. Return short source excerpts, source type, discovery time, retrieval time and cautious availability signals. Rank by provider relevance, domain hints and explicit open wording.
6. Let the student follow the source, inspect evidence or save a browser-local snapshot.

Preferences shape queries, not strict eligibility filters. The page has separate local filters for open wording and closed wording. Social posts remain leads, even when they say applications are open.

## What “live” does and does not mean

- Each submitted search contacts the provider anew. The provider uses its own search index and extraction infrastructure, whose freshness is outside this app's control.
- It cannot search every website, private group, login-only app or unindexed post. “Include public social leads” is a domain-targeted public-web query, not a native authenticated social API integration.
- “Open wording found” is **not “verified open.”** Pages may contain old cycles, multiple programs or conflicting information. The algorithm is conservative and rules-based; it does not infer personal eligibility.
- The current app does not use an LLM or automatically extract reliable structured deadlines/locations. Source excerpts are shown instead of fabricated fields. Add model-based structured extraction only with evidence validation, adversarial tests and additional provider configuration.
- Pages that cannot be read remain unverified leads. Partial query failures are disclosed. Total provider failure is an error, not stale cached results.
- Saving does not recheck a page. Saved snapshots include their original discovery time.

## Security and privacy

Server-side API key; no secret keys in frontend assets. Static files are served only from `public/`, only for an allowlist of file types, with dotfiles and path traversal rejected. Fonts and the Supabase client are self-hosted, so no third-party script or font hosts are contacted. CSP, safe URL schemes, plain-text rendering, request limits and same-origin checks are included. No arbitrary URLs are fetched by the Node server; extraction is delegated to the search provider for returned public URLs.

Searches and preferences are sent to Tavily. Do not enter sensitive personal information. This app adds no analytics and logs neither query bodies nor credentials. Hosting and provider services may retain their own logs. Saved items remain in the student's browser.

The daily, concurrency and request-rate circuit breakers are **per server instance and reset on restart**. They are not billing guarantees. Set a provider quota and use durable shared rate limiting / real authentication before an unrestricted public launch. Forwarded IP headers are intentionally ignored rather than trusting spoofable values; behind a proxy, the per-minute limit can be shared across visitors. A beta access code is not a full user-account system.

## Verification

`npm run check` checks JS syntax. `npm test` uses the built-in Node test runner with a mocked provider to test live-call orchestration, no caching, tracking-URL deduplication, source/claim distinctions, partial failures, configuration errors, safe URLs, API secrecy and request controls. These tests do **not** prove the live API integration works with your account. After adding a real key, verify biology research, software internship, geography, remote, social leads, no-result queries and provider quota failures on Render.

## Files

- `server.mjs`: Node server, routes, guards and static assets
- `lib/search.mjs`: query planning, provider adapter, deduplication, evidence analysis
- `public/index.html`, `public/style.css`: the interface
- `public/js/`: ES modules — `main` (routing), `store` (local + synced data), `discover` (sentence search and results), `cards`, `saved` (compare), `applications` (drag-and-drop board), `profile` (profile and sign-in), `ui` (helpers)
- `public/vendor/`, `public/fonts/`: self-hosted Supabase client (v2.119.0) and fonts (Cormorant Garamond, Jost; SIL Open Font License)
- `supabase/001_accounts.sql` … `006_schools.sql`: database tables, security rules and functions
- `public/schools.html`, `public/js/campus.js`: Internium for Schools page and the in-app Campus view
- `test/`: behavior and API tests
- `render.yaml`: Render deployment blueprint
- `.github/workflows/test.yml`: GitHub CI
- `PRODUCT_BRIEF.md`: updated autonomous build specification

## Primary documentation

- Tavily Search: https://docs.tavily.com/documentation/api-reference/endpoint/search
- Tavily Extract: https://docs.tavily.com/documentation/api-reference/endpoint/extract
- Render Node deployment: https://render.com/docs/deploy-node-express-app
- Render Blueprint: https://render.com/docs/blueprint-spec

## Student workspace v2

Free: expanded discovery preferences, source-evidence result filters, sorting, local profile, saved-opportunity comparison, manual application tracking, export and deletion. Workspace information stays in the browser. No authentication, billing, cloud sync or AI submissions are enabled.

Basic and Pro are explicitly planned. Pro includes a working manual preparation checklist preview, not a running agent. Before commercial launch: establish the operator identity and private contact channel; review policy pages for the actual jurisdictions and data flows; implement secure accounts, document storage, per-user entitlements, provider cost limits and durable job processing. Choose and connect an AI provider. Support application destinations individually, request missing materials, and require review of the exact application before submission. Record a real destination receipt before reporting a submission as successful. Never infer sensitive demographic answers or fabricate qualifications.
