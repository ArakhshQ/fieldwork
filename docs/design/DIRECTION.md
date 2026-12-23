# Internium v2: Night Atlas

*Every light is a real opening.*

This is the final direction for the v2 rebuild. It is the contract for seven builders working in parallel. If this file and your instinct disagree, this file wins. If this file and the code disagree on an id, the code wins and you tell the integrator. If something is missing, choose what keeps the product coherent with section 2 and write the decision in your notes.

`public/ds.css` implements sections 3 and 4. Read it next to this file. It already restyles the shared classes (`.button`, `.chip`, `.card`, inputs, dialogs, toasts and so on), so most of the app turns Night the moment it loads.

---

## 0. The idea in one paragraph

You open Internium and see the United States at night. Every light is a real internship or a paid summer research program that is open, each linked to its source. Tap "Biology" and the country dims, then re-lights with biology openings only, while a counter rolls to the exact number and a board of real postings flips into place underneath, each row carrying its receipt ("Listed on Stripe’s job board · checked Dec 22"). No account and no typing. The rest of the product lives on the same night desk. What the student writes, and what Internium writes for them (résumé lines, emails, application answers), sits on warm sheets of **paper** under a lamp. **Pro** is a brushed-gold seal. The **week pass** is a paper ticket. One metaphor, held everywhere: *in the dark you can’t see what’s out there; Internium turns the lights on.*

## 1. The verdict: what we took from each concept

I judged the three concepts against the goal (20 paying customers in 7 days, no ads, iPhones inside Instagram, Google visitors landing on program pages), against the owner's ask (shock, signature, expert, expensive) and against what vanilla JS and CSS can really ship this week.

**Spine: Night Atlas.** It is the only concept with a moment nobody else can have: a hero drawn from our live catalog that changes every day. It is cinematic, tied to the subject, interactive, and made to be filmed for @internium_ reels. Our weakness (no testimonials, no user counts) becomes the signature: the proof is the catalog itself, visible and checkable. The metaphor also gives every other screen its material: night, light, lamp, paper, seal, ticket.

**Grafted from Open Now (the Live Board):**
- The **board**: real rows that flip into place, with fixed heights, relative times in tabular figures and amber deadlines. It sits directly under the search and is the atlas's "peek". The freshest rows are **rendered by the server into the HTML**, so the proof exists before any JS runs.
- **Receipts as the brand voice.** Every listing, deadline and score carries a small line saying where it came from, or "Example".
- The **offer sheet**: one honest two-option sheet. "7 days of Pro, $6.99 once. About $1 a day, then it just ends." against "3 days free, then $19.99 a month" with a Today / Day 3 / Anytime timeline. The week pass is preselected for one listing or one résumé; the trial for tools.
- The **listing sheet** with "Want help with this one?": help is offered at peak desire, on that listing.
- The **Apply Run**: a scripted Pro demo on an example listing that stops at a gold checkpoint, "Your turn: review and send."
- **No offer at first paint.** The offer bar and the trial card appear only after a meaningful action.
- The **shortlist pill** after the first save.

**Grafted from SIGNAL:**
- **Type-ahead**: the home search answers while you type (from 3 characters, 220 ms debounce, aborted when stale, cached). The board fills with real rows and the atlas lights the matching cities.
- The **dated receipt** next to every trial button, computed on the device: "Today, Dec 22: $0.00 … Dec 25: $19.99". Showing the exact charge date is the most reassuring thing a subscription page can do.
- The **reading room** on the résumé check: a scan line passes over the student's own words while the real request runs.
- The **source trail** in the listing sheet and the desktop **inspector** pane.
- The **deadline-triggered week pass**: "Your MindCORE deadline is in 19 days. One week of Pro: $6.99."
- A **dot-matrix US** as the map texture under the lights, and as a 1 KB inline pin on program pages.

**Cut, and why:**
- **Serif accents.** The owner rejected serif headings for a tech product. Geist only; the signature comes from thin numerals beside bold words.
- **A Daylight theme.** It doubles every builder's work. The tokens are built so it can come later as `[data-theme="day"]`. Not now.
- **The hex map** (Open Now) and the canvas pulse map (SIGNAL): the atlas does their job better.
- **Labs as lights by default.** A newly funded lab is not an opening, so the headline would not be true. Labs are a toggle ("New labs · no posting, you write to them"), drawn in a different colour and size.
- **Split-flap clatter.** Rows flip once, quietly. This is not a gimmick board.
- **A "Tonight" atlas strip** for returning students: later. Returning students get their panels under the hero (section 8.1).

## 2. Principles

1. **The data is the hero.** Every visual on the first screen is drawn from real, live catalog data. No stock imagery, no illustrations of people, no fake screenshots. Product moments are real UI with labelled example data.
2. **Light means something.** Brightness is reserved for data and for the one thing to press. Chrome is quiet: matte night surfaces, hairlines, no glow on panels.
3. **One thing to press.** Each screen has one ivory primary button. Everything else is secondary (hairline) or quiet (text).
4. **Gold is Pro, only.** The brushed-gold seal, gold edges, the gold credits gauge and the Pro badge. Nothing free is ever gold.
5. **Paper is for words.** Anything the student writes, or Internium writes for them, appears on paper: documents, drafts, legal text, the program dossier. Lists and controls stay on night.
6. **Every claim has a receipt.** Sources, dates checked, "from the program’s own page", "Example". Unknowns are said plainly in a quieter colour ("Housing: not stated").
7. **Proof before ask.** No price before the visitor has touched something real. Money moments arrive at moments of value (a listing they want, their résumé result, a Pro tool they pressed), never as a wall and never cold.
8. **Light, not movement.** Things brighten, dim and reveal; they rarely fly. One easing family. Only press-release and save bounce. Nothing loops except the atlas drift and live dots, and both stop when not visible.
9. **Fast inside Instagram.** The h1 is the LCP element and paints with no JS. Heavy visuals load after first paint and degrade: WebGL, then canvas, then a CSS glow. Every state still works with no canvas at all.
10. **True, plain, short.** Second person. Live numbers rounded down. No hype words. No "AI-generated" labels.

---

## 3. Tokens

All tokens are CSS custom properties defined in `public/ds.css`. Use the token, never the hex. Legacy tokens (`--ink`, `--bg`, `--surface`, `--line`, `--accent`, `--on-accent`, `--muted`…) are re-pointed at the new values in `ds.css`, so the old CSS in `style.css` turns Night too. Use the new names in new code.

### 3.1 Colour: raw palette

| Token | Hex | Use |
|---|---|---|
| `--night-0` | `#060709` | sky behind the atlas, deepest wells |
| `--night-1` | `#0A0B0E` | page ground |
| `--night-2` | `#111318` | cards, inputs, panels, the board |
| `--night-3` | `#181B21` | raised: hover, menus, toasts |
| `--night-4` | `#20242B` | pressed, selected fill, track of gauges |
| `--ivory` | `#F3EFE7` | primary text on night (17.2:1 on night-1); primary button fill |
| `--ivory-2` | `#B6B0A5` | secondary text (9.1:1 on night-1) |
| `--ivory-3` | `#8F8A81` | meta text: sources, dates, captions (5.7:1 on night-1, 4.5:1 on night-4) |
| `--paper` | `#FBF8F2` | paper sheets |
| `--paper-2` | `#F3EEE4` | inset groups on paper |
| `--paper-3` | `#E9E3D7` | pressed/selected on paper |
| `--pen` | `#15161A` | text on paper (17.1:1) |
| `--pen-2` | `#4B4740` | secondary text on paper (8.7:1) |
| `--pen-3` | `#6B665D` | meta text on paper (5.4:1) |
| `--gold-1` | `#F3DDA8` | gold highlight (sheen) |
| `--gold` | `#E8C27A` | gold face, gold text on night (11.7:1) |
| `--gold-2` | `#C9A15A` | gold mid |
| `--gold-3` | `#9C7A3C` | gold deep, gold hairlines |
| `--on-gold` | `#1A1206` | text on gold (11:1 on `--gold`) |
| `--gold-pen` | `#7A5912` | gold text on paper (6.1:1) |
| `--live` | `#8FE3B9` | open / checked within 24 h; Free badge text (13:1) |
| `--live-pen` | `#0B7A52` | the same on paper (5.1:1) |
| `--soon` | `#FF9466` | deadline 14 days away or less (9.1:1) |
| `--soon-pen` | `#B4461C` | the same on paper (5.2:1) |
| `--danger` | `#FF7A6B` | errors, destructive (7.7:1) |
| `--danger-pen` | `#B42318` | the same on paper (6.2:1) |
| `--light-intern` | `#FFF1DC` | atlas: internship light (warm white) |
| `--light-program` | `#FFB45C` | atlas: summer program light (sodium amber) |
| `--light-lab` | `#8FB3E0` | atlas: new lab light (cool silver-blue) |

Rules:
- No blue anywhere except `--light-lab` inside the atlas and its legend. No text gradients. No colour on chrome.
- `--live`, `--soon` and `--danger` are status colours: always with a word or icon, never colour alone.
- Atlas kind colours pass colour-blind separation (worst adjacent ΔE 16.4 deutan, 17.4 normal; checked with the dataviz validator). They are emissive, so they are light by design; they are also encoded by **size** (program 1.4×, internship 1.0×, lab 0.6×) and named in the legend.

### 3.2 Colour: semantic tokens (what components use)

