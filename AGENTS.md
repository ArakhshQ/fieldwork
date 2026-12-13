# AGENTS.md: working on Internium

Read this before doing anything. It is the handoff from the earlier build sessions (December 2026), so a new agent (Codex, Claude Code or another) can continue without the chat history. `README.md` has setup detail; where the two disagree, this file and the code are newer. The README's "Files" and "Student workspace v2" sections are partly out of date.

## What Internium is

Internium helps students find **internships and research positions** and get applications done.
- **Live search.** Searches run on the public web when the student submits (Tavily). There's no fixed dataset, and every result shows its source evidence.
- **Applications workspace.** One step at a time, from "how to apply" to "submit and follow up". Saving an opportunity to applications starts it.
- **Pro (AI Studio).** The AI drafts the materials and reads the real application form. It fills in answers and files for the student to submit, and drafts and sends emails (Gmail on the web).
- **Local Scout.** Finds labs and employers near the student.
- **Schools.** A plan for universities: campus view, contracts and an admin page.

The product was called **Fieldwork** until 5 December 2026, when it was renamed **Internium** (domain `internium.app`, bought on Cloudflare; DNS is on Cloudflare). Hosted on Render (`fieldwork-iv9b.onrender.com`); once `SITE_URL=https://internium.app` is set, page loads on `www.` or the onrender address redirect there (`canonicalRedirect` in `server.mjs`; `/api/` and `/health` never redirect). Repo `ArakhshQ/fieldwork`.

**Internal names stay `fieldwork` on purpose:** localStorage keys, `window.FieldworkApp`, `fieldwork:*` events, the IndexedDB name, the env var `FIELDWORK_SITE`, the Stripe metadata `app=fieldwork` / `fieldwork_plan` and lookup keys `fieldwork_pro_*`, and the repo and data-branch URLs. Renaming them would log students out of saved data, or break Stripe and its separation from Readily. Only user-facing text says Internium.

## The owner and how to work with them

- **Merges.** The owner merges every pull request themselves. Work on a branch, open a PR with a clear description, and never push to `main`. When PRs depend on each other, say the merge order at the top of each one.
- **No terminal.** Don't ask the owner to run commands. If something must happen in a dashboard (Render, Supabase, Stripe, Google Play, Apple), give click-by-click steps.
- **Secrets.** Never ask the owner to paste a secret into chat: Supabase secret/service_role keys, Stripe secret keys, SMTP keys, signing keys. Secrets go only into Render → Environment or GitHub → Settings → Secrets. A publishable or anon key is fine to share.
- **Explaining.** Use plain language and be direct about trade-offs and limits. Don't claim something works until it has been tested. Say exactly what was and wasn't checked.
- **Design taste.** Classy, modern and serious: not cartoonish, not too colorful, not "all silver". The font must be very readable (Geist is used). Use motion and interactivity with purpose. Silver is reserved for meaningful things (the Pro card, earned or offer cards), not the logo. The logo is the open-door mark in `public/js/brand.js`. Input placeholders on dark hero areas are white.

## Stack and conventions

