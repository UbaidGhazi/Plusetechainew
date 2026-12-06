# Labels and lead tracker steps

WhatsApp labels show where a chat stands on the phone. The **Pulse lead tracker** is the record:
owner, status, next action, due date and notes. Pulse never connects to WhatsApp; agents log
leads by hand.

## Labels

Create in **Settings → Business tools → Labels** (the app allows up to 20). Delete or rename the
app's default labels so only these remain.

| Label | Colour | Means | Lead tracker status |
| --- | --- | --- | --- |
| New lead | Green | First message, not logged yet | New |
| Buyer | Blue | Buying or renting | (type only, no status) |
| Seller | Orange | Selling | (type only, no status) |
| Viewing requested | Yellow | Asked for a viewing; an agent must confirm | Assigned |
| Follow-up due | Red | Waiting on us | Follow-up due |
| Booked by agent | Teal | An agent has confirmed the viewing or meeting | Booked |
| Closed | Grey | Finished, or no longer interested | Closed |

## Agent routine for each new chat

1. Reply (a saved reply is fine) and add the **New lead** label, plus **Buyer** or **Seller**.
2. In Pulse, **Leads → New lead**:
   - *Came in by:* **WhatsApp**
   - Contact name and phone (the WhatsApp number they messaged from)
   - Request: a short summary in your own words; don't paste the whole chat
   - Owner, status, next action and due date (due date is required unless Booked or Closed)
3. Swap the WhatsApp label to match the status, e.g. **Viewing requested**.
4. Each time something changes, update the lead in Pulse (status, next action, a note) and the
   label on the phone.

Filter the lead list by channel **WhatsApp** to see only these leads; the CSV export includes the
channel column.

## Viewing requests: only the agent books

- Use `/viewing`: it collects times and says an agent will confirm.
- The agent checks their own calendar, then books it themselves and sends `/confirm`.
- Only then set the lead to **Booked** and the label to **Booked by agent**.
- Nothing in WhatsApp or Pulse books a viewing automatically.