| Token | Night (default, `:root`, `.ds-night`) | Paper (`.ds-paper`) |
|---|---|---|
| `--sf-0` | night-0 | paper-2 |
| `--sf-1` (page) | night-1 | paper |
| `--sf-2` (card, input) | night-2 | `#FFFFFF` |
| `--sf-3` (raised, hover) | night-3 | paper-2 |
| `--sf-4` (pressed, selected) | night-4 | paper-3 |
| `--fg-1` | ivory | pen |
| `--fg-2` | ivory-2 | pen-2 |
| `--fg-3` | ivory-3 | pen-3 |
| `--ln-1` (hairline) | `rgba(243,239,231,.08)` | `rgba(21,22,26,.10)` |
| `--ln-2` (strong hairline) | `rgba(243,239,231,.14)` | `rgba(21,22,26,.16)` |
| `--ln-3` (control border) | `rgba(243,239,231,.22)` | `rgba(21,22,26,.26)` |
| `--act` (primary fill) | ivory | pen |
| `--on-act` | night-1 | paper |
| `--st-live` / `--st-soon` / `--st-danger` / `--st-gold` | live / soon / danger / gold | live-pen / soon-pen / danger-pen / gold-pen |
| `--focus` | ivory | pen |

Wrap any element in `.ds-paper` and everything inside (including the old components) renders in paper colours. Admin and contract pages are paper by default.

### 3.3 Type

One family: **Geist** (variable, `public/fonts/geist-latin-variable.woff2`), with the system sans as fallback. All numbers that change or line up use tabular figures (`.ds-num`). The signature move: **thin numerals beside bold words**: "2,562" at weight 220 beside "internships" at 560 reads like a watch dial.

| Role | Class | Phone → desktop (fluid, 390 → 1440) | Weight | Tracking | Line height |
|---|---|---|---|---|---|
| Display XL (Home h1 line) | `.ds-display-xl` | 44 → 104 px | 580 | −0.045em | 0.96 |
| Display (section titles) | `.ds-display` | 34 → 64 px | 580 | −0.035em | 1.0 |
| Counter / price | `.ds-counter` | 56 → 120 px | 220, tabular | −0.04em | 1.0 |
| H1 (view titles) | `.ds-h1`, `.page-head h1` | 30 → 44 px | 580 | −0.03em | 1.08 |
| H2 | `.ds-h2` | 22 → 28 px | 560 | −0.02em | 1.15 |
| H3 / card title | `.ds-h3` | 17 → 18 px | 560 | −0.01em | 1.3 |
| Lead | `.ds-lead` | 18 → 21 px | 400 | −0.01em | 1.45 |
| Body large (reading, paper) | `.ds-body-l` | 17 px | 400 | 0 | 1.6 |
| Body | default | 16 px | 400 | 0 | 1.55 |
| Small | `.ds-small` | 14 px | 450 | 0 | 1.45 |
| Caption / meta (receipts) | `.ds-meta` | 13 px | 450 | 0.005em | 1.4 |
| Eyebrow / micro (labels, kbd) | `.ds-eyebrow` | 12 px caps | 560 | 0.14em | 1.2 |

- Headings use `text-wrap: balance`; paragraphs `text-wrap: pretty`.
- Inputs are 16 px minimum (iOS zooms below that).
- Measure: 62ch for body copy, 72ch on paper documents.
- Never set body copy below 14 px, and never use weight 220 below 40 px.

### 3.4 Grid, breakpoints and layout

| | Phone (≤ 640) | Tablet (641–1024) | Desktop (≥ 1025) | Wide (≥ 1440) |
|---|---|---|---|---|
| Columns | 4 | 8 | 12 | 12 |
| Margin | 20 px | 32 px | `clamp(24px, 5vw, 96px)` | 96 px |
| Gutter | 12 px | 16 px | 24 px | 24 px |
| Shell | top bar + dock | top bar + dock | 76 px rail | 76 px rail |