- **Server.** Node 22+ `server.mjs` (`createApp`) with plain `http`, no framework, and modules in `lib/`. Supabase handles auth (Google sign-in, and email + password with 6-digit codes for confirming and resetting), Postgres with row-level security and security-definer RPCs. AI is the Claude API; search is Tavily.
- **Front end.** Vanilla ES modules in `public/js/` (no build step, no framework), hash routing in `main.js`, state in `store.js` (local, plus Supabase sync when signed in).
- **CSP.** The CSP blocks inline `style` attributes and inline scripts. Set styles with `el.style.setProperty(...)` (CSSOM) or classes, never `style="..."`. Fonts and the Supabase client are self-hosted.
- **Tests.** `npm run check` (syntax) and `npm test` (Node's built-in runner; 183 tests after the calm voice PR). Add tests for every server route and for anything involving money, accounts or security. Mock all outside calls with an injected `fetchImpl`.
- **Database changes.** New numbered files go in `supabase/` (latest: `020_admin_dashboard.sql`). They must be safe to re-run (`if not exists`, `do $$ ... $$` guards). The owner runs them in the Supabase SQL Editor, so list them in the PR.
- **AI credits.** Cost per action is in `CREDIT_COST`: scout 90, scout_city 45 (each extra city), form 30, application 25, connect 25, review 20, briefing 15, email 10, interview 5, letter 5, speech 6 (a spoken coach reply), chat 2, import 1, voice 1. Keep `public.ai_credit_cost` (latest in 015) in step; `test/speech.test.mjs` checks the newest SQL file matches: an action missing there costs 0 and is refused. Pro gets 1,000 a month; preview codes get 500.

## Payments (Stripe)

- **Code.** `lib/stripe.mjs` (no SDK, pinned API version `2025-03-31.basil`) and `lib/stripe-setup.mjs`.
- **Plans.** Pro costs $25 a month (`fieldwork_pro_month_2500`) or $79 every 4 months (`fieldwork_pro_season_7900`). The pricing page is `/pricing`.
- **Automatic setup.** Only `STRIPE_SECRET_KEY` is needed. On every start the server finds or creates the product, prices (by lookup key), webhook and its own Customer Portal configuration. The webhook's secret is kept in `public.stripe_webhooks` (011).
- **Shared account.** The Stripe account is shared with another site of the owner's, **Readily**. So:
  - match only Internium's own metadata and lookup keys
  - never change the account's default portal configuration
  - the webhook saves only subscriptions on Internium's prices or tagged `app=fieldwork`, and answers 200 to all others
- **No refunds (owner, 10 Dec 2026).** Payments aren’t refunded; cancelling keeps Pro to the end of the paid period. Checkout has a required box (`checkoutConsent`): terms, an immediate start, no refunds, and the EU/UK 14-day withdrawal (by law they can still withdraw, and pay for the days they had). Stripe needs a Terms of service URL in Settings → Public details for the box; without it checkout opens without the box and the log says so. The policy page is `/subscriptions` ("Billing and cancelling").
- **Test mode.** Only `STRIPE_TEST_EMAILS` (or `ADMIN_EMAILS`) can check out, so a test card can't unlock real AI credits.
- **Invoices.** `STRIPE_SMALL_BUSINESS=on` adds the German § 19 UStG line (the Stripe account belongs to a German sole trader).
- **Deleting an account** (`lib/account.mjs`) stops live Stripe subscriptions first. If that fails, nothing is deleted. Then it deletes the Supabase user, and all tables cascade.

## Phone app (`mobile/`)

The phone app is a Capacitor 9 project that bundles `public/` with `mobile/shell/app-shell.js`. Android is done; iPhone is next.

- **App ID** `com.arakhshq.internships`. It's deliberately neutral and can never change once published.
- **The app sells nothing** (App Store and Google Play rules). No prices, Plans page, "See Pro" buttons or preview codes; check with `inApp()` from `public/js/platform.js`. Pro bought on the website works after signing in. Keep it that way unless the owner decides to add in-app purchase.
- **Google sign-in** opens in the phone's browser and returns to `com.arakhshq.internships://auth`. That address must be in Supabase's redirect URLs. Gmail sending is off in the app; drafts open in the mail app.
- **Server CORS** allows exactly `https://localhost` (Android) and `capacitor://localhost` (iPhone) on `/api/` only.
- **Builds.** The `.github/workflows/android.yml` action builds a debug APK on every change. It also builds a signed `.aab` once these secrets exist: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Building needs Node 24.
- **Apple's rules.**
  - Apple may require in-app purchase for Pro (guidelines 3.1.1 and 3.1.3(b)). The plan is to submit with no purchase screens and add Apple in-app purchase only if review rejects it.
  - Because the app offers Google sign-in, iPhone needs **Sign in with Apple** (guideline 4.8).
  - Both stores require **in-app account deletion**, which is done.

## Status and what's next (as of 5 December 2026)

**Done and merged:**
- the redesign
- the step-by-step applications workspace
- form reading and filling
- Gmail sending
- application links found in step 1
- the résumé PDF in step 2
- Stripe with automatic setup
- the pricing and policy pages
- one profile button in the top bar and the profile photo
- account deletion
- the Android app shell

**Merged 5 December 2026:** #24 rename to Internium, #25 support@ contact links, #26 email accounts (password sign-up, 6-digit codes, reset, goodbye email via Brevo API), #27 voice search + Pro multi-city Local Scout (+ `013`), #28 Apply with AI (one Start runs the whole application; builder from your list; Add from saved; Gmail reply checks), #29 Discover's two search modes + Opus for Pro form answers, ranking and intro emails. #25–#29 were stacked and merged into each other's branches, so #30 brought them into `main`. **Open PRs go straight against `main` from now on.**

**Natural voice (ElevenLabs, `lib/speech.mjs`, `/api/voice/speak`).** The browser still does speech-to-text; ElevenLabs speaks Internium's lines. Voice search greets the student by first name. Free: fast model (`eleven_flash_v2_5`), 6 short lines a day. Pro: `eleven_multilingual_v2`, a spoken confirmation, and **Talk with the coach** (hands-free conversation; `voice: true` makes the coach answer in short spoken sentences; `speech` credits per spoken reply, refunded if ElevenLabs fails). The voice is one relaxed, young-sounding man everywhere: "Haven Sands" (`x8xv0H8Ako6Iw3cKXLoC`, a Voice Library voice the owner picked from samples on 10 Dec 2026, after turning down Warren and Eddie; needs a **paid** ElevenLabs plan through the API), then "Eddie - Natural and Helpful" (`l7kNoIfnJKPg7779LI2t`, an Infinity voice that doesn't expire) if Haven is refused or taken down. Eric and Will are Default voices: only accounts made before March 2026 have those, and ElevenLabs retires them on 31 December 2026. If neither answers, or without `ELEVENLABS_API_KEY`, the browser's own voice speaks (`pickVoice` prefers men's voices). Render's log says which: `Voice prompt …` worked, `Voice speech failed: …` gives ElevenLabs' reason. Listening keeps the microphone open through pauses (`continuous`): a turn ends after 2.2 s of quiet, or 4.2 s when the words so far sound unfinished ("…near", "…and", "um"), or on Done talking. Delivery is "chill and a little excited" (`DELIVERY` in `lib/speech.mjs`), and spoken coach replies are told to sound like an upbeat friend. On the voice screen only the words scroll (`.voice-words`); the orb and buttons stay put, and a draft goes in `.voice-panel` beside them. Clips are cached in memory and count toward `AI_DAILY_BUDGET_USD`.

