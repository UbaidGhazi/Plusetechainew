# Data retention

Spec 14: "Retention and deletion periods must be documented before live data." The periods are
Pulse's decision (with legal advice where needed); they are left blank on purpose. Until they are
filled in and approved, only synthetic data may be used.

| Data | Where | What it holds | Retention period | Deletion method | Approved by |
| --- | --- | --- | --- | --- | --- |
| Leads | `leads` | Contact name, email or phone, request, follow-up fields | ______ | | |
| Notes | `notes` | Staff follow-up notes (add-only) | ______ | | |
| Activity log | `activity_log` | Who changed what; warnings, fallbacks; no contact values | ______ | | |
| Usage events | `usage_events` | Minutes and sessions per business, for billing | ______ | | |
| Phone calls | `voice_calls` | Call id, number called, chosen business, timings, outcome; caller details only while collecting | ______ | | |
| Phone events | `voice_events` | Provider event ids and the answers given | ______ | | |
| Chat sessions | `chat_sessions` | Session id and reply count; no message text | ______ | | |
| Staff alerts | `notifications` | Recipient, kind, status; no message text | ______ | | |
| Sign-in sessions | `auth_sessions` | Hashed tokens; expire after 12 hours | Removed every 15 minutes after expiry | Automatic | Built in |
| Users | `users`, `memberships` | Staff and admin accounts | ______ | | |
| Backups | Host / Supabase | Full copies | ______ | | |

Not stored at all: audio recordings, call transcripts, chat message text, WhatsApp messages,
payment card details, passwords (Supabase Auth holds them), MFA secrets.

Customer export on request: lead and usage CSV (see [admin-guide.md](admin-guide.md#exports)).
