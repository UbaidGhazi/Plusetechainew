# Website review: fix plan

Source: "Deskavo website review — engineering work order", Pulse Tech AI management review, 09 Dec 2026 (12 pages).
Scope: the public site (`/subscriptions`, `/pricing`, `/solutions/*`, `/signup`) and the release evidence the review asks for.
The review says: keep the logo, the design foundation, the illustrations and the eight-product structure. Do not rebuild.

Each step is approved before it starts. After each step: lint, unit tests, the affected e2e tests, `npm run build`, `npm run check:built`, then a short report and a stop for review.

## What the code shows today

| Review finding | In the code now |
|---|---|
| Hero, agents, product and dashboard copy | Matches the review's "Current" text exactly (`features/landing/content.js`) |
| Allowances | Match the review's table (`packages/shared/plans.js`); Reply Studio still says "seat" |
| Absolute claims ("every call", "every review", "nothing books itself", "around the clock") | Also in Why Deskavo, Growth stats ("24/7", "0 bookings"), the Promise quote, Pricing cards and How it works |
| Products not live | 4 of 8 plans are `comingSoon`; neither the landing agents section nor the Pricing cards label them (Pricing only hides their sign-up button) (P0) |
| Floating chat button | 56 px (`size-14`), fixed bottom-right, no safe-area inset, no space reserved |
| Product tabs | Scroll horizontally with the scrollbar hidden, so cut-off labels give no cue |
| Sample data | The dashboard section uses synthetic businesses but shows no "sample data" label |
| Buttons | Mostly black (`bg-dark-1`) |
| Fonts | Inter for everything; Sora for one heading |
| Product CTAs | None in the agents section; only Pricing has "Choose this plan" |
| Trust / FAQ / cancellation | Short privacy note in the footer only; no FAQ, support or cancellation section |
| Industries | No section |
| SEO | One `<title>Deskavo</title>`; no descriptions or social previews |

## Decisions needed (management sign-off, before the step that uses them)

1. **Product renames** (step 2): WhatsApp Lead Desk Care → WhatsApp Lead Desk; Review Reply Desk → Review Assistant; Booking Assist → Booking Assistant; Phone + Web Lead Desk → Unified Lead Desk. The review marks these "proposed". Plan codes stay the same, so stored data is unaffected.
2. **Fonts and colours** (step 7): Manrope (or Plus Jakarta Sans) for headings, Inter for body; navy `#141342`, purple `#5125DC`, blue `#3765EB`, background `#F7F7FA`. The review marks these "proposals".
3. **Cancellation and billing wording** (step 6): the site can only state what is decided. Need: notice period, refunds, what happens to data on cancel. Until then the section says "contact us".
4. **Analytics** (step 9): which tool, if any. Adding one is a new service and needs approval; it also needs a cookie notice.
5. **"Book a Demo" vs "Request a demo"**: the review says use "Book" only if a calendar flow works. There is no calendar flow, so the plan keeps "Request a demo".

Not on the website, ever: the private founding offer and the review's cost figures (page 9). `npm run check:built` keeps checking for them.

## Steps

### Step 1 — Approved copy (P1 proofreading)
- Hero: badge "AI-powered assistants for service businesses"; headline kept; new supporting line from the review; buttons Request a demo · Explore plans · Hear our AI Receptionist (sample call).
- Agents intro: "Eight intelligent assistants. One connected business platform." plus the review's line; drop "around the clock".
- The eight product headlines and descriptions, word for word from pages 3–6.
- Dashboard section: "Multiple businesses. One powerful dashboard." plus the review's line.
- Remove absolute claims elsewhere so the page agrees with itself: Why Deskavo ("Nothing books itself"), Growth stats ("24/7", "0 bookings"), Promise quote ("Every call, chat and message answered"), Pricing points ("Draft replies for every new review", "Nothing books itself"), How it works step 4.
- Allowance words: "seat" → "user"; "text drafts" → "social media post drafts"; "greeting or away refresh" → "greeting or away-message update"; "location" → "business location"; Review Assistant shows its 1 customer feedback summary.
- Files: `features/landing/content.js`, `packages/shared/plans.js` (`limitsText` only, no prices), tests that quote the old text.

