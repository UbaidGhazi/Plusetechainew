"""What the website agent did, for the admin: one business, the last 7 or 30 days. Counted from the saved chats (kept 30
days), its requests and the daily AI counter. The unanswered questions are the visitors' own words: admins only, and gone
with the chats."""

from ...clock import iso


async def agent_insights(db, business_id, days, now):
    scope = [business_id, iso(now - days * 86_400_000)]
    [chats], kinds, gaps, topics, sent, review, ai = await db.together([
        ("""select count(*)::int as total,
                   count(*) filter (where exists (select 1 from agent_outbox o where o.chat_id = c.id))::int as "withRequest"
              from agent_chats c where c.business_id = $1 and c.created_at >= $2""", scope),
        ("""select m.reply->>'kind' as kind, m.reply->>'by' as by, count(*)::int as n
              from agent_messages m join agent_chats c on c.id = m.chat_id
             where c.business_id = $1 and m.created_at >= $2 group by 1, 2""", scope),
        ("""select lower(btrim(m.visitor_text)) as question, count(*)::int as count, max(m.created_at) as "lastAt"
              from agent_messages m join agent_chats c on c.id = m.chat_id
             where c.business_id = $1 and m.created_at >= $2 and m.reply->>'kind' = 'handoff'
             group by 1 order by count desc, "lastAt" desc limit 15""", scope),
        ("""select s.source, count(*)::int as count
              from agent_messages m join agent_chats c on c.id = m.chat_id,
                   jsonb_array_elements_text(coalesce(m.reply->'sources', '[]'::jsonb)) as s(source)
             where c.business_id = $1 and m.created_at >= $2 and m.reply->>'kind' in ('answer', 'recommendation')
             group by 1 order by count desc limit 10""", scope),
        ("select kind, status, count(*)::int as n from agent_outbox where business_id = $1 and created_at >= $2 group by 1, 2", scope),
        # Requests that could not become leads: any age, until an admin sends them again. No contact details.
        ("""select id, kind, attempts, last_error as error, created_at as "createdAt" from agent_outbox
             where business_id = $1 and status = 'review' order by created_at""", [business_id]),
        ("""select day::text as day, calls from agent_ai_usage
             where business_id = $1 and day >= ($2::timestamptz)::date order by day""", scope),
    ])

    def replies(kind=None, by=None):
        return sum(k["n"] for k in kinds if kind in (None, k["kind"]) and by in (None, k["by"]))

    def requests(**is_):
        return sum(r["n"] for r in sent if all(r[k] == v for k, v in is_.items()))

    return {
        "days": days,
        "chats": chats,
        "replies": {
            "total": replies(), "answered": replies("answer"), "answeredByAi": replies("answer", "ai"),
            "recommendations": replies("recommendation"), "notAnswered": replies("handoff"),
            "rules": replies(by="rule") - replies("handoff", "rule"), "contact": replies(by="contact"),
            "advisorQuestions": replies("advisor_question"),
        },
        "gaps": gaps,
        "topics": topics,
        "requests": {
            "demo": requests(kind="demo_request"), "appointment": requests(kind="appointment"), "person": requests(kind="handoff"),
            "delivered": requests(status="delivered"), "waiting": requests(status="pending"), "review": requests(status="review"),
        },
        "review": review,
        "aiCalls": {"total": sum(d["calls"] for d in ai), "byDay": ai},
    }