**Edit with coach (`lib/draft-coach.mjs`, `public/js/draft-coach.js`).** A pop-up with the draft beside a chat, on every email in `mailEditor` and on Connect's LinkedIn messages. `/api/pro/draft-coach` (2 credits, the `chat` price) takes the parts (`subject`, `body`, `note`, `message`) and returns `{reply, changes, suggestions}`; only changed parts come back, and the coach fills [brackets] only with facts from the student. Talk uses `openTalk` with `show()` so the draft is on screen. "Use this email" puts it back in the editor; nothing is sent from the pop-up.

**Google sign-in on the website (`public/js/google-signin.js`).** Google's own button, so Google's window names internium.app and not the Supabase address. It gives an ID token that Supabase accepts (`signInWithIdToken`), with no page change. It needs `GOOGLE_CLIENT_ID` (the same Google client as in Supabase) and `SITE_URL`, whose address must be in that client's Authorized JavaScript origins. The phone app, other addresses and browsers that block Google's script use the older `signInWithGoogle()`, so keep Supabase's callback address in the Google client.

**Google review.** `/about` is a plain page meant to be the "Application home page" in Google's OAuth settings. `test/google-review.test.mjs` guards what Google checks on `/`, `/about` and `/privacy`: the exact app name, the purpose, why Google data is asked for, and the privacy link.