### Step 2 — Product names (P1, needs decision 1)
- Rename the four products in `plans.js` (names only; codes, prices and allowances unchanged).
- Update every place that shows a name: landing, pricing, solutions, signup, admin and business dashboards, docs, tests.

### Step 3 — Live vs Coming soon, and product buttons (P0 item 1, P1)
- Each product in the agents section shows "Available now" or "Coming soon", from `comingSoon` in `plans.js` (one source).
- Under each product's allowance: "View plan" (to its card on `/pricing`) and, for live plans, "Choose this plan" (to `/signup?plan=…`). Coming-soon plans get "Request a demo" instead.
- Pricing: show the allowance and setup fee next to each price so the plan is clear before sign-up.

### Step 4 — Mobile fixes (P1)
- Chat button: 52 px, placed with `env(safe-area-inset-*)`, and the page reserves space at the bottom so it never covers text; hides while the mobile menu is open.
- Product tabs: visible scroll cues (edge fade and arrow buttons) and shorter tab labels on phones; check the active tab scrolls into view.
- Type and spacing on phones: headline 32–38 px, section heading 26–30 px, description 16–18 px, allowances 14–15 px, line height 1.5–1.6; smaller section padding.
- Dashboard illustrations: a simplified phone crop (one panel at a time) instead of the scaled-down full dashboard.
- Checked at 360, 390 and 768 px with screenshots for the change log.

### Step 5 — Sample data labels (P1)
- A visible "Sample data" label on the dashboard illustration, the lead examples and the agent scenes that show company names or figures.
- Check that every sample company and person is clearly fictional.

### Step 6 — Trust, support, subscription and FAQ (P1)
- A "Trust, privacy and support" section: what each business's data separation means, where data is kept, who can see it, how to reach support.
- "Plans and billing": monthly in CAD before tax, allowance and 80% alert, what happens at the limit, nothing charged automatically, cancellation (wording from decision 3).
- An FAQ section (8–10 questions) built from facts already true in the product.
- Footer: Privacy, Support, Cancellation links to these sections.

### Step 7 — Brand colours and fonts (P2, needs decision 2)
- Primary buttons navy/purple instead of black; accent blue for links; page background `#F7F7FA` where the design allows.
- Heading font Manrope (self-hosted, no outside font requests), body stays Inter.
- Check colour contrast (WCAG AA) on every changed button and text.

### Step 8 — Page order and industries (P2)
- Reorder `/subscriptions` to the review's order: navigation → hero → how it works → eight compact product cards → demos → multi-business dashboard → industries → plan comparison → trust/privacy/support → FAQ → final call to action.
- Add an Industries section with the ten use cases from page 8, wording neutral ("Real estate: buyer and seller inquiries, viewings").
- Navigation: logo, Products, Pricing, Demo, Log in.

### Step 9 — SEO and social previews (P2)
- Per-page title and description for `/subscriptions`, `/pricing`, each `/solutions/*` page, `/signup`.
- Open Graph and Twitter preview tags and a preview image; `robots.txt` and `sitemap.xml` for `deskavo.ca`; canonical URLs.
- Analytics only if decision 4 says so.

### Step 10 — Acceptance evidence (P0 items 3–5, review page 10)
- `docs/acceptance-matrix.md`: one row per test on page 10, with environment, test account, input, expected, actual, pass/fail, evidence, defect, owner, retest date.
- Run what can run locally: account isolation and permissions (API tests), Website Lead Desk approved vs unknown question, Unified Lead Desk inbox, multi-business switching, usage limit and 80% alert, AI Receptionist in its demo mode. Screenshots and screen recordings saved for each.
- Mark honestly what cannot run yet: payments and cancellation (no checkout exists), real phone calls and WhatsApp (need live providers), the four Coming-soon products.
- A change log of steps 1–9 and the list of open blockers for management.

### Not in this plan (management or operations)
- Reconciling allowances with prices and costs (P0 item 2): a commercial decision; the matrix lists it as a blocker.
- Pointing `deskavo.ca` at the deployment (P2): done in the domain and hosting settings; step 9 makes the site ready for it.
- Building checkout and payments: not built yet; listed as a blocker.

## Change log

