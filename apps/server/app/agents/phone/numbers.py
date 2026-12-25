"""Phone numbers as callers say or type them."""

import re

NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
_SAID = {"zero": "0", "oh": "0", **{w: str(i) for i, w in enumerate(NUMBER_WORDS, 1)}}


def callback_number(said):
    """A callback number from keypad digits or speech, or None when it is not a usable number."""
    text = "" if said is None else str(said)
    digits = re.sub(r"[^0-9]", "", text)
    if not digits:
        digits = "".join(_SAID.get(w, "") for w in re.split(r"[^a-z]+", text.lower()))
    return digits if 10 <= len(digits) <= 15 else None