**Signing out (`public/js/private-data.js`).** One list of everything personal kept in the browser. Signing out, deleting a workspace, deleting an account and a different account signing in all clear it, plus the résumé file. A new `fieldwork-…` key must go on that list (or `KEPT`); a test checks. Signing out saves everything to the account first and asks only if something couldn't be saved.

**Saved work (`public/js/cloud-save.js`, `016`).** When signed in, the résumé text and file, coach chat, application drafts, sent emails, Connect people and Local Scout results are saved to `saved_work` and `resume_files` (row-level security, deleted with the account). The tools still write to localStorage; cloud-save compares fingerprints every 5 seconds, sends what changed, and joins the two copies when another device changed the same item (the `version` column). Gmail thread IDs are stripped: what Google returns stays in the browser, as the privacy policy says. To save a new kind of work, add it to `SAVED_KINDS`, the SQL check and `PRIVATE`. Guests' work stays only in their browser, with no expiry, and moves into the account when they sign in.

**Local Scout limits (`lib/scout-limits.mjs`, `017`).** Free: 4 searches a month each, from a shared $3 a day that carries over within the month. Pro and school: a weekly budget of what the searches really cost (`PRO_SCOUT_WEEKLY_USD`, $2, from Monday UTC). A search may start while any of the week is left; what it goes over comes off the next week. Students see only the share used ("60% of this week's Local Scout used"), never dollars or tokens, and the public pages say "weekly allowance". Every Pro search is the full deep search: the owner decided against a cheaper quick search. If a free search can't run, the page shows our own catalog instead of an error (`showListed` in `studio.js`). `ai_costs` records the real cost per student and tool (`pro.record(cost, who, tool)`).

**Student pilot: closed at launch (12 Dec 2026).** The owner went straight to launch. `lib/pilot.mjs`, `public/js/pilot.js`, the /api/pilot routes, the pop-up, the Pilot card and the Student pilot tab are gone; nobody can join. Students who joined before keep their credits until their `pilot_members.ends_at` (`kind: 'pilot'` in `lib/pro.mjs`), then they are on Free. Tables 018/019 stay (history, and old feedback shows on the Feedback tab). /admin → AI costs (`GET /api/admin/costs`) shows what each tool really cost in 30 days and the students still on pilot credits.
**Owner dashboard and feedback (020, 12 Dec 2026).** `/admin` opens on Students: every account with a summary (joined, last seen, days they opened Internium, saved, tracked, AI uses by tool, plan, Stripe checkouts), charts of new accounts and active students per day, and a per-student timeline (`admin_people`, `admin_activity`). Activity lists what students did in the last 30 days; Subscriptions lists Stripe Checkout sessions tagged `metadata.app = fieldwork` (paid, left, still open) read live from Stripe, plus subscriptions; Feedback shows the "Send feedback" form (`POST /api/feedback`, signed in or not, 8 an hour per sender, `site_feedback`) and pilot answers. "Opened Internium" is one row a day per signed-in student (`active_days`), noted from `/api/pro/status` at most every 30 minutes; searches and pages viewed are not recorded. The privacy page says what the team can see. Sign-in codes: Supabase's email code length is a project setting (6 to 10 digits); screens say "a code", the box takes 6 to 10 digits with or without spaces, and only the digits are sent.
**Voice-first Local Scout on Home (12 Dec 2026).** Home has no typed Local Scout form: one big microphone (`.scout-mic`) with a sound wave each side and rotating examples (`buildHomeScout` in `public/js/home.js`). Signed out → sign-in; free voice try used, or no speech recognition (Firefox, the Android app) → the button opens the typed Local Scout on Discover (`openScoutFor`), and "Prefer to type?" does the same. The listening view has a matching `.voice-wave` that moves while the student talks.

