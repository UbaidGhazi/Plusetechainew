# Review Assistant — plan from Coming soon to live

**Status:** Coming soon (not built) · **Plan:** C$49/month, no setup fee · **Allowance:** 1 business location, 40 review response drafts, 1 customer feedback summary a month · **Code:** `review_reply_desk`

**What the site promises:** personalized responses to customer reviews and monthly summaries of recurring feedback; staff review and approve before publishing.

**Review test (page 10):** a negative review yields a professional draft with **no invented facts**.

## What to build
- A **Review Assistant screen**: paste a review (with star rating and platform), get a response draft, edit, copy, mark as posted. Deskavo does not post to review sites.
- **Monthly feedback summary**: from the reviews entered that month, the recurring themes (praise and complaints) with counts and example quotes, for the owner.
- **Server-side generation**: uses the brand profile and approved facts; never admits fault, offers compensation or mentions private details unless staff add them; flags reviews that may need a person (threats, legal, health).
- **Allowance:** 1 location, 40 drafts, 1 summary a month.

## Steps
1. Design the screen and summary (approve before build).
2. Decide how reviews arrive: **paste-in first** (no integration). Later option: connect Google Business Profile (needs Google verification and API access; separate decision).
3. Choose the AI model and cost cap.
4. Build endpoint, prompts, screen, summary, allowance and tests.
5. Quality check: 30 sample reviews (1 to 5 stars, angry, false claims, private details) reviewed by a person.
6. Switch to Available now; pilot one location for a month (one summary cycle).

## Rules that must hold
- Never posts; never invents facts, offers or apologies on the business's behalf beyond what staff approve; no customer personal data repeated in the response.

## Done means
The review test passes, the 30-review quality check is signed off, and the pilot gets one full monthly summary.
