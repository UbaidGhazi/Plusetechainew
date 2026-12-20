# Deskavo landing page: premium pass (prompts 01 to 12)

Plan only (20 Dec 2026). Nothing is built until it is approved. The eight agents (prompts 07 and 08)
get visual concepts first and a second approval before any code changes.

## What the code does today (checked)

- **Stack:** React 19, Tailwind 4, Radix (dialog, accordion, menu). No animation or icon library:
  animations are our own hooks (`useScrollVars`, `useLoop`) and CSS; icons are hand-drawn SVG paths.
- **Hero** (`Hero.jsx`): eyebrow "AI assistants for service businesses", headline, the line
  "Answers from your approved information…", a dashboard picture (`AppWindow`) and a `SampleNote`.
- **How it works** (`HowItWorks.jsx`): a pinned panel; scrolling slides five cards sideways. Each card
  shows a "Sample" badge. The section has rounded corners (28px/40px) and its own sky background.
- **Why it shakes:** on every scroll frame the code measures the cards (`offsetLeft`, `clientWidth`)
  and rewrites the section's height. On phones the address bar changes `innerHeight` while scrolling,
  so the height keeps changing and the page jumps. The card under the scroll point is rounded to the
  nearest step, so near a half-way point it flips back and forth and its picture restarts. The
  agents section (`AgentsSection.jsx`) has the same height-rewrite pattern.
- **Eight agents** (`AgentsSection.jsx`, `AgentScenes.jsx`): one pinned app window, a list of the
  eight and one layered scene each, all built the same way, each with a "Sample data" badge.
  Live: WhatsApp Lead Desk, Website Lead Desk, AI Receptionist, Unified Lead Desk. Coming soon:
  Reply Studio, Content Studio, Review Assistant, Booking Assistant.
- **Dashboard section** (`BusinessesSection.jsx`): businesses one by one, initials, a sample note.
- **Industries** (`IndustriesSection.jsx`): grid on desktop, swipe carousel on phones.
- **FAQ** (`FaqSection.jsx`): topic buttons show one group at a time, answers in `<details>`.
- **Footer** (`Footer.jsx`): links include "Privacy and data", a contact line and a privacy note.
- **Buttons:** the navbar uses pill buttons (`nav-cta`, `rounded-pill`, `min-h-11`, `px-5`); the
  shared `buttonStyles.js` uses `rounded-control` (less round). Both exist side by side.

## Part A: independent improvements (built after this plan is approved)

| # | Prompt | Change | Files |
|---|---|---|---|
| A1 | 01 | Remove the eyebrow and the "Answers from…" line; headline moves up; tighter spacing so more of the dashboard shows in the first screen (checked at 1366×768, 1440×900, 1920×1080, 390×844). | `Hero.jsx`, `content.js` |
| A2 | 03 | "Sample data" under the hero becomes plain small gray text: no background, border or badge. | `SampleLabel.jsx`, `Hero.jsx` |
| A3 | 04 | Hero to How it works: remove the rounded corners and hard edge; one continuous background with a soft blurred colour wash behind (decoration only, text stays sharp). | `HowItWorks.jsx`, `index.css` |
| A4 | 05 | Smooth How it works: measure only on resize (ResizeObserver), never during scroll; height set once and stable on phones (ignores address-bar changes); a small dead zone so a card does not flip at the half-way point; movement only through `transform`/`opacity` on its own layer. Remove every "Sample" from the cards. Same fix for the agents section's pin. Reduced motion: no sliding, cards stack. | `HowItWorks.jsx`, `AgentsSection.jsx`, `useScrollVars.js` |
| A5 | 12 | One shared button style from the navbar pill (radius, height, padding, focus ring, hover, disabled). `buttonClasses` and `NavButton` use it; hero, pricing, demo, forms, mobile menu and agent CTAs move to it. Simulated third-party screens (WhatsApp, phone) keep their own look. | `buttonStyles.js`, `Navbar.jsx`, landing and page files |
| A6 | 11 | FAQ: no topic buttons; every question and answer visible, thin dividers. Footer: navy `#071B33`, white and soft gray text, Privacy link and Contact removed, the rest rebalanced. | `FaqSection.jsx`, `Footer.jsx` |
| A7 | 10 | Industries on phones: CSS scroll-snap carousel (the browser handles the swipe), centred-card detection with IntersectionObserver instead of reading sizes on every scroll, no overflow, lighter pictures on small screens. Desktop grid unchanged. | `IndustriesSection.jsx` |
| A8 | 06 | Icon audit: real brand logos (WhatsApp, Gmail, Google Calendar, Google Sheets, Instagram, Messenger and any other shown) in their own colours; one consistent set for interface icons (call, SMS, message, bell, settings). No emojis or raster icons. | all landing files, `DashboardLayout.jsx` icons optional |
| A9 | 02 | Hero dashboard rebuilt to look like the real admin dashboard (sidebar, tiles, leads table, revenue chart), fictional data, profile pictures, three overlapping avatars left of Share. Frontend only. | `Hero.jsx` (+ a small `HeroDashboard.jsx`) |
| A10 | 09 | Dashboard section: a distinct fictional logo for each business, changing in step with the existing animation; profile pictures for people. | `BusinessesSection.jsx`, new `brand/` assets |

