# WhatsApp setup pack (plan Section 10, handoff page 3)

One real estate profile on the **client-owned WhatsApp Business app**. This is assisted
correspondence: agents read and answer chats themselves. It is not a chatbot and not an API
integration, and Pulse never reads or stores WhatsApp messages.

| File | Use it for |
| --- | --- |
| [profile.md](profile.md) | Business profile fields, branding and opening hours |
| [messages.md](messages.md) | Greeting message, away message and the 8 saved replies |
| [labels-and-tracker.md](labels-and-tracker.md) | Chat labels, and how agents log leads in the Pulse lead tracker |
| [acceptance.md](acceptance.md) | The page 3 checks, run from a test phone, with space for evidence |
| [walkthrough.md](walkthrough.md) | 30-minute walkthrough agenda and the one-revision log |

## Ground rules

- **Do not assume the WhatsApp number is the shared voice number.** Get the WhatsApp number from
  the client in writing. `npm run whatsapp:link` refuses known voice numbers.
- **Do not remove or migrate an existing account.** If the number already has WhatsApp (personal
  or Business), stop and ask Babatunde before changing anything.
- The client owns the account, the phone and the verification codes. Ubaid never asks for or
  keeps their codes or passwords; the client enters them on their own phone.
- Only an agent books a viewing. Saved replies collect details and say an agent will confirm.
- No prices, availability or advice promised in saved replies; agents answer those personally.
- Use made-up details (synthetic data) for every test chat and lead.

## Order of work

1. Collect the inputs in [profile.md](profile.md#needed-from-the-client) and get the wording in
   [messages.md](messages.md) approved by the client.
2. On the client's phone, with the client present: profile, hours, greeting, away message,
   saved replies, labels.
3. Make the click-to-chat link and QR code (below) and add them to the client's site or print.
4. Run [acceptance.md](acceptance.md) from a test phone and record the evidence.
5. Run the [walkthrough](walkthrough.md); make the one revision; re-run the affected checks.

## Click-to-chat link and QR code

Runs on your machine, so the client's number is never sent to a QR website:

```powershell
npm run whatsapp:link -- --number "+1 555 010 0200" --text "Hi! I have a question about a property." --voice "+1 555 010 0100"
```

- `--number`: the client's WhatsApp Business number, with country code.
- `--text`: optional message prefilled in the visitor's chat (under 300 characters).
- `--voice`: the client's voice receptionist number(s), so a mix-up is refused. Repeat as needed.

It writes `whatsapp-link.txt`, `whatsapp-qr.svg` (print) and `whatsapp-qr.png` (screens) to
`.data/whatsapp/`, which Git ignores. Scan the PNG from a test phone before sharing it
(acceptance check 1).
