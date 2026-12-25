"""What the website and the server share: prices, plans, roles and labels, from packages/shared (JSON export)."""

import json
from pathlib import Path

DATA = json.loads((Path(__file__).parent / "shared.json").read_text(encoding="utf-8"))

PLANS = DATA["PLANS"]
APP_SCREENS = DATA["APP_SCREENS"]
_ROLE_SCREENS = {"owner": APP_SCREENS, "business_staff": ["overview", "leads", "calls", "agents", "usage", "settings"]}


def plan_by_code(code):
    return next((p for p in PLANS if p["code"] == code), None)


def format_cad(cents: int) -> str:
    """2500 -> 'C$25', 2550 -> 'C$25.50'. CAD, before tax."""
    return f"C${cents // 100:,}" if cents % 100 == 0 else f"C${cents / 100:,.2f}"


def plan_screens(plan_code, extra_agents=()):
    """Screens the plan opens, before role and admin changes."""
    plan = plan_by_code(plan_code)
    if not plan or plan.get("comingSoon"):
        return []
    agents = [*plan["agents"], *extra_agents]
    needs = DATA["SCREEN_AGENTS"]
    return [s for s in APP_SCREENS if s not in needs or needs[s] in agents]


def screens_for(role, subscription):
    """Screens one person sees for one business; subscription is None without a live plan."""
    allowed = _ROLE_SCREENS.get(role)
    if not allowed or not subscription:
        return []
    closed = subscription.get("closedScreens") or []
    return [
        s for s in plan_screens(subscription["planCode"], subscription.get("extraAgents") or [])
        if s in allowed and s not in closed
    ]


def union_screens(lists):
    seen = {s for screens in lists for s in screens}
    return [s for s in APP_SCREENS if s in seen]