**Look: deep silver, gold for Pro (13 Dec 2026, owner choice from five directions).** Graphite ground, silver type and hairlines with a slow moving light (`--sheen-silver`, `edge-light`), gold only for Pro (`--gold-plate`, `--sheen-gold`, `plate-glow`). The palette is the `:root` block of `public/style.css`; the layer at the end of that file holds what a palette cannot: silver plates, gold plates for anything with a `.pro-badge` plus Connect and the Pro plan, and the home hero (headline and one sound wave on the left; the map as a round gold plate on the right with the silver microphone in its middle; on phones the plate comes first and must stay visible because the microphone lives on it). Filled controls use `background: var(--accent)` with `--on-accent` for their type; dark panels set `--on-accent` light. The mark (`public/js/brand.js`, `favicon.svg`) is a silver tile with gold light through the doorway. The home h1 text stays "Internium: find internships and research near you" (Google verification). Keep it quiet: no new accent colours, no blue. **Glass (same day, later):** panels are see-through glass (`--glass-silver` for free things, `--glass-gold` for Pro, `backdrop-filter`), with a highlight that slides as the page scrolls (`public/js/glass.js` sets `--gx`/`--gy`). The home hero is now one centred column like the owner chose: the heading keeps "Internium: " as a small line above "say what you’re looking for." (Google needs the name in the h1), then the gold glass map with the silver microphone, the voice hint, and a slow strip of open internships from `/api/internships` (`paintOpenStrip` in `public/js/home.js`). The tabs sit on the right of the top bar. **Local Scout price:** 36 credits (was 90), each extra city 18 (was 45), in `lib/pro.mjs`, the credit calculator, the subscription terms and `supabase/021_scout_price.sql`. Until 021 is run in Supabase the database still charges 90.

**Internship catalog size (13 Dec 2026).** `data/employers.json` grew from 104 to about 1,800 employers (Greenhouse, Lever, Ashby). The slugs came from public internship lists on GitHub (SimplifyJobs and vanshb03 listings files); each board was checked to answer and have open jobs before it was added. A local collector run gave 2,796 US internships (was 417) in about 33 seconds. To grow it again: gather {name, ats, token}, verify each feed answers, append. Not yet supported and the biggest gap: Workday (most hospitals, universities and large employers), SmartRecruiters, iCIMS and Oracle. The catalog search shows only the strongest match tier when one exists, so a precise match can hide looser ones.

**Workday in the catalog (13 Dec 2026).** The collector reads Workday career sites too (`collectWorkday` in `scripts/collect-internships.mjs`; employers.json entries `{ats: "workday", token: "tenant.wd5/SiteName"}`). Workday has no all-jobs feed and refuses Node fetch (HTTP 429) but answers curl, so those calls shell out to curl. It first applies the employer own job-type filter when one says intern or co-op (exact, whatever the title says), then word searches for "intern" and "co-op" keeping only titles that say so. Places come in many formats (`workdayPlace`); "30+ days ago" gets no date, never a made-up one. From GitHub servers Workday refused after about 190 sites in one burst (HTTP 429), so each run reads a rotating slice of 300 sites with 3 slow workers and stops for the run after 6 refusals in a row; every site is read about once a day. Postings carry `checkedAt` and stay up to 3 days without being re-read. The 60% safety check counts only the open feeds. A local run over 1,659 sites took 11 minutes and gave 5,942 US internships (8,738 with the feeds). Catalog search now adds related roles after the exact ones when fewer than 10 are exact (`FEW` in `lib/internships.mjs`). Still thin: psychology, social work and similar, because hospitals, universities and nonprofits are missing from employers.json, not because of the reader.

**Local Scout search cost (13 Dec 2026).** Measured in the Render log: the Pro search cost $1.44 on average (6 runs, $0.83–1.98) while the free lite search cost about $0.07, because one long Opus search re-reads every earlier result after each of its 8 web searches. The default is now the split search (`discoverSplit`, `LENSES` in `lib/scout.mjs`): four Sonnet searchers side by side, each covering one kind of employer with 2 web searches (3 with several cities), merged in turn. Page checks (Haiku) and the fit ranking (Opus) are unchanged. `SCOUT_SEARCH=classic` in Render brings the old search back. /admin → AI costs has "Local Scout: old search against new" (`POST /api/admin/scout-compare`, owner only, 20 a day, about $2 each): it runs one request both ways and shows cost, open postings and the links. The credit price stays 90 until about 10 comparisons show the new search is as good; the plan is then 40 credits.

