# Reply Studio — plan from Coming soon to live

**Status:** Coming soon (not built) · **Plan:** C$25/month, no setup fee · **Allowance:** 1 user, 1 brand, 100 AI-generated reply drafts · **Code:** `reply_studio`

**What the site promises:** personalized, professional responses to customer inquiries in seconds, in the brand's voice; staff review, edit and approve each one before sending.

**Review test (page 10):** enter a complaint → an appropriate draft is generated and **not sent automatically**.

## What to build
- A **Reply Studio screen** in the business dashboard: paste or type a customer message, pick the tone (friendly, formal, apology), get a draft, edit it, copy it. Deskavo never sends it: the customer sends it from their own email, WhatsApp or website.
- A **brand profile**: business name, tone notes, sign-off, words to avoid, and the business's approved FAQs as facts the draft may use.
- **Draft generation on the server** with an AI model (key server-side only). The prompt allows only the brand profile and approved facts; anything else becomes a placeholder like "[confirm the price]".
- **Allowance:** 100 drafts a month counted per business, alert at 80%, at the cap the button explains the limit. Draft text is not stored after the session (privacy), only the count.

## Steps
1. Design the screen and the brand profile (approve before build).
2. Choose the AI model and a monthly cost cap per business (decision).
3. Build: API endpoint with plan and allowance checks, prompt with the approved-facts rule, the screen, usage counting, tests (including: no draft without a brand profile, cap reached, another business's profile never used).
4. Quality check: 30 sample messages (complaints, questions, angry, off-topic) reviewed by a person: appropriate, no invented facts, no promises.
5. Switch the plan from Coming soon to Available now (`plans.js`, labels follow), update the FAQ and pricing wording.
6. Pilot with one business for two weeks.

## Rules that must hold
- Never sends anything; every draft is reviewed by a person.
- No invented prices, dates, policies or promises.

## Done means
The review test passes, 30-message quality check signed off, pilot runs two weeks without an invented fact reaching a customer.
