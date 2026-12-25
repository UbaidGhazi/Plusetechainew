"""Building blocks of the forms the server accepts, with messages for the person filling them in."""

import json
import re
from datetime import date
from typing import Annotated
from uuid import UUID
from zoneinfo import available_timezones

from fastapi.exceptions import RequestValidationError
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError, field_validator
from pydantic_core import PydanticCustomError

from .shared import DATA

EMAIL = re.compile(r"(?!\.)(?!.*\.\.)[A-Za-z0-9_'+\-.]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}")
PHONE = re.compile(r"\+?[0-9().\s-]{7,20}")


class Strict(BaseModel):
    """A body with exactly these fields."""

    model_config = ConfigDict(extra="forbid")


def problem(message):
    return PydanticCustomError("form", "{message}", {"message": message})


def text(min=0, max=None, need="Fill this in.", long=None, pattern=None, optional=False):
    """A trimmed string. need: the message when it is too short or does not fit; long: when it is too long.
    optional: an empty field counts as not given."""

    def check(v):
        if v is None:
            return None
        v = v.strip()
        if len(v) < min or (pattern and len(v) <= (max or len(v)) and not re.fullmatch(pattern, v)):
            raise problem(need)
        if max and len(v) > max:
            raise problem(long or f"Keep it under {max:,} characters.")
        return v

    if not optional:
        return Annotated[str, AfterValidator(check)]
    return Annotated[str | None, BeforeValidator(blank_to_none), AfterValidator(check)]


def blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


def clean_email(v) -> str | None:
    """The address in lower case, or None when it is not one."""
    v = str(v or "").strip().lower()
    return v if len(v) <= 254 and EMAIL.fullmatch(v) else None


def clean_phone(v) -> str | None:
    v = str(v or "").strip()
    return v if PHONE.fullmatch(v) else None


def choice(options, message):
    """One of the listed codes."""

    def check(v):
        if v not in options:
            raise problem(message)
        return v

    return Annotated[str, AfterValidator(check)]


def optional(kind):
    """An empty field counts as not given."""
    return Annotated[kind | None, BeforeValidator(blank_to_none)]


def email(message):
    def check(v):
        if not (address := clean_email(v)):
            raise problem(message)
        return address

    return Annotated[str, AfterValidator(check)]


def _phone(v):
    if v and not clean_phone(v):
        raise problem("Enter a valid phone number.")
    return v and clean_phone(v)


def check_day(v):
    try:
        if len(v) == 10:
            return date.fromisoformat(v).isoformat()
    except ValueError:
        pass
    raise problem("Choose a date.")


def _time_zone(v):
    if v not in available_timezones():
        raise problem("Choose a valid time zone.")
    return v


def ticked(v):
    if v is not True:
        raise problem("Tick the box so we can contact you.")
    return v


Id = Annotated[UUID, AfterValidator(str)]
Day = Annotated[str, AfterValidator(check_day)]
TimeZone = Annotated[str, AfterValidator(_time_zone)]
Consent = Annotated[object, BeforeValidator(ticked)]
Phone = Annotated[str | None, BeforeValidator(blank_to_none), AfterValidator(_phone)]
ContactName = text(2, 100, "Enter your name.", "Enter your name.")
ContactEmail = optional(email("Enter an email or phone number."))
Request = text(1, 1000, "Tell us what you need.")
Status = choice(DATA["LEAD_STATUSES"], "Choose a status.")


def due_date_problem(status, due):
    """Every open lead has a due date."""
    return None if due or status in DATA["DONE_STATUSES"] else "Set a due date unless the lead is Booked or Closed."


class Contact(BaseModel):
    """Who to reach: a name, and an email or a phone number."""

    name: ContactName
    phone: Phone = None
    email: ContactEmail = Field(default=None, validate_default=True)

    @field_validator("email")
    @classmethod
    def _one_way_to_reach(cls, v, info):
        # A phone number that was refused has its own message and is not in info.data.
        if not v and "phone" in info.data and not info.data["phone"]:
            raise problem("Enter an email or phone number.")
        return v


def spam_trap_filled(raw: bytes):
    """The hidden "website" field, which people never see and never fill in."""
    try:
        body = json.loads(raw)
    except ValueError:
        return False
    website = body.get("website") if isinstance(body, dict) else None
    return isinstance(website, str) and website.strip() != ""


def validated(model, raw: bytes):
    """For routes that look at the raw body first: the same answers as a declared body."""
    try:
        return model.model_validate_json(raw)
    except ValidationError as err:
        raise RequestValidationError([{**e, "loc": ("body", *e["loc"])} for e in err.errors()]) from None