**People: photo, email, LinkedIn (`lib/people.mjs`, `lib/contacts.mjs`, `lib/photos.mjs`, `public/js/person-photo.js`, 12 Dec 2026).** Research cards (labs and programs) show the professor or program director with their photo right in the result list (looked up when the card scrolls into view); "More info" adds their email, LinkedIn and own page. Connect cards show the same. Internship cards are unchanged (employers, not people). Each item is shown only when found; never write "not sure", "no public email" or a "Find on LinkedIn" fallback. `GET /api/person?name=&org=&page=&orcid=&deep=1` returns `{ page, photo, email, linkedin }`.
- Photo: only from the person's own page on an official site (.edu/.org/.gov/.ac.xx), and only an image that page labels with their name. Doubtful cases (several possible files, group or long caption, logo/placeholder, under 120 px, banner-shaped) show no photo. The bigger of the page's copy and the full-size original (Drupal/WordPress) is used, up to 5 MB. Images go through `/api/photo/image`, signed, never stored. `PHOTO_OPT_OUT` (comma-separated names) removes someone's photo.
- Email, first certain answer wins: their own page (plain, mailto, "[at]/[dot]", Cloudflare-protected), their NSF grant record (`piEmail`, same name and institution; lab and program cards from NSF already carry it as `email` in research.json), their public ORCID email, then (deep only) a Tavily directory search at their institution. The address must be name-shaped, or sit next to their name on a page about them. Role addresses (chair, office, admin…) and personal mail services never count. Never guess or build an address.
- LinkedIn: a link on their own page or ORCID, else (deep only) the strict Tavily search in `lib/profiles.mjs` (same name and institution, exactly one match).
- Cost: the list's page search is one Tavily search per new professor (`PEOPLE_SEARCHES_PER_DAY`, default 100, about $24 a month at most); "More info" can add two (`PEOPLE_DEEP_PER_DAY`, default 40, about $19 a month at most). Answers are remembered for 30 days in memory (a deploy clears them). Connect runs the full email search on the server when the first pass finds none.
- Never add face recognition, Google image search, or fetching LinkedIn pages.

**Connect profiles (`lib/profiles.mjs`).** Each person gets LinkedIn and other work profiles, in order of certainty: links on their own ORCID record, links on their own page whose handle carries their last name, then a Tavily search of linkedin.com. A searched profile needs the same first and last name AND the institution, and exactly one match; otherwise the card links to LinkedIn’s people search. Never add personal networks (Facebook, Instagram), guess a profile, or automate anything on LinkedIn (its rules forbid it): the student copies the note and sends it. `/api/pro/connect-email` returns an email and a LinkedIn note (200 characters at most, the free-account limit) plus a message for after they accept, for one 10-credit use. Connect has its own tab (`data-view="connect"`, still the `#ai/connect` page) and a box on Home (`openConnectFor`).

**Connect (`lib/connect.mjs`, `public/js/connect.js`, AI Studio → Connect, Pro).** The student says who they want to meet; Sonnet turns it into a topic + schools; OpenAlex gives people who recently led papers on it there (last/corresponding authors); Opus ranks up to 6 and explains the fit; Tavily finds each person's own page, and only emails printed on their .edu/.org/.gov page are shown (`findEmails`). Drafts via `/api/pro/connect-email` (purpose-specific ask), sent through the mail editor (Gmail when connected). The tracker (saved → emailed → follow up after 10 days → replied) is `fieldwork-connections` (saved to the account). `OPENALEX_API_KEY` (free) gives it its own daily OpenAlex allowance. inkr.pro (the competitor) is student-side only: NIH lab search + paid email lookup, no professor or college side. Phase 2 idea, not built: an opt-in "open to students" network of professors, grad students and staff, offered free to colleges.

