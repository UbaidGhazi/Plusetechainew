# Acceptance checks (handoff page 3)

Run from a **test phone** that is not the client's phone. Use made-up names and details. Record
the result, date and a screenshot file name for each step; screenshots go to the shared evidence
folder, not this repository (they may show phone numbers).

Client: [Business name] · WhatsApp number: [last 4 digits only] · Tester: [name] · Test phone: [model]

## Before testing

| # | Check | Result | Date | Evidence |
| --- | --- | --- | --- | --- |
| 0.1 | The WhatsApp number is the client's, confirmed in writing, and not the voice receptionist number | | | |
| 0.2 | No existing account was removed or migrated | | | |
| 0.3 | Profile shows the approved name, logo, description and hours | | | |

## 1. QR code opens the right chat

| # | Step | Expected | Result | Date | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Scan `whatsapp-qr.png` with the test phone camera | Opens WhatsApp in a chat with [Business name] (name and logo shown) | | | |
| 1.2 | Look at the message box | The prefilled text appears, unsent | | | |
| 1.3 | Open the click-to-chat link on the test phone (from the client site or a message) | Same chat | | | |
| 1.4 | Scan the printed SVG (if printed) | Same chat | | | |

## 2. Greeting and after-hours reply

| # | Step | Expected | Result | Date | Evidence |
| --- | --- | --- | --- | --- | --- |
| 2.1 | From a test phone that has never messaged the number, send "Hello" during opening hours | Greeting message arrives; no away message | | | |
| 2.2 | Outside opening hours, send a message (or temporarily set the schedule to start now, then put it back) | Away message arrives | | | |
| 2.3 | After 2.2, check the schedule is back to *Outside of business hours* | Settings restored | | | |

Note: the greeting is sent only on the first message or after 14 days of silence, so 2.1 needs a
phone that has not chatted with the number before (or a 14-day gap).

## 3. Saved replies

| # | Step | Expected | Result | Date | Evidence |
| --- | --- | --- | --- | --- | --- |
| 3.1 | On the client's phone, in the test chat, type `/` | All 8 shortcuts listed | | | |
| 3.2 | Pick `/viewing`, edit a word, send | The edited text arrives on the test phone | | | |
| 3.3 | Repeat for each of the other 7 replies (select and send) | Each arrives as approved | | | |

## 4. Synthetic viewing request: only the agent books

| # | Step | Expected | Result | Date | Evidence |
| --- | --- | --- | --- | --- | --- |
| 4.1 | From the test phone: "I'd like to see [made-up listing] on Tuesday or Wednesday evening" | Chat arrives | | | |
| 4.2 | Agent replies with `/viewing` and labels the chat **New lead** + **Buyer**, then **Viewing requested** | Labels show on the chat | | | |
| 4.3 | Agent logs it in Pulse: New lead, *Came in by* WhatsApp, next action "Confirm viewing time", due date set | Lead shows channel WhatsApp, status New or Assigned, next action set | | | |
| 4.4 | Check nothing is booked yet | Lead is not Booked; no confirmation sent | | | |
| 4.5 | Agent books it in their own calendar, sends `/confirm`, sets the lead to Booked and the label to **Booked by agent** | History in Pulse shows the agent made the change | | | |
| 4.6 | Close the test: set the lead to Closed with a note "Acceptance test"; archive the test chat | Test data clearly marked | | | |

## Sign-off

| | Name | Date |
| --- | --- | --- |
| Tested by | | |
| Client confirmed | | |
| Reviewed (Babatunde) | | |