Order: A4 and A3 first (the shaking is the most visible problem), then A1, A2, A5, A6, A7, A8, A9, A10.

## Part B: the eight agents (prompts 07 and 08)

1. **Concepts only:** one design per agent: purpose, layout, a realistic interface preview, the
   animation sequence, interaction, desktop and phone views, and how it differs from the others.
   One keeps today's app-window style; seven get their own:

   | Agent | Proposed visual |
   |---|---|
   | WhatsApp Lead Desk | Authentic WhatsApp chat on a phone: customer asks, the agent replies, the lead card slides in |
   | AI Receptionist | Incoming call screen, live audio waveform, transcript lines, "demo booked" at the end |
   | Website Lead Desk | Today's style: browser window with the chat widget (the one kept similar) |
   | Unified Lead Desk | Pipeline board: phone, web and WhatsApp leads land in one column and move along |
   | Booking Assistant | Week calendar: a request turns into a held slot, then a confirmation |
   | Review Assistant | Google-style review card, the drafted reply typed in, "approve" step |
   | Reply Studio | Email inbox: a message opens, a suggested reply appears, staff edit and send |
   | Content Studio | Social post editor with a calendar strip and posts being scheduled |

2. **Your approval** of all eight.
3. **Then build:** remove every "Sample" label there, fictional names, pictures and times, smooth
   animations, phone layouts.

## Decisions (20 Dec 2026)

- **Profile pictures:** real stock portraits under the Unsplash licence, about 12, saved in the repo as
  small WebP files (no hotlinking). Shown only with fictional names. Downloaded only after you OK the
  exact list (file names, source pages, sizes).
- **Icons:** Iconify at build time (`unplugin-icons` with the `logos` and `lucide` sets): real brand
  logos in their own colours, Lucide for interface icons; nothing fetched while the site runs.
- **Footer privacy:** the Privacy link and Contact leave the main footer; a small "Privacy" link stays
  in the copyright line (the site collects contact details, so the policy must stay reachable).
- **Agent concepts:** one private review page (an artifact link) with all eight, desktop and phone,
  animated. The site's code is not touched until you approve them.

## Testing (every part)

375, 390, 768, 1024, 1440 and 1920 px wide; reduced motion on; no horizontal scroll; no layout
shift. `npm run lint`, `npm test`, `npm run build`, `npm run check:built`, screenshots of each part.

## Effort

Part A: about 3 days. Part B: concepts half a day; build about 2 to 3 days after approval.