### Step 1 — Approved copy (done, awaiting review)
- Hero: badge "AI-powered assistants for service businesses"; the review's supporting line; buttons "Request a demo", "Explore plans", "Hear our AI Receptionist (sample call)". "Book a demo" is not used: there is no calendar flow.
- Agents intro, the eight product headlines and descriptions, and the dashboard section: the review's wording, word for word (`features/landing/content.js`).
- Allowances: the review's wording (`limitsText` in `packages/shared/plans.js`; prices and numbers unchanged), shown as "Monthly allowance: …" on the landing page, Pricing and Sign-up. "Seat" is now "user".
- Allowance words in the Pricing comparison and Solutions pages: social media post drafts, short-form video scripts, greeting or away-message updates, business location, review response drafts, chat sessions, telephone number.
- Absolute claims removed so the page agrees with itself: Why Deskavo ("Your team stays in control"), the Promise quote, Growth ("8 assistants on one platform" and "1 dashboard for every business you run" replace "24/7" and "0 bookings"), Pricing points, How it works step 4 ("Your staff confirm"), the demo call text, the Website Lead Desk Solutions page, and the website assistant's scripted answers and product facts.
- Not changed: product names (step 2), the AI disclosure "at the start of every call" (true and required), "staff read and answer every chat" for WhatsApp (true).

### Step 2 — Product names (done, awaiting review)
- Approved renames: WhatsApp Lead Desk Care → **WhatsApp Lead Desk**; Review Reply Desk → **Review Assistant**; Booking Assist → **Booking Assistant**; Phone + Web Lead Desk → **Unified Lead Desk**.
- Changed in `packages/shared/plans.js` (names only), so every page that reads plan names follows: landing tabs and panels, Pricing, Solutions, Sign-up, the website assistant, and the admin and business dashboards.
- `packages/db/migrations/011_product_names.sql` renames the stored plan rows in any existing database. Plan codes, versions, prices and allowances are unchanged, so tenants, usage and plan requests are unaffected.
- Updated: the assistant's scripted answer, code comments, tests and `docs/dashboards-plan.md`.

