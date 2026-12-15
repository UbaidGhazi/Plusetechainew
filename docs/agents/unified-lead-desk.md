# Unified Lead Desk — plan to real customers

**Status:** Available now · **Plan:** C$99/month + C$299 setup · **Allowance:** 1 telephone number, 1 website, 200 call minutes, 150 chat sessions · **Code:** `phone_web_lead_desk`

**What the site promises:** phone calls and website conversations in one lead dashboard; assign inquiries, watch follow-up deadlines and track progress.

## Today
- It is the AI Receptionist and Website Lead Desk on one business, sharing one lead list. The plan switches on both channels.
- Tested: a phone callback and a website inquiry both reach the same business's inbox and nothing reaches another business (`apps/api/test/unified.test.js`, acceptance row 8, simulated phone).
- Missing: everything the AI Receptionist and Website Lead Desk still need.

## Steps
1. **Website Lead Desk** live (see `website-lead-desk.md`).
2. **AI Receptionist** live (see `ai-receptionist.md`).
3. **Combined acceptance on staging:** a real call and a real website inquiry for the same business land in one inbox with owners and due times; each channel has its own cap (200 minutes, 150 sessions) and reaching one does not stop the other; one alert at 80% per channel.
4. **Setup for a pilot:** one number, one website, FAQs approved for both channels, routing, staff; launch gate signed.
5. **Two-week watch** across both channels.

## Decisions
- None of its own; it follows the phone service and email decisions.

## Done means
Acceptance row 8 passes with a real call and a real website on staging, and the pilot runs two weeks cleanly.