**Search pages (`lib/seo.mjs`, `lib/seo-guides.mjs`, `data/programs.json`).** About 30 public pages rendered on the server for people arriving from Google: `/summer-internships`, `/internships/<field>`, `/internships/remote`, `/internships/spring`, `/internships-near-me`, `/reu-programs` and `/reu-programs/<field>`, `/summer-research-programs/pre-med`, `/internships-for-high-school-students`, `/ai-internship-finder`, `/internship-application-tracker`, `/guides` and three guides.
- **Phrases.** Google picks which page answers a search and never tells us the words, so a page can't put the visitor's exact phrase in its title. Each list page is named after a phrase people type, shows its openings straight away, and has a search box filled with that phrase. The box opens `/?q=<phrase>&type=internship#discover`, which fills in Discover and runs the search (`searchFromAddress`).
- `lib/phrase.mjs` reads a typed phrase into topic, level, season, place and remote for `/api/internships` and `/api/research`; `lib/fields.mjs` says which titles belong to a field, for both the search and the pages. Change a field there, not in two places.
- Add a page only for a phrase people really type (check Google's autocomplete) that has enough openings and its own advice (`SPECIALTIES` in `lib/seo.mjs`). Never make a page for every search typed: Google treats those as spam.
- Lists come from the live catalogs, and the year in titles moves to the next summer each September. Entries with grad-only or legal titles, posts over a year old and non-US places are left out.
- `data/programs.json` is checked by hand: REU deadlines and high school programs, each opened on its official page. Rows disappear after their deadline. **Redo it every November or December**, and change `checked` only after re-opening every page.
- A list with fewer than 8 entries is `noindex` and leaves the sitemap by itself.
- Don't add: city or state pages that only swap a name (Google's doorway policy), `JobPosting` data on list pages (only allowed on a page about one job), FAQ markup (Google retired it in May 2026) or a keywords meta tag (Google ignores it).
- Google needs a PNG or ICO icon, not SVG: `favicon.ico`, `icon-192.png`, `icon-512.png`. Keep those addresses stable.
- The home page's `<title>` in `index.html` is the one search engines use; `main.js` reads it from there. The app build strips the search-engine data block because it names the price.

**Owner's to-do, in dashboards:**
- Run the SQL files up to 018.
- Add a free `OPENALEX_API_KEY` in Render (openalex.org/settings/api).
- Add `ELEVENLABS_API_KEY` (and optionally `ELEVENLABS_VOICE_ID`) in Render.
- Add the app redirect URL in Supabase.
- Check Render for `Stripe ready (test mode)`.
- Test checkout with card 4242.
- Install the debug APK.

**Next, roughly in order:**
1. **Domain and email (in progress).** Internium / `internium.app` is bought. The owner is following a step-by-step guide: Render custom domain, `SITE_URL`, Cloudflare Email Routing for `info@`, and SMTP for Supabase (Cloudflare Email Sending needs Workers Paid; Brevo is the free alternative). After that:
   - email accounts are built (#26): Supabase templates must contain `{{ .Token }}`; Brevo SMTP for Supabase and `BREVO_API_KEY` in Render
   - the Google Play listing
   - marketing
2. **Pilot tools.** Built (`018`).
3. **Student pilot.** About 30 students: half of Pro free, the other half for feedback. Android pilot students double as the 12 testers × 14 days Google Play requires of new personal accounts.
4. **Google Play.** A $25 account, then generate the upload key (deliver it so the owner pastes it into GitHub secrets, never into chat), closed test, then production.
5. **iPhone.** Apple Developer ($99/yr), an iOS build on GitHub's macOS runners with an App Store Connect API key, Sign in with Apple, TestFlight.
6. **Later.** Deadline reminder notifications (Firebase / APNs) and sharing a job post into Internium from other apps.

## Ground rules from the product brief

See `PRODUCT_BRIEF.md`.
- **Accuracy.** Never claim to find every opportunity. Never invent openings, dates, pay, match scores, partnerships or testimonials.
- **Show the evidence.** Show where results come from and which details are unknown.
- **The student stays in control.** Nothing is submitted for them without their action.
- **Retrieved web content is untrusted.**