### Step 3 — Live vs Coming soon, and product buttons (done, awaiting review)
- Every product shows **Available now** or **Coming soon**, read from `comingSoon` in `plans.js`: under each allowance on the landing page and under each name on the Pricing cards (`features/landing/PlanStatus.jsx`). Live today: WhatsApp Lead Desk, Website Lead Desk, AI Receptionist, Unified Lead Desk. Coming soon: Reply Studio, Content Studio, Review Assistant, Booking Assistant.
- Under each product on the landing page: **Choose this plan** (live plans, to `/signup?plan=…`) or **Request a demo** (coming-soon plans, preselecting that package in the demo form), and **View plan** (to that plan's card, `/pricing#plan-…`).
- Pricing cards already showed the setup fee under the price and the allowances under "What's included"; they now also carry an anchor so "View plan" lands on the right card.

### Step 4 — Mobile fixes (done, awaiting review)
- **Chat button** (`features/assistant/SiteAssistant.jsx`): 52 px (was 56); placed with `env(safe-area-inset-*)` so it stays clear of the phone's home bar; on phones it slides away while the visitor scrolls down and comes back on any scroll up, so it no longer sits over text and pictures; it never hides while it has keyboard focus. The footer has extra room at the bottom on phones so its last lines are never covered.
- **Product tabs on phones** (`features/landing/AgentsSection.jsx`): a fade and an arrow button on each edge that has more tabs, updated as the bar scrolls; the arrows scroll the bar. Tab labels are unchanged (the new product names are already shorter).
- **Type and spacing on phones** (review page 8 table): section headings 28 px on phones and 44 px on desktop, with the description moved out of the heading into its own paragraph (16 px phones, 18–20 px desktop, line height 1.55); product headlines 22 px phones / 28 px desktop with their description below at 16 / 18 px; allowances 14 px phones / 16 px desktop; hero headline 36 px phones and at most 60 px desktop (was 68 px). Section padding on phones reduced by about a quarter in the agents and dashboard sections.
- **Dashboard picture on phones** (`BusinessesSection.jsx`, `ScaleToFit.jsx`): under 640 px wide it is no longer the 900 px desktop layout shrunk to about 38%; it shows the same business record stacked (profile, then highlights in two columns, then activity) at full size. Tablets and desktops keep the scaled desktop layout.
- Not changed in this step: the eight small animated agent scenes and the hero picture still scale down on phones. They are decorative (hidden from screen readers, with the same facts in text); a phone version of each is possible later if management wants it.

### Step 5 — Sample data labels (done, awaiting review)
- One shared label (`features/landing/SampleLabel.jsx`, wording in `content.js` as `SAMPLE`), visible and read aloud:
  - Hero picture (dashboard and the three small assistant windows): a line directly under it on a light background, "Sample data: the businesses, people and figures shown are illustrative." (phones: right under the picture; desktop: under the picture and its side windows).
  - Each of the eight assistant scenes: a "Sample data" badge in its top-right corner.
  - Multi-business dashboard: the same line under the business switcher, above the record.
- Already labelled before this step: the How it works picture ("Sample") and the lead examples ("Sample data").
- Checked: every sample email uses a reserved test domain (`.test`, `example.*`) and every sample phone number is in the reserved 555 range. People's names are common first and last names.
- For management: the four dashboard businesses (Maple Grove Realty, Toronto; Harbour Group, Halifax; Bright Smile Dental, Calgary; Northside Plumbing, Ottawa) are ordinary-sounding names with real cities, so a real business may share one. They are now labelled as sample data; renaming them to clearly invented names (for example "Sample Realty") is an option if management prefers.

## Open issues found while testing (not from the review)
- Admin Activity and Usage pages scroll sideways by about 20 px on a 360 px phone, but only after other tests have left long sample text in the database (passes when run alone). Long unbroken text in an activity line or usage row needs to wrap. Pre-existing; not caused by steps 1–5.
- The throttled-phone speed check for the landing page (largest content within 2.5 s) fails on this machine (5.2 s); it failed before these steps too. To be measured on the real deployment.

### Step 6 — Trust, support, billing and FAQ (done, awaiting review)
- New section **Trust and support** on `/subscriptions` (`features/landing/TrustSection.jsx`, wording in `content.js` as `TRUST`), after How it works, with three cards, each with its own link anchor:
  - **Privacy and your data** (`#your-data`): records kept apart per business; what is kept (name, contact details, request); not stored (call recordings, transcripts, chat message text, WhatsApp messages); no personal data in links or logs; Deskavo staff sign in with a 6-digit code; the AI says it is an AI.
  - **Support** (`#support`): setup done with the customer; support from the dashboard's Support link; questions before subscribing through the demo form.
  - **Plans and billing** (`#billing`): CAD before tax plus setup fee where a plan has one; monthly allowance, 80% alert, no roll-over; nothing charged automatically; no online payment, details confirmed before a plan starts; cancellation: "contact us; terms confirmed before your plan starts" (decision 3 still open).
- New **FAQ** section (`#faq`, `FaqSection.jsx`, `FAQ` in `content.js`): ten questions on native expandable rows (keyboard and screen-reader friendly). "Which plans can I start today?" lists the live plans from `plans.js`.
- Footer: new links Privacy and data, Support, Billing and cancellation, FAQ.
- Deliberately not stated until decided: retention periods (docs/handoff/retention.md is blank), where data is hosted (not chosen), cancellation and refund terms. A test checks the trust section says nothing about retention or hosting.

### Step 7 — Brand colours and fonts (done, awaiting review)
- Review's proposed values used as given: navy `#141342`, purple `#5125DC`, accent blue `#3765EB`, soft background `#F7F7FA` (theme colours `navy`, `violet`, `blue`, `soft` in `styles/index.css`).
- Primary buttons everywhere (public site and dashboards, `components/ui/buttonStyles.js`): navy, purple on hover (were near-black). Also navy: the chat button, the assistant's visitor messages and buttons, the sample-call play button, the selected business on the dashboard picture, the featured pricing tag, the Solutions step numbers, and the dark final call to action and footer (`.cta-dark`, was `#1a1a1a`).
- Headings (h1–h3, everywhere): Manrope, self-hosted from `@fontsource-variable/manrope` 5.3.2 (OFL licence; no outside font requests; 24.5 kB for Latin). Body text stays Inter. The Deskavo wordmark keeps Sora (logo unchanged).
- Contrast (WCAG AA needs 4.5:1 for text): white on navy 17.5, white on purple 7.9, blue link on white 5.0 and on the soft background 4.7, grey text on the soft background 6.6, footer links on navy 6.9.
- Not changed: decorative illustration colours, status colours in the dashboards.

### Step 8 — Page order, demos, industries and plan comparison (done, awaiting review)
- Landing page order (`pages/Subscriptions.jsx`) now follows the review: hero → **How it works** (moved up) → the eight assistants → **Demos** (new) → multi-business dashboard → growth stats → **Industries** (new) → **Plan comparison** (new) → Why Deskavo → Trust and support → FAQ → promise → final call to action.
- **Demos** (`DemosSection.jsx`, `#demos`): one card per working demo (AI Receptionist, Website Lead Desk, WhatsApp Lead Desk), each "Try the demo" → `/solutions/<slug>/demo`.
- **Industries** (`IndustriesSection.jsx`, `#industries`): the review's ten industries and their uses (real estate, cleaning, automotive, dental, restaurants, plumbing and HVAC, travel, professional services, beauty and wellness, retail), with the line "Deskavo handles inquiries and requests. It does not give medical, legal or financial advice."
- **Plan comparison** (`PlansSection.jsx`, `#plans`): all eight plans with monthly price, one-line pitch and Available now / Coming soon, all from `plans.js`; each name links to its pricing card; "Compare every plan" → `/pricing#compare` (new anchor on the pricing table).
- Navigation (`Navbar.jsx`): logo, **Products** (was Solutions: the three product pages, then "All eight assistants" and "All solutions"), Pricing, **Demos**, Sign in, Request a demo. Usage limits and How it works moved to the footer only (they were already there).
- Tests: page order, demo links, industries, plan rows (price and status), the menu. The focus-ring test now expects the step 7 blue.

### Step 9 — Search and link previews (done, awaiting review)
- Each public page has its own title (under 60 characters), description (under 160), canonical link on `deskavo.ca` and preview tags: landing, Pricing, Solutions, the three product pages, the three demo pages, Sign-up (`src/lib/seo.js`, `usePageMeta`). Values are put back when the page closes.
- Link preview image `apps/web/public/og-image.png` (1200×630): logo, the approved headline, brand navy and purple, no sample data or figures. Site-wide preview tags in `index.html`.
- Production builds only: `sitemap.xml` with the ten public pages, and `robots.txt` points to it. Every other build still blocks search engines (unchanged).
- The pre-rendered landing page (`scripts/prerender.js`) now carries its title, canonical link and preview tags in the HTML head, for search engines and link previews that do not run JavaScript.
- Site address: `VITE_SITE_URL` (default `https://deskavo.ca`; not a secret; in `.env.example`).
- Not done: analytics (decision 4 is open; it needs a tool choice and a cookie notice).
- Tests: title and description lengths and wording, the hook sets and restores tags, pre-rendered head, `/pricing` tags and the preview image in the browser. Production build checked by hand: robots.txt has the sitemap line, the sitemap lists 10 pages, no noindex tag.

### Step 10 — Acceptance evidence (done, awaiting review)
- `docs/acceptance-matrix.md`: the review's ten product tests (page 10) and the five P0 items (page 11), each with environment, test accounts, input, expected, actual, result, evidence, defect and owner, to the review's evidence standard.
- Results: Website Lead Desk and the multiple-business dashboard pass; WhatsApp Lead Desk passes in its demo; AI Receptionist and Unified Lead Desk pass with the simulated phone line; usage limits pass but checkout and cancellation do not exist; the four Coming-soon products are not run.
- New test `apps/api/test/unified.test.js`: a phone callback and a website inquiry for a Unified Lead Desk business both reach that business's inbox, and nothing reaches the other business on the same number.
- Run on 11 Dec: API 261/261, web 277/277, voice 3/3, shared 45/45, db 23/23, acceptance browser tests 46 passed (2 skipped by design).
- Open blockers for management, B-1 to B-7: Coming-soon products not built; no checkout, payments or cancellation; no live providers; allowances vs costs; domain, hosting and retention; analytics; production sign-in provider untested. Known defects D-1 (admin pages too wide on 360 px phones) and D-2 (landing page speed on the throttled-phone test).
- Recordings of the key tests: not made yet (still to be supplied).