Tokens: `--page-max: 1280px`, `--read-max: 72ch`, `--topbar-h: 56px`, `--rail-w: 76px`, `--dock-h: 64px`, `--safe-b: env(safe-area-inset-bottom)`. The atlas and night bands run full-bleed. Use `100svh` with a `100vh` fallback for full-screen heroes (Instagram's browser).

### 3.5 Spacing

4-based: `--s-1` 4 · `--s-2` 8 · `--s-3` 12 · `--s-4` 16 · `--s-5` 24 · `--s-6` 32 · `--s-7` 48 · `--s-8` 64 · `--s-9` 96 · `--s-10` 128 · `--s-11` 192.
Section spacing on Home `--section: clamp(96px, 12vw, 192px)`. Inside cards 20 px (phone) / 24 px (desktop). Between a heading and its lead 16 px; between lead and controls 32 px.

### 3.6 Radii and borders

`--r-xs` 6 (badges, kbd) · `--r-sm` 8 (small controls) · `--r-md` 12 (inputs, toasts) · `--r-lg` 20 (cards, board) · `--r-xl` 28 (sheets, dialogs, dock, big panels) · `--r-pill` 999 (buttons, chips, search) · `--r-paper` 4 (paper has crisp corners).
Borders are 1 px hairlines (`--ln-1` for separation, `--ln-2` for card edges, `--ln-3` for controls). Focus is a 2 px `--focus` ring with a 2 px offset. Board rows are square inside their rounded container.

### 3.7 Elevation (light, not shadow)

| Token | Value | Use |
|---|---|---|
| `--e-1` | `inset 0 1px 0 rgba(243,239,231,.05), 0 0 0 1px var(--ln-1)` | raised (cards, board) |
| `--e-2` | `inset 0 1px 0 rgba(243,239,231,.06), 0 0 0 1px var(--ln-2), 0 24px 64px -12px rgba(0,0,0,.6)` | floating (menus, peeks, toasts, dock) |
| `--e-3` | `0 0 0 1px var(--ln-2), 0 40px 120px -20px rgba(0,0,0,.75)` | sheets, dialogs |
| `--e-paper` | `0 1px 0 rgba(255,255,255,.7) inset, 0 2px 4px rgba(0,0,0,.25), 0 40px 80px -24px rgba(0,0,0,.7)` | paper on night |
| `--lamp` | `radial-gradient(60% 50% at 50% 0%, rgba(255,214,150,.10), transparent 70%)` | the warm glow above paper (`.ds-lamp`) |

Raised means a lighter fill plus a hairline plus a 1 px top highlight. Only floating layers cast shadows.

### 3.8 Z-index layers

`--z-base` 0 · `--z-raised` 1 · `--z-hero-content` 2 (above the atlas canvas) · `--z-sticky` 20 (sticky bars inside a view) · `--z-nav` 40 (top bar, rail, dock) · `--z-float` 45 (offer bar, shortlist pill) · `--z-peek` 50 · `--z-sheet` 70 (non-modal sheets, picker) · `--z-dialog` 80 · `--z-toast` 90 · `--z-skip` 100. Native `<dialog>` uses the top layer anyway; keep the number for fallbacks.

### 3.9 Motion

| Token | Duration | Use |
|---|---|---|
| `--d-1` | 120 ms | press (scale .98) |
| `--d-2` | 200 ms | hover, chip select, toggles |
| `--d-3` | 320 ms | panels, view change (fade + 8 px rise) |
| `--d-4` | 420 ms | sheets, board-row flip (45 ms stagger) |
| `--d-5` | 650 ms | atlas re-light |
| `--d-6` | 900 ms | counter roll, dial fill |
| `--d-7` | 1400 ms | atlas camera flight; reveal of a section is 720 ms |

Easings: `--ease-out: cubic-bezier(.16,1,.3,1)` (default, every arrival) · `--ease-io: cubic-bezier(.65,0,.35,1)` (camera, scrubbed sequences) · `--ease-in: cubic-bezier(.4,0,1,1)` (exits) · `--ease-sheet: cubic-bezier(.32,.72,0,1)` (sheets) · `--ease-spring: cubic-bezier(.34,1.56,.64,1)` (press-release and save only).

Choreography rules:
1. One thing leads. In any transition, one element moves; the rest fade.
2. Arrivals rise 8–16 px and fade in; exits only fade, in two-thirds of the arrival time.
3. Stagger 40 ms (rows 45 ms), at most 8 items; the rest arrive together.
4. Numbers roll; they never jump. Rolls take 900 ms and end on the exact value.
5. Loops: only the atlas drift (40 s, 30 fps cap), live dots (2.4 s opacity pulse) and program breathing (6 s). All stop off-screen (IntersectionObserver) and when the tab is hidden.
6. **Reduced motion** (`prefers-reduced-motion: reduce`): durations become 0, no transforms, the atlas shows one still frame, numbers show their final value, reveals are instant. `ds.css` enforces this globally; JS must also check `matchMedia` before starting loops.
7. No information lives only in motion.

### 3.10 Materials (all CSS, SVG or canvas; no image files)

1. **Grain**: 3–4% noise from an inline SVG `feTurbulence` data URI (`--grain`), on the page ground and on paper. CSP allows `img-src data:`.
2. **Night glass**: only for things floating over the atlas and for the desktop rail and top bar. Desktop: `blur(20px) saturate(140%)` over `rgba(10,11,14,.72)` (`.ds-glass`). Phones get no blur at all (`style.css` forbids backdrop filters on phones because of a WebKit bug); `.ds-glass` falls back to `rgba(10,11,14,.92)`.
3. **Paper** (`.ds-paper`): warm sheet, 4 px corners, grain, a top highlight, `--e-paper` shadow, optionally under `.ds-lamp`.
4. **The brushed-gold seal** (`.ds-seal`): conic-gradient sheen repeated four times, 1 px repeating-radial rings for the brushed lines, an inner bevel. Sizes 24 / 40 / 72 / 112 px. Its sheen angle may follow the pointer on desktop (`--seal-angle`, set from JS).
5. **The ticket** (`.ds-ticket`): a paper ticket with a perforated stub (CSS mask notches plus a dashed line). It is the week pass, and nothing else.
6. **The receipt** (`.ds-receipt`): dated lines with dotted leaders and tabular amounts.

---

## 4. Components (implemented in `public/ds.css`)

Use these classes. Extend in your own CSS file; do not fork them. Sizes are phone/desktop where they differ.

### 4.1 Buttons
- **Primary** `.button`: ivory fill, night text, pill, 48 px tall, 0 22 px padding, 15/16 px weight 560. Hover: fill `#FFFFFF`. Press: scale .98 for 120 ms, spring back. One per screen.
- **Secondary** `.button.ghost` (also `.light`, `.secondary`): transparent, 1 px `--ln-3` border, ivory text. Hover: `--sf-3` fill.
- **Quiet** `.button.quiet`: no border, `--fg-2`, hover `--sf-3`. For "Not now", "Cancel".
- **Pro** `.button.pro`: gold face, `--on-gold` text. Only for Pro-only actions inside gold contexts (rare). The trial CTA is a **primary** button.
- **Pro action** `.button.pro-action`: secondary with a gold hairline, gold text and a small seal dot. For "Write to this professor", "Draft a follow-up".
- **Danger** `.button.danger`: secondary with danger text and border.
- Legacy `.button.gold` and `.button.foil` render as primary (they were used for ordinary main actions).
- Sizes: `.small` 36 px (its hit area still reaches 44 px), default 48, `.large`/`.big` 56. `.button.block` fills the width.
- Icon button `.icon-button`: 44 × 44 round, quiet by default.
- Loading: `aria-busy="true"` shows a 14 px spinner in place of the icon and keeps the width. Disabled: 40% opacity, no hover.
- Link `.link-button`: ivory text with a `--ln-3` underline 4 px below; underline turns ivory on hover.

### 4.2 Inputs
- Text, email, number, select, textarea: `--sf-2` fill, 1 px `--ln-3` border, `--r-md`, 48 px tall (textarea min 96), 16 px text, 14 px padding. Placeholder `--fg-3`. Focus: border `--fg-1` plus a 4 px `rgba(243,239,231,.08)` halo. Error: `aria-invalid="true"` turns the border `--st-danger` and shows `.ds-help.error` under it.
- Labels sit above at 13 px weight 560 `--fg-2`, 8 px gap. Help text `.ds-help` 13 px `--fg-3`.
- Checkbox and radio: native, `accent-color: var(--fg-1)`, 20 px, with a 44 px tall label row.
- Range: 4 px track `--night-4`, ivory thumb 20 px (gold track fill only inside Pro calculators).

### 4.3 Search (`.ds-search`)
A pill: 56 px (phone) / 64 px (desktop), `--sf-2`, 1 px `--ln-2`, `--e-2` when over the atlas. Inside, left to right: search icon (20 px, `--fg-3`), the input (17 px, transparent, no border), an optional mic `.icon-button`, and the submit: a 44 px ivory circle with the arrow icon. Focus-within: border `--fg-1`, lamp glow behind. On desktop a `.ds-kbd` hint "/" sits before the submit and disappears on focus. The rotating placeholder changes every 3.2 s with a 200 ms cross-fade and stops while focused or with reduced motion.

### 4.4 Chips (`.chip`)
Pill, 36 px desktop / 44 px on touch (`pointer: coarse`), 0 16 px, 14 px weight 500, `--sf-2` with 1 px `--ln-2`, `--fg-2` text. Hover `--sf-3`. Pressed (`aria-pressed="true"`): ivory fill, night text, weight 560. An optional count inside (`.chip-count`) in tabular figures. Chip rails scroll horizontally with a 24 px fade at the edges (`.ds-rail`), no visible scrollbar, scroll-snap.

### 4.5 Cards (`.card`) and rows
- **Result card**: `--sf-2`, `--r-lg`, `--e-1`, 20/24 px padding. Head: a 40 px monogram squircle (`.ds-mono`: two letters of the employer or host, `--sf-4`, 13 px weight 600 `--fg-2`; never a fetched logo), title (H3), "Company · City, ST" (`--fg-2`, 14 px). Then a chip row of facts (kind, paid, remote, deadline), the receipt line, and the footer: primary "View and apply" (filled) and the save bookmark (`.icon-button`, fills ivory when saved). Hover: `--sf-3`, `--ln-2`.
- **Board** (`.ds-board` with `.ds-row`): one `--sf-2` container with `--r-lg` and `--e-1`; rows are square, 64 px (phone) / 56 px (desktop), separated by `--ln-1`. A row: live dot (8 px), title (one line, ellipsis, 15 px weight 560), meta (`Company · City, ST`, 13 px `--fg-3`), and at the right the time ("2 h") in tabular figures or a deadline badge. The whole row is one link with a 44 px minimum target.
- **Tile** (`.ds-tile`): for tool and navigation tiles. `--sf-2`, `--r-lg`, 24 px padding, a 44 px glyph well at the top-left.

### 4.6 Badges and receipts
- `.pro-badge`: gold face, `--on-gold`, 11 px weight 650 caps, 0.06em, 20 px tall pill. Inside the rail it becomes a 6 px gold dot with the word kept for screen readers.
- `.free-badge`: `rgba(143,227,185,.10)` fill, `--st-live` text.
- `.ds-badge` (neutral, hairline), `.ds-badge.live` (dot + "Open" / "New"), `.ds-badge.soon` (ember, "Apply by Jan 10 · 19 days"), `.ds-badge.gold` (Pro).
- `.ds-live`: the 8 px live dot with a soft halo and a 2.4 s opacity pulse.
- `.ds-receipt-line` (and the legacy `.evidence`): 13 px `--fg-3`, a 6 px source dot before it. Format: "Listed on Stripe’s job board · checked Dec 22".

### 4.7 Tabs, segmented control
- `.ds-tabs` > `button[aria-selected]` or `a[aria-current]`: 44 px items, `--fg-3`; selected `--fg-1` with a 2 px ivory bar under it. Arrow keys move between tabs (the owner of the view wires it).
- `.ds-seg` (and the legacy `.cycle-toggle`, `.show-tabs`): a pill container `--sf-2` with 4 px padding; items are pills; the selected item (`aria-pressed="true"` or `aria-selected="true"`) is `--sf-4` with a top highlight and `--fg-1`.

### 4.8 Navigation
- **Desktop rail** (`.sidebar`): 76 px wide, full height, `.ds-glass` on Home over the atlas and `--night-1` elsewhere, a hairline on the right. Items are 64 px tall: a 22 px icon over an 11 px label, centred. Current item: icon and label `--fg-1`, a 36 × 32 px `--sf-3` pill behind the icon, and a 4 px light dot under the label (the atlas light reused as the selection mark). Saved shows its count as a small ivory badge on the icon. The mark sits at the top; the avatar and the credits gauge at the foot.
- **Phone top bar** (`.topbar`): 56 px, the mark plus "Internium" left; "Sign in" or the avatar right. Transparent over the hero on Home (`html.hero-in-view`), `--night-1` with a hairline elsewhere.
- **Phone dock** (`.tabbar`): floating, 12 px from the sides and from the bottom safe area, 64 px tall, `--r-xl`, `rgba(17,19,24,.94)`, `--e-2`. Five items: Home, Discover, Connect, Apps, Studio. Current: icon `--fg-1` with the 4 px light dot under it; others `--fg-3`. Hidden on Home while the hero is in view.

### 4.9 Dialogs and sheets
- **Dialog** (`dialog`, `.dialog`): `--sf-2`, `--r-xl`, `--e-3`, 28 px padding, max 560 px wide. Backdrop `rgba(3,4,6,.72)`. Close is a 44 px `.icon-button` at the top right. Enter: fade plus scale .98 → 1 in 320 ms. On phones (≤ 640) the shared dialog becomes a bottom sheet.
- **Sheet** (`dialog.ds-sheet`): phone: a bottom sheet with a 36 × 4 px grabber, top corners `--r-xl`, max 92 dvh, slides up in 420 ms `--ease-sheet`, drags down to close. Desktop: a 480 px right panel, full height, slides in 24 px and fades. Used for the listing sheet, the offer sheet, the city sheet and the dark-area sheet.
- **Toast** (`.toast`): bottom centre, above the dock on phones, `--sf-3`, `--r-md`, `--e-2`, 14 px, max 420 px; action link in ivory underline. Rises 8 px in 200 ms; leaves by fading.

### 4.10 Loading, empty and error
- **Skeleton** (`.ds-skel`): `--sf-2` bars with a slow warm highlight passing every 1.4 s ("lights warming up"); static with reduced motion. Skeletons keep the exact size of the content they stand for (no layout shift).
- **Empty** (`.empty`, `.ds-empty`): centred; a small glyph of a few dim dots with one lit; an H3, one line of `--fg-2`, one button. Copy says what to do next, never "No data".
- **Error**: the same layout with plain words: what happened, what still works, one retry button. Keep whatever data is already on screen.

### 4.11 Tables, accordions, price cards, gauges, dials
- **Table** (`.ds-table`, and plain `table` inside pages): no vertical lines; `--ln-1` row rules; header 12 px caps `--fg-3`; numbers tabular and right-aligned; row hover `--sf-3`. Compare tables (Saved) sit on paper.
- **Accordion** (`details` in `.faq-list`, `.faq`, `.ds-accordion`): rows separated by hairlines (not boxes), summary 56 px minimum, 16/17 px weight 560, a plus that turns into × in 200 ms; answer `--fg-2`, 62ch.
- **Price card** (`.plan`, `.ds-price`): Free is a quiet hairline card. **Pro is the hero object**: `--sf-2` with a 1 px brushed-gold edge (`.ds-gold-edge`), the seal, the price in thin numerals (`.ds-counter` scaled to 56–72 px) with "$24.99" struck in `--fg-3`, the dated receipt beside the trial button. Diamond has a faceted cool hairline edge. The week pass is a ticket.
- **Gauge** (`.ds-gauge`): a 4 px track `--night-4`, fill ivory (or gold for Pro credits), label in tabular figures: "640 of 1,000 credits left this month".
- **Dial** (`.ds-dial`, and the legacy `.score-ring`): a thin ring (3 px) filled in ivory to `--p` percent, the number in thin numerals at the centre, the label in eyebrow style under it. Fills in 900 ms.

### 4.12 Data visualisation style
Thin marks (2 px lines, bars with 4 px rounded data ends anchored to the baseline), recessive axes (a single `--ln-1` baseline, no grid unless needed), labels in text tokens (never in the series colour), tabular numerals, direct labels on at most four points, a legend when there are two or more series, a hover tooltip (`--sf-3`, `--e-2`) on every interactive chart. Ivory is the primary series; gold only for Pro-related series; status colours only for status. Every chart has a text equivalent (a table or a sentence).

### 4.13 Icons
One family in `public/js/icons.js`: 24 px grid, 1.5 px stroke, round caps and joins, `currentColor`, no fills except the saved bookmark and "lit" states. Sizes 16 / 20 / 24. A current nav item adds the 4 px light dot under its icon (CSS, not part of the icon). Names already used must keep working. New names (craft adds them): `search`, `chevron`, `external`, `filter`, `receipt`, `seal`, `ticket`, `radar`, `pulse`, `command`, `source`, `atlas`, `lamp`, `clock`, `star`, `pin`, `sliders`, `info`, `undo`, `globe`.

---

## 5. Voice and copy

**Plain, confident, short, specific. Second person. Every claim true.**

- Lead with the fact, then the proof. "Listed on Stripe’s job board · checked Dec 22."
- Live numbers, rounded down, with "+": "2,500+ internships". Read them from `/api/config` or `/api/atlas`. Never hard-code a big number. If the catalog is older than 36 hours, say the date ("checked Dec 20"), not "today".
- Name what we don't know: "Housing: not stated", "No deadline on its page yet."
- Examples are labelled **Example**. Unknown numbers in examples go in [brackets].
- Prices always with their terms beside them: "$0 today. Card needed. 150 AI credits. Then $19.99 a month unless you cancel."
- Never: testimonials, user counts, ratings, press or partner logos, "every", "all", "guaranteed", "revolutionary", "supercharge", "unlock your potential", "AI-generated", "seamless", exclamation marks, emoji, internal names (fieldwork, catalog, endpoint, credits ledger).
- Buttons are verbs that say what happens: "Check my résumé free", "Start 3-day free trial", "Get one week", "Scout my city", "Find people", "View and apply", "See all 312".
- Employer names from the real catalog (Yale University, NVIDIA, Mass General Brigham, NASA JPL, Pfizer, Stripe) may be named as **sources** ("read from their own job boards"), never as partners.

### 5.1 The true copy (use these strings)

| Place | Copy |
|---|---|
| Home h1 | `Internium:` (small line) `Every light is a real opening.` (display line) |
| Home lead | Internships and paid summer research across the US. Each one links to where you apply. |
| Live line | ● {n}+ internships · {m}+ summer programs · checked today |
| Under the search | Free. No account needed. |
| Search placeholders | biology research in Boston · paid software internship in Austin · pre-med summer program · marketing internship, remote |
| Chips | Software · Data & AI · Engineering · Biology · Pre-med · Business · Marketing · Remote |
| Board head | Open now · {count} in {topic} · See all |
| Board caption | Every row links to the employer’s own posting. |
| Receipts | Listed on {Company}’s job board · checked {Mon D} · Deadline read from the program’s own page · New {NSF/NIH} grant, {Mon YYYY} |
| Closing soon | eyebrow "Paid summer research" · h2 "Closing soon." · foot "Deadlines read from each program’s own page. Confirm there before you plan." · link "See all REU programs" |
| Résumé | eyebrow "Free résumé check" · h2 "How good is your résumé, really?" · sub "A score and your first fixes in about 30 seconds. Free, no account." · button "Check my résumé free" |
| Pro | eyebrow "Internium Pro" · h2 "Pro does the applying with you." · sub "It reads each listing, fills out the form, tailors your résumé and writes your emails. You check everything before it’s sent." |
| Apply Run steps | Read the listing · Checked you qualify · Filled the form · Tailored 3 résumé lines · Drafted the email · checkpoint "Your turn: review and send." |
| Trial button + terms | "Start 3-day free trial" · "$0 today. Card needed. 150 AI credits. Then $19.99 a month unless you cancel." |
| Dated receipt | "Today, {Mon D}" $0.00 "150 AI credits" · "{Mon D+3}" $19.99 "then monthly, until you cancel" · "Cancel anytime from your Billing page. Payments aren’t refunded." |
| Week ticket | "One deadline? 7 days of Pro for $6.99." · "300 AI credits, 3 Local Scout searches. One payment, no renewal." · button "Get one week" |
| Offer sheet | title "Get help applying." · option A "7 days of Pro: $6.99, once" "About $1 a day. Every Pro tool, 300 credits, 3 Local Scout searches. It ends by itself; there’s nothing to cancel." · option B "3 days free, then $19.99 a month" + the dated receipt · button "Continue to secure checkout" · fine "Secure checkout by Stripe. Payments aren’t refunded. Terms" · "Not now" |
| Listing sheet Pro block | "Want help with this one?" · "Pro reads it and checks you qualify, fills out the form, tailors your résumé to it and drafts the email. You check everything before it’s sent." · "Get 7 days: $6.99" · "Try Pro free for 3 days" |
| Local Scout | eyebrow "Local Scout" · h2 "Dark where you live?" · sub "Job boards miss local places. Local Scout reads the websites of hospitals, labs, local companies, nonprofits and city offices near you, and keeps only the postings that are still open." · button "Scout my city" · fine "4 free searches a month with a free account." |
| Dark-area sheet | "Nothing lit near here yet." · the Local Scout sub · "Scout this area" |
| Connect | eyebrow "Connect" · h2 "Meet the people doing the work." · sub "Find professors and researchers working on what you care about, and write to them well." · placeholder "a marine biologist in Boston" · button "Find people" · fine "2 free searches a month with a free account." |
| Save toast | "Saved to your shortlist." (action "See it") · second save, guest: "Keep your list on every device. Free account." |
| Deadline nudge | "Your {Program} deadline is in {n} days. One week of Pro: $6.99." |
| 404 | "This light went out." · "Back to what’s open" |
| Pricing h1 | Search free. Go Pro when you’re applying. |

---

## 6. Shared contracts

These are the seams between builders. The stub files named here already exist in the commit you start from, with the exact exports. Replace the inside; keep the exports and signatures. If you need to change a contract, keep the old signature working and tell the integrator.

### 6.1 Stylesheets and load order

| Page | Order after `/style.css` |
|---|---|
| `index.html` | `/ds.css` → `/app.css` (app-core) → `/studio.css` (app-studio) → `/landing.css` (landing) → `/atlas.css` (atlas) → `/craft.css` (craft) |
| standalone `public/*.html` | `/ds.css` → `/pages.css` (pages) → `/craft.css` |
| pages from `lib/seo.mjs` | `/ds.css` → `/seo.css` (seo) → `/craft.css` |

Write only in your own file. Scope your selectors to your area (`#view-home`, `#view-discover`, `.check`, `.seo-page`…) so files can't fight. To change `ds.css`, write the request in your notes; the integrator applies it.

**About `style.css`:** the rejected white "Studio" layers were removed from its end; the older layers remain and are mostly driven by the legacy tokens, which `ds.css` re-points at Night. `ds.css` also empties the old sheen keyframes, turns off backdrop blur outside `.ds-glass`, and switches off the old decorative `::before`/`::after` on legacy tiles with `:root body :is(...)` (specificity 0,2,2). To draw your own pseudo-element on one of those legacy classes, match or beat that specificity, or use a new class. Some old rules are very specific; override them inside your scope, and delete an old rule from `style.css` only when it is in your own area and no test reads it.

**Old Pro surfaces.** The old look painted Pro tiles, `.home-connect`, `.lite-upsell` and the Pro, Gold and Diamond plan cards as gold plates with `!important`. `ds.css` turns them into night panels with a gold hairline using `:root body :is(...)` with `!important` on the surface lines (background, border, shadow, colour). To restyle one of them, start your selector with `:root body` and use `!important` on those same lines, or give the element a new class. Old gold slabs that still carry dark type (`.connect-hero`, `.seo-gold`, `.seo-try`, the trial card) keep a solid gold face for now (`--gold-plate`, `--gold-face`, `--glass-gold` resolve to `--gold-sheen`) until their owner restyles them.

**Phone app build.** `mobile/scripts/build-web.mjs` copies `ds.css` and the index view files into the app and ships the phone shell's own rules as `/app-shell.css` (linked after `/craft.css`), so `public/app.css` is free for app-core. `npm run check` also checks `public/js/*/*.js` (for example `public/js/landing/`).

### 6.2 Page-state classes

- `html.hero-in-view`: set by **landing** while at least 20% of `#home-hero` is visible (IntersectionObserver), removed otherwise and when leaving Home. **app-core** uses it to make the top bar transparent and slide the phone dock away.
- `body[data-view="…"]`: set by **app-core** in `main.js` `show()` to the current view (`home`, `discover`, …).
- `body[data-tier]` already exists (`pro.js`). The phone app has `body.in-app`/`inApp()`.

### 6.3 Events

- `fieldwork:moment` on `window`, detail `{ kind, from }`, where kind is one of `search` (a search returned results), `peek` (a chip or type-ahead showed rows), `listing` (a listing sheet opened), `save`, `result` (a résumé result shown), `tool` (a Pro tool pressed), `deadline` (a saved deadline ≤ 14 days). Fire it with `moment(kind, { from })` from `public/js/moments.js` (craft owns it; it works today). Craft decides from these when the offer bar and the trial card may appear.
- Existing: `fieldwork:plan`, `fieldwork:account`, `fieldwork:config`, `fieldwork:synced`.

### 6.4 `GET /api/atlas` (atlas builder; server)

`lib/atlas.mjs` builds it from the in-memory catalogs; `server.mjs` serves it. Rebuilt when either catalog's `generatedAt` changes, cached in memory, `Cache-Control: public, max-age=600`, an `ETag` (304 when matching). Target ≤ 25 KB gzipped.

```js
{
  v: 1,
  generatedAt: "2026-12-22T19:29:37Z",          // the newer of the two catalogs
  checked: { internships: ISO, research: ISO },
  totals: { internships: 2562, programs: 960, labs: 3464, remote: 214,
            placed: { internships: 2210, programs: 941, labs: 3301 } },  // how many got a place
  topics: ["software","data","engineering","biology","premed","business","marketing", …], // ≤ 31; index = bit value
  cities: [[-71.06, 42.36, "Boston", "MA"], …],  // lon, lat (2 decimals), name, state
  points: "<base64 Uint32Array, little-endian>", // one per placed opening, see below
  soon: [{ d: "2027-01-10", t: "MindCORE REU", h: "University of Pennsylvania", c: 17, u: "/programs/…" }], // REU deadlines today+0..45 days, ascending, ≤ 40
  fresh: [{ id, title, company, city, state, remote, url, postedAt, checkedAt }] // 12 freshest internships
}
```
Point bits: 0–13 city index · 14–15 kind (0 internship, 1 program, 2 lab) · 16–20 primary topic index (31 = none) · 21 fresh (posted or awarded ≤ 72 h) · 22 soon (deadline ≤ 30 days) · 23 paid stated · 24–31 reserved. Closed programs (deadline passed) are left out. Places come from `lib/locations.mjs` (`parseLocation`, `coordinates`). Topics come from `lib/fields.mjs` (internships) and the REU field matchers in `lib/seo.mjs` (programs); `premed` = health and biomedical. No PI names, emails or lab titles in the payload. Remote postings get no fake place; they are counted in `totals.remote`.

Tests (`test/atlas.test.mjs`): shape and types, cache headers and 304, totals equal `/api/config`, no `@` and no PI names in the body, `soon` dates are in the future and ascending, every point's city index is in range.

### 6.5 Board rows rendered by the server (atlas builder; server)

`index.html` contains, inside the home board, `<ol class="ds-board board-rows" id="home-board-rows"><!--atlas:board--></ol>`. When serving `/` (and `/index.html` before its redirect), `server.mjs` replaces `<!--atlas:board-->` with up to 6 rows from `fresh` (cached 5 minutes, HTML-escaped, no inline styles or scripts). If the catalog is empty, the marker stays and landing fills the list from JS. Row markup (landing styles it and hydrates it):

```html
<li class="ds-row" data-kind="internship" data-id="greenhouse:airbnb:8360478">
  <a class="ds-row-link" href="https://careers.airbnb.com/…" target="_blank" rel="noopener">
    <span class="ds-live" aria-hidden="true"></span>
    <span class="ds-row-main"><strong class="ds-row-title">Software Engineering Intern</strong><span class="ds-row-meta">Airbnb · San Francisco, CA</span></span>
    <time class="ds-row-when ds-num" datetime="2026-12-22T05:00:14Z">Dec 22</time>
  </a>
</li>
```
The server writes the date ("Dec 22"); landing turns it into a relative time ("2 h") after load. A test checks that the marker is replaced, rows are escaped and the Google-review strings are still present.

### 6.6 `/atlas/us.svg` and `public/js/geo.js` (atlas builder)

- `public/js/geo.js` (exists, working): `project(lon, lat) → [x, y] | null` into a 1000 × 620 box (Albers equal-area for the lower 48; Alaska, Hawaii and Puerto Rico as insets), plus `US_BOX = { w: 1000, h: 620 }`. Server and browser import the same file, so every map agrees.
- `GET /atlas/us.svg`: a dot-matrix US (`<symbol id="land">` of small circles on a regular grid, made from `data/us-cities.json`), cached for a day. SEO pages draw a pin with `<svg viewBox="0 0 1000 620"><use href="/atlas/us.svg#land"/><circle class="pin" cx=".." cy=".." r="9"/></svg>`.

### 6.7 `public/js/landing/atlas.js` (atlas builder; landing calls it)

```js
export function loadAtlasData({ signal } = {}): Promise<AtlasData | null>
  // GET /api/atlas once per page (memoised); resolves null on failure, never throws.

export function mountAtlas(host: HTMLElement, opts?: {
  data?: AtlasData | Promise<AtlasData | null>,  // pass what you already loaded
  mode?: 'hero' | 'strip' | 'still',             // hero: Home; strip: a results map; still: one frame
  kinds?: { internship?: boolean, program?: boolean, lab?: boolean }, // default { true, true, false }
  ignite?: boolean,      // the 1.6 s east-to-west ignition; landing passes true once per session
  interactive?: boolean, // taps, hover, flashlight (default true in hero)
}): AtlasController

AtlasController = {
  renderer: 'webgl' | 'canvas' | 'none',
  ready: Promise<{ renderer, totals }>,
  setFilter({ topic = null, kinds, remote = false }): { count, top: [{ city, state, count }] },
  showResults(items): { placed, unplaced },   // items: API results ({ location } or { city, state }, kind, remote)
  clearResults(): void,
  flyTo(place | null, { zoom } = {}): void,   // place: { city, state } or { lon, lat }; null = home view
  pulse(place): void,                         // one flare at a city (card hover, save)
  pause(): void, resume(): void, destroy(): void,
}
```
Events on `host` (bubbling CustomEvent): `atlas:ready` `{ renderer }` · `atlas:city` `{ city, state, lon, lat, counts: { internship, program, lab } }` (tap or click on a lit city; 28 px touch radius) · `atlas:dark` `{ lon, lat, nearest: { city, state, miles } | null }` (tap with nothing lit within 60 miles) · `atlas:hover` `{ city, state, count } | null` (desktop flashlight).

The canvas is `aria-hidden`. The atlas never fetches anything except `/api/atlas`. With no WebGL it draws with canvas 2D (one frame plus a few twinkles); with neither, `renderer` is `'none'` and the CSS glow stays. Every method is safe to call before `ready` and after `destroy`.

### 6.8 `public/js/listing-sheet.js` (app-core; landing and others call it)

`openListing(item, { from = 'discover', returnFocus } = {})` opens the listing sheet for a result (the shapes `toResult`, `programResult` and `labResult` return, or a board row's `{ id, title, company, city, state, url }`). It shows the title, host, place and the source trail, then **View and apply** (opens `item.url` in a new tab), **Save** (no account) and **Track**, then the Pro block (which calls `openOfferSheet({ from: 'listing', prefer: 'week', item })`). The Pro block does not exist when `inApp()` or for Pro students. It fires `moment('listing')`. Desktop: the right panel (the inspector). Phone: the bottom sheet.

### 6.9 `public/js/offer-sheet.js` (craft; everyone calls it)

- `openOfferSheet({ from, prefer = 'trial', item = null } = {}) → Promise<'trial' | 'week' | 'dismissed'>`. In the phone app (`inApp()`) or for students who can't buy (already Pro) it shows nothing and resolves `'dismissed'`. On Continue it goes to `/#plans/trial` or `/#plans/week` (on `index.html` by setting `location.hash`), which runs the existing checkout. The trial option is hidden when the visitor can't start a trial (`.trial-only` rules), leaving the week pass and "Get Pro".
- `trialDates(now = new Date()) → { today: 'Dec 22', charge: 'Dec 25' }` (works today).
- `renderReceipt(now = new Date()) → HTMLElement`: the dated receipt (section 5.1), built with `textContent`.

### 6.10 `public/js/moments.js` (craft; works today)

`moment(kind, detail)` dispatches `fieldwork:moment`; `onMoment(fn) → unsubscribe`; `momentCount(kind?)` counts this page view's moments.

---

## 7. File ownership

| Builder | Owns (may edit) | Must not edit |
|---|---|---|
| landing | `#view-home` in `index.html`; `public/js/home.js`, `home-search.js`, `showcase.js`, `scan.js`; new `public/js/landing/*.js` except `atlas.js`; `public/landing.css` | anything outside `#view-home`, `atlas.js` |
| atlas | `public/js/landing/atlas.js`, `public/js/geo.js`, `lib/atlas.mjs` (new), its routes and the board marker step in `server.mjs`, `test/atlas.test.mjs`; `public/atlas.css` | `#view-home` markup (ask landing through notes) |
| app-core | `index.html` outside `#view-home` for the shell (sidebar, top bar, dock, dialog, drawer, picker, toast container) and the Discover, Saved and Applications sections; `main.js`, `discover.js`, `cards.js`, `saved.js`, `applications.js`, `workspace.js`, `apply-ai.js`, `mail-editor.js`, `ui.js` presentation; new `listing-sheet.js` (and an optional `cmdk.js`); `public/app.css` | `.offer-bar` (craft), Studio, Plans, Profile sections |
| app-studio | `index.html` sections `#view-ai`, `#view-roadmap`, `#view-plans`, `#view-profile`, `#view-campus`; `studio.js`, `connect.js`, `roadmap.js`, `roadmap-plan.js`, `pro.js` presentation, `billing.js`, `billing-page.js`, `credit-calc.js`, `profile.js`, `campus.js`, `voice.js` and `draft-coach.js` presentation; `public/studio.css` | money logic in `billing.js` (`startCheckout`) except presentation |
| pages | `pricing.html`, `resume-check.html`, `about.html`, `privacy.html`, `terms.html`, `subscriptions.html`, `schools.html`, `404.html`, `contract.html`; `resume-check.js`, `resume-result.js`, `resume-file.js`, `schools-page.js`, `contract-page.js`, `school-pricing.js`, `site.js` (shared with seo: coordinate); `public/pages.css` | the policy wording (privacy, terms, subscriptions) except layout |
| seo | `lib/seo.mjs`, `lib/seo-guides.mjs` (presentation and new blocks), their tests; `public/seo.css` | the data rules in AGENTS.md (no doorway pages, no FAQ markup, `noindex` thresholds) |
| craft | `public/js/icons.js`, `brand.js`, `motion.js`, `offer.js`, `trial-offer.js`, new `offer-sheet.js`, `moments.js`; `.offer-bar` styling; `public/craft.css` | views' layouts |

`public/ds.css` is the integrator's after this commit. `public/style.css`: only delete old rules inside your own area, never ones a test reads.

---

## 8. Builder briefs

### 8.1 landing: the first impression (`#view-home`, `public/js/landing/*.js`, `public/landing.css`)

Goal: a reel visitor sees the country light up, understands "real openings, free" and touches something real within 10 seconds; then each scroll is one idea that leads to the résumé check, the trial or the week pass.

**Markup you must keep (tests and other modules read it):** `<section id="view-home" class="view page home" data-view="home">` not hidden; an `<h1>` starting `Internium: ` (keep `id="home-hello"`; `home.js` must not touch it); `#home-search` with `#home-q` and its submit; `#home-topics`; the text "No account needed"; `#home-scan` after `#home-search`; `#home-scout`; `#showcase`; `#home-connect-form`, `#home-connect-ask`, `#home-connect-examples`; `#home-pro` (`home.js` hides it in the app and for Pro); `#home-nudges`, `#school-invite`, `#home-roadmap`, `#home-campus`, `#home-grid` with `#home-deadlines`, `#home-calendar`, `#home-steps`, `#home-stats`, `#home-ready`, `#home-ring-value`; the Questions block word for word, including "Internium helps students find internships…", "Why does Internium ask for Google access?" with its answer, and the `/privacy` link. You may delete `#home-trust`/`#trust-count`, `#home-strip`, `#home-tag` and the tools grid if you update `home.js`. Read `test/google-review.test.mjs`, `test/program-sites.test.mjs` and `test/launch.test.mjs` first.

**Screen 1, the atlas (phone 390 × ~700 inside Instagram).**
- `#home-hero`: full-bleed, `min-height: calc(100svh - 72px)` (fallback `100vh`), so the board's header peeks at the bottom edge. `<div class="atlas" id="home-atlas" aria-hidden="true">` fills it behind the content, with a CSS horizon glow and grain as the first paint (no JS needed to look like night).
- Content sits in the lower half (thumb zone), left-aligned, 20 px margins: the h1 (`Internium:` as a 13 px eyebrow-styled span on its own line, then `Every light is a real opening.` in Display XL), the lead (17 px, `--fg-2`, max 30ch), the search pill, the chip rail, the live line (13 px, tabular, live dot) and "Free. No account needed." in `--fg-3`.
- The top bar is transparent over the atlas (`html.hero-in-view`); the dock is hidden while the hero is in view.
- Load: the h1 is static HTML (the LCP). After first paint, `loadAtlasData()` starts at once; `import('./atlas.js')` runs on `requestIdleCallback` or after 1,200 ms at most; `mountAtlas(host, { mode: 'hero', data, ignite: firstVisitThisSession })`. Counts in the live line come from `/api/atlas` totals (or `/api/config` if the atlas fails), rounded down to the hundred, and roll once.

**The board (directly under the hero).** Header: "Open now" (H3) + "{count} in {topic}" (tabular, rolls) + "See all" (link to Discover with the same query). 5 rows on phone, 6 on desktop: server-rendered first (6.5), then hydrated (relative times, click → `openListing(row)`; middle-click and no-JS keep the employer link). Caption under it: "Every row links to the employer’s own posting." and the source line: "Read from employers’ own job boards, including Yale University, NVIDIA, Mass General Brigham, NASA JPL, Pfizer and Stripe." (only names that are in the current catalog).

**Interactions on screen 1.**
- **Chip tap**: chip presses (120 ms), the atlas `setFilter({ topic })` re-lights in 650 ms, the board rows flip out and in (420 ms, 45 ms stagger) with that topic's freshest rows (`/api/internships?q=…&limit=12`, or `/api/research` for Biology and Pre-med, merged by freshness and deadline), the count rolls. On phone, if the board top is below the fold, scroll it into view (instant with reduced motion). Tap the pressed chip again to clear. Remote: `setFilter({ remote: true })` shows the remote ring ("Remote · 214") and remote rows. Fire `moment('peek')`.
- **Type-ahead**: from 3 characters, 220 ms after typing stops, one request per endpoint with `AbortController`, a 50-entry cache keyed by the normalised query. The board shows the top rows with the server's `understood` as small tokens above them ("biology · Texas"); the atlas `showResults(items)`; on `understood` with a place, `flyTo(place)`. While waiting, old rows stay at 60% under a 2 px ivory hairline (no spinner). Rate-limited (429): stop live updates quietly; submit still works. **Submit** (keyboard Search or the arrow): keep `home-search.js` behaviour (Discover with the same query, `type: 'all'`).
- **City tap** (`atlas:city`): open a city sheet (`dialog.ds-sheet`): "Boston, MA", counts by kind in thin numerals, 3 real items (`/api/internships?city=…&state=…&limit=3` plus research), "Save" on each, "See all in Boston" (Discover with the place). Fire `moment('peek')`.
- **Dark tap** (`atlas:dark`): the dark-area sheet with the Local Scout copy and "Scout this area" (same path as the Local Scout section).
- **Desktop flashlight** (`atlas:hover`): a small label follows the cursor: "Austin · 86 open".
- **Accessible twin**: a "Browse by city" disclosure under the board listing the top 40 lit cities as buttons that open the city sheet. Keyboard reaches chips, search, board, cities.

**Screen 2, "Closing soon."** Eyebrow, h2, then a board of the next 6–8 REU deadlines from `soon[]`: date column ("JAN 10", tabular, 12 px caps), program, host, days left ("19 days", `--soon` under 15). Rows link to the program pages. Footnote and "See all REU programs". Desktop: two columns of rows.

**Screen 3, the résumé check.** A paper sheet under the lamp (`.ds-paper.ds-lamp`), slightly rotated (−1.5°) on desktop, showing `#showcase` restyled: one example line changing from before to after (labelled **Example**), a thin `.ds-dial` counting to 68 (labelled Example). Beside or above it: eyebrow, h2, sub, and the primary "Check my résumé free" (`/resume-check`; `main.js` rewrites it to `#ai/resume` in the app).

**Screen 4, Pro (`#home-pro`).** The Apply Run (`public/js/landing/apply-run.js`, `mountApplyRun(host, { autoplay: true })`): one mini-UI on an example listing labelled **Example**: a listing panel whose requirements highlight; a form whose fields type themselves; a résumé line diff on paper; an email draft with a disabled "Send from your Gmail" and the caption "You check everything before it’s sent." The five steps tick in (900 ms each) on a step rail, then it stops at the gold checkpoint "Your turn: review and send." Plays when 40% visible, pauses off-screen, "Replay" link; reduced motion shows the final state. Desktop: a sticky stage scrubbed by scroll (copy left, the mini-UI right). Then the seal (72 px), the primary "Start 3-day free trial" (`#plans/trial`) with the terms and the dated receipt (`renderReceipt()`), and under it the week ticket with "Get one week" (`#plans/week`). Hidden in the app and for Pro (keep `home.js`'s logic).

**Screen 5, Local Scout.** "Dark where you live?" with a radar: a canvas or CSS sweep over a street-dot grid around the student's city (or a generic one), leaving amber hits. The existing voice mic (`.scout-mic` in `#home-scout`, `buildHomeScout`) is the radar's 88 px ivory core; "Prefer to type?" and the typed fallback stay. Button "Scout my city", fine print about the 4 free searches.

**Screen 6, Connect.** An abstract constellation (dots and hairlines, no faces, no names) behind "Meet the people doing the work.", the input and "Find people", the fine print. `#home-connect-examples` stays as it works now.

**Screen 7, the close.** "Lists and guides" as a compact two-column list of links (not tiles), then Questions (accordion), then the legal line.

**Returning students** (signed in, or with saved items): `home.js` shows `#home-grid`, `#home-roadmap`, `#home-nudges` and so on between the board and screen 2, on night panels (`.panel`), headed "Your season". Keep their ids and logic.

**Desktop (1440 × 900).** The atlas full-bleed at a flatter pitch, the country filling the right two-thirds. Copy in columns 1–5: h1 at 104 px, lead, search (columns 1–6, 64 px), chips, live line. The board floats over the atlas in columns 8–12 as a `.ds-glass` panel with 6 rows. Along the bottom edge of the hero, a thin-numeral readout: "2,562 internships · 960 summer programs · 3,464 new labs" (`.ds-counter` at 56 px, labels in eyebrow style). Below: Closing soon (two columns), the résumé sheet beside its copy, the Pro sticky stage, Local Scout, Connect, lists, Questions.

**Motion (Home).** First view of a session: the atlas ignites east to west over 1.6 s while the live line rolls (from 200 ms) and the chips fade up (from 300 ms, 40 ms stagger). The h1 does not animate. Sections reveal once on scroll (16 px rise, 720 ms). Everything instant with reduced motion.

**States.** Atlas failed: the CSS glow stays, chips and board still work. Catalog empty: the board shows "New postings are on their way. Search the list or check your résumé meanwhile." with both buttons. Offline: keep the server rows; the live line says "checked {date}".

**Acceptance.** Phone screenshot at 390 × 844: h1, search and at least 4 chips visible on the first screen, board header peeking. LCP element is the h1. No console errors. With JS off, the h1, lead, search, chips (as links to Discover queries) and server rows are visible. `npm test` green.

### 8.2 atlas: the signature (`public/js/landing/atlas.js`, `public/js/geo.js`, `lib/atlas.mjs`, `public/atlas.css`)

Build sections 6.4–6.7 exactly.

**Rendering.** WebGL 1, one draw call of point sprites on a plane under a perspective camera: about 52° pitch on phones (the country recedes to a horizon and fills a portrait screen, the lower part under the text darker), about 30° on desktop (the country fills the right two-thirds, see 8.1). Additive blending with a core-plus-halo Gaussian sprite drawn in the fragment shader, so clusters bloom like real night photographs. Below the lights, the dot-matrix land texture (from `geo.js` and the same grid as `/atlas/us.svg`) in `rgba(243,239,231,.06)` so the country reads even where it is dark. Kinds: internships warm white, size 1.0; programs amber, size 1.4, breathing on a 6 s cycle; labs (only when on) silver-blue, size 0.6. Fresh points shimmer once every 4–8 s; closing-soon programs wear a thin amber ring. Each light sits at its city with seeded jitter growing with the log of the count; the fine print says "Lights are placed at the city, not the street address."

**Interaction.** Hit-testing on the CPU: project city centres each frame they move (cheap: ~1,500 cities) into a grid; 28 px touch radius, nearest lit city wins. Desktop flashlight: a soft 140 px lamp follows the cursor and brightens lights inside it. Touch-and-hold does the same on phones. `setFilter` animates per-point brightness: matches 1.3×, others 6%, over 650 ms. `flyTo` animates the camera in 1,400 ms `--ease-io`.

**Performance.** `atlas.js` ≤ 16 KB gzipped, no library, a hand-written shader. DPR capped at 2 (1.5 when `hardwareConcurrency ≤ 4`). Idle drift: one 40 s loop at 30 fps; stop rendering when nothing changes, off-screen or hidden. A frame governor drops halos and goes to 20 fps if frames run past 24 ms. Canvas 2D fallback: one still frame plus up to 40 twinkles. Reduced motion: still frame, no camera moves, no ignition.

**Server.** `lib/atlas.mjs`: `createAtlas({ catalog, research, clock })` → `{ payload(): Promise<{ body: string, etag: string }>, boardRows(n = 6): Promise<string>, usSvg(): string }`. Register `GET /api/atlas`, `GET /atlas/us.svg` and the board marker step in `server.mjs` without touching other routes. Check lab city and state coverage and report the placed share in your notes; unplaced rows are left out and counted.

**Acceptance.** Screenshots of the hero on phone and desktop look like a real night photograph of the US, not a scatter plot. 60 fps on a desktop, steady 30 fps idle on a mid-range phone profile. Works with WebGL disabled. `test/atlas.test.mjs` green.

### 8.3 app-core: the shell, Discover, Saved, Applications (`public/app.css`)

**Shell.** Section 4.8: the 76 px desktop rail (icons over labels, the light dot, Saved count, avatar and credits gauge at the foot), the phone top bar and the floating five-item dock (Home, Discover, Connect, Apps, Studio; Profile through `#top-avatar`; keep `#campus-tab`/`#campus-nav` logic). Keep every `data-view`, `#saved-count`, `#me-avatar`, `#me-name`, `#me-plan`, `#account-button`, `#top-avatar`, `#dialog`, `#dialog-close`, `#dialog-body`, `#drawer` and its fields, `#picker`, `#toast`, `#confetti`. Set `body[data-view]` in `show()`. Honour `html.hero-in-view`. The **shortlist pill** `#shortlist-pill` appears after the first save: "3 saved · next deadline Mar 15" → `#saved`; floats above the dock on phones, bottom-left on desktop. Optional: a ⌘K / "/" command palette (`cmdk.js`) that searches the catalog, jumps to views and opens tools.

**Discover.** H1 "Find what’s open." The sentence form (`#search-form` with its slots and ids) set large (24 px phone / 36 px desktop) with the slots as underlined, lit tokens; the quick chips; the two search modes as a segmented pair of cards ("Search the list · instant, nationwide" / "Local Scout · live, near you, 1–2 minutes"). After a search, the server's `understood` appears as removable tokens. Results: **desktop** a list (columns 1–7) beside a sticky atlas strip (columns 8–12) using `mountAtlas(host, { mode: 'strip' })` and `showResults(results)`; hovering a card calls `pulse(place)`. **Phone**: a 120 px atlas strip above the list that opens full-screen on tap. Cards per 4.5 (`cards.js` presentation; keep every behaviour and id). Tap a card → `openListing(item)`: on desktop it opens as the inspector pane, on phones as a sheet; the source trail first ("Listed on Anduril’s job board · checked Dec 22" · "NSF award 2548462 · funded to Aug 2029" · "Deadline read on the program’s page"). Save: the bookmark fills with a spring, the Saved count springs up by one, toast "Saved to your shortlist.", `moment('save')`. Loading: skeleton rows of the card's exact size with "lights warming". Empty: "Nothing open for ‘{q}’ in the list yet." + "Scout my area" (Local Scout). Error: "Couldn’t reach the list. Check your connection and try again." + Retry.

**Saved.** "Your shortlist": rows with deadline countdowns (ember ≤ 14 days, which also fires `moment('deadline')`), the compare tray, and Compare as a **paper** table (deadline, pay, place, eligibility, source; differences highlighted with the paper marker).

**Applications.** The board as stage columns (desktop) / a segmented stack (phone), each card with a thin progress arc and its next step. The workspace: a step rail on the left, the current document on paper on the right (drafts, form answers, emails), primary action per step.

**Acceptance.** Every existing flow works (search, filters, picker, drawer, save, compare, add application, workspace steps, Gmail buttons). Phone and desktop screenshots of Discover with results, Saved, Applications and a workspace step.

### 8.4 app-studio: AI Studio, Connect, Roadmap, Plans, Profile, Billing (`public/studio.css`)

**AI Studio home.** H1 "Your application team, on call." Sub "Every tool knows your profile and résumé. Nothing is sent without you." A slim gold gauge in `#studio-plan` for Pro ("640 of 1,000 credits left this month"), a quiet line for Free. Tools as **instruments**: tiles with a live CSS/SVG glyph each (Local Scout: radar sweep; Coach: waveform; Connect: constellation; Résumé review: paper with a scan line; Essay review: margin marks; Application builder: a checklist ticking; Interview practice: a voice waveform; Recommendation letters: an envelope with a seal; Email a professor: a constellation with an envelope). Glyphs animate only on hover/focus (desktop) or once when scrolled into view (phone). Locked tools wear the 24 px seal in a corner and stay pressable: pressing opens `openOfferSheet({ from: 'tool', prefer: 'trial' })` and fires `moment('tool')`. Keep all `#ai/...` routes and `#studio-tool`.
**Tool pages.** Input on night; every output on paper under the lamp (review, drafts, letters, coach answers, interview feedback). Desktop: input left, paper right; phone stacked. Score results use `.ds-dial`.
**Connect.** A constellation header, the search with its mic, people as rows with "why them" (recent paper titles), email and LinkedIn only when found (AGENTS.md rules), the tracker as a slim pipeline above.
**Roadmap.** The 12 months along a horizon line, milestones as lights, today brightest; saved deadlines pinned.
**Plans (`#view-plans`).** "Search free. Go Pro when you’re applying." The cycle toggle as `.ds-seg`. Pro is the hero card (4.11) with the seal, thin-numeral price, struck "$24.99", "a month until March 15, 2027", the trial timeline/receipt (`renderReceipt()`), `#trial-cta` (primary, "Start 3-day free trial"), `#pro-cta` (secondary, "Get Pro now"), `#manage-billing`. Free is quiet; Diamond faceted with its state from the existing tags. The week pass (`#week-offer`, `#week-cta`) becomes a ticket. Credit calculator as thin sliders feeding a gold gauge. FAQ as accordion. Keep every id and route (`#plans/trial`, `#plans/week`, `#plans/billing`, `#plans/thanks`, `cycle-toggle`, `billing-page`, `billing-banner`, `preview-code`).
**Billing page.** A receipt-like page: the plan card, renewal or end date, card, credits gauge, payments as a table, cancel and resume as today (cancelling only there).
**Profile.** A 12-segment completeness ring, the account card, the form in grouped night panels, the résumé text area on paper, the danger zone last.
**In the phone app:** no prices, no Plans, no seal CTA, no ticket.

**Acceptance.** Screenshots of Studio home (Free and Pro states), one tool with output, Connect, Roadmap, Plans, Billing, Profile, phone and desktop. All Studio tests green.

### 8.5 pages: standalone pages (`public/pages.css`)

Shared shell: `.site-header` as a night glass bar (mark, nav, "Open Internium" primary small), `.site-footer` in quiet type. Keep `site.js` behaviours (offer bar, trial card, visits).
- **pricing.html**: the Plans view (8.4) as a page: hero, Pro hero card with seal and dated receipt, the week ticket, Free, Diamond, calculator, a compact comparison table, FAQ (no-refund policy plainly), and "See what it can do first: check your résumé free". Keep `data-cycle-toggle`, `.trial-only`/`.no-trial`, every CTA hook and the JSON-LD price.
- **resume-check.html**: "How good is your résumé, really?" The drop zone is a **blank paper sheet under the lamp** with "Choose your résumé" (primary) and "PDF or Word · not stored" beneath. While it runs: the **reading room**, a scan line moving down the sheet over the student's own lines (when the browser has read the text; otherwise over skeleton lines), with status words tied to the real request ("Reading your résumé" → "Scoring it" → "Writing your first fixes"), no fake percentages. The result: the dial counts to the score, "What works" as margin notes, the 2 open fixes as highlighter before/after, the sealed rest as blurred placeholder lines under a gold wax seal ("{n} more fixes are written and sealed in this browser. They open with Pro, free for 3 days."), then `openOfferSheet({ from: 'resume', prefer: 'week' })` behind "Open them" and the dated receipt; `moment('result')`. The sealed text never enters the DOM (as today).
- **about, privacy, terms, subscriptions**: night page with the text on a paper sheet (72ch, 17 px, 1.6), a sticky contents list on desktop. Keep every word and anchor (Google review reads them).
- **schools.html**: night, a calm pitch for career offices, the plan builder on paper.
- **404.html**: "This light went out." A tiny dot-matrix glyph where one light fades out, "Back to what’s open" (primary, `/`), links to Internships, REU programs, Résumé check.
- **contract.html**: paper theme, print-ready (`@media print`: no night, no grain).

**Acceptance.** Screenshots of every page on phone and desktop; checkout links from pricing reach `/#plans/trial` and `/#plans/week`; résumé check works end to end with the local stand-in AI.

### 8.6 seo: pages from Google (`lib/seo.mjs`, `public/seo.css`)

Most organic visitors land on **one REU program page**. It must be the fastest and most useful page we have: server HTML, no WebGL, only `site.js`.
- **Layout** (`layout()`): night ground, the glass site header, breadcrumb, footer. Add the stylesheets (done in this commit). Keep the offer bar markup exactly.
- **Program page, "the dossier".** The H1 is the cleaned program name (`cleanProgram`); the full grant title moves to a smaller line; a size class by length ends nine-line titles. Glance tiles: **Deadline** (a thin arc and "24 days left", ember ≤ 14; or "Closed"; or "No date on its page yet"), **Pay** ("$7,000 stipend · from the program’s page" or "Stipend: not stated"), **Where** (the dot-matrix pin SVG, 6.6). Actions: "Open the official page" (primary) and "Save to my list" (secondary; keep `.seo-save`). Then **"What we could verify"**: a paper panel listing each fact with its source (program page, NSF award, NSF rules) and unknowns in `--pen-3`. The free email draft (`seo-try`) as a paper sheet, "Write to the director, free". A 5-row "Closing soon in this field" board (internal links). A Pro band (the week pass and trial with terms; hidden in the app). The honesty line ("We last read the program’s own page on …"). Phone: a sticky bottom bar with Save and the days left.
- **List and state pages**: the H1, the search box prefilled with the page's phrase, a "Closing soon" board, rows instead of wide tables on phones, related lists. Guides: the article on paper, night margins.
- Keep every SEO rule in AGENTS.md (canonical, noindex thresholds, no FAQ markup, no doorway pages, titles).

**Acceptance.** Screenshots of a program page with a deadline, one without, `/reu-programs`, `/summer-internships`, a state page and a guide, phone and desktop. `test/seo*.test.mjs` green; Lighthouse-style check: no layout shift, total CSS + JS small.

### 8.7 craft: icons, motion, offers, overlays (`public/craft.css`)

- **Icons**: redraw `icons.js` (4.13): same names, the new names, consistent optical weight; the open-door mark (`brand.js`) refined as a lit doorway (ivory frame, warm light through the door), used at 24/32/48 px and in `favicon.svg` if the integrator agrees.
- **Motion** (`motion.js`): keep the existing exports working (`mountNavMarker`, `mountSpotlight`, `countTo`, `mountTilt` may become no-ops); add `rollNumber(node, to, { duration = 900 })` (tabular, ends exact, instant with reduced motion), `revealOnScroll(nodes, { stagger = 40 })`, `flipRows(list, nextRows)` (the board flip, used by landing and seo if they like), `prefersReducedMotion()`.
- **Offer sheet** (6.9): the full sheet, night with a gold top edge, the two radio cards, the dated receipt, the Continue button, the fine print, "Not now". Preselection by `prefer`. Focus trap, Escape closes, returns focus.
- **Moments, offer bar and trial card**: the offer bar stays out of the first screen; after the first `result`, or two of `peek`/`save`/`listing`/`search`, it appears as a slim row (phone: 44 px above the dock, gold hairline top; desktop: under the top edge), dismissible for the session. The trial card (`trial-offer.js`) restyled as a night card with the seal and the dated receipt, triggered by the same moments instead of a cold timer, once per device, never with `data-no-offer`, never in the app. Keep or deliberately update the strings `test/trial.test.mjs` and `test/imports.test.mjs` check. The deadline nudge (`deadline` moment) shows the week pass line once per program.
- **Overlays in `craft.css`**: the final look of toasts, empty states, skeletons ("lights warming"), the save flight (a 6 px light arcing from the bookmark to the Saved count in 500 ms, spring at the end; none with reduced motion).

**Acceptance.** An icon sheet screenshot (all icons at 24 px on night and paper), the offer sheet on phone and desktop, the trial card, the offer bar after a moment, toasts and an empty state.

---

## 9. Quality bar and checks (everyone)

1. **Look at it.** Shoot phone (390 × 844, `isMobile`, DPR 2) and desktop (1440 × 900) with Playwright WebKit; open every screenshot and iterate until it is excellent, not fine. Read console errors and page errors.
2. **Contrast** ≥ 4.5:1 for text (3:1 for display type ≥ 24 px). Use the tokens and it holds.
3. **Keyboard**: every control reachable, visible focus, Escape closes sheets, focus returns.
4. **Touch targets** ≥ 44 px.
5. **Reduced motion**: turn it on and check nothing moves and nothing is missing.
6. **Phone app**: with `inApp()` true there are no prices, no buy buttons, no seal CTA, no ticket, no offer sheet.
7. **CSP**: no `style=""`, no `<style>`, no inline `<script>`. Dynamic values through `el.style.setProperty('--x', …)` or classes.
8. **No new external requests, fonts or files**; no npm installs.
9. **Copy**: section 5. No invented numbers. Examples labelled.
10. **Tests**: `npm test` and `npm run check` green. Add tests for new routes and anything touching money, accounts or security. Change a test only when you deliberately change what it guards, and keep its intent.

## 10. Risks we accept, and the fallbacks

- **"Dark again?"** The owner left graphite glass because of its craft, not its darkness. Night here is photographic and warm, the light comes from data, and paper carries the words. If he asks for light, the semantic tokens make a Daylight theme a contained job.
- **Map bias**: the coasts dominate. That is the Local Scout pitch ("Dark where you live?"). Never claim "every" opening.
- **Instagram WebView**: budgets, lazy loading, a frame governor, three fallbacks, no backdrop blur on phones. Test in WebKit at 390 px.
- **Checkout inside Instagram**: Stripe Checkout works there without Apple Pay. Keep it simple; no extra steps.
- **Scope**: build in this order if time runs short: tokens and shell → atlas, hero and board → offer sheet and listing sheet → résumé result → program page → pricing and Plans → Discover map → Studio, Applications, Roadmap.
