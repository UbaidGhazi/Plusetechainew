"""Every error leaves the server in one shape: { error: { code, message, fieldErrors? } } (docs/api.md)."""

import logging

from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .shared import DATA

log = logging.getLogger("deskavo")

CODES = {int(k): v for k, v in DATA["ERROR_CODES"].items()}
SPECIFIC = DATA["SPECIFIC_ERROR_CODES"]
MESSAGES = {
    400: "That request was not understood.",
    401: "Please sign in.",
    403: "You do not have access to this.",
    404: "Not found.",
    409: "Someone else changed this. Review the latest version and try again.",
    413: "That request is too large.",
    415: "Send the request as JSON.",
    422: "Check the highlighted fields.",
    429: "Too many attempts. Please wait a few minutes and try again.",
    500: "Something went wrong. Please try again.",
}


class ApiError(Exception):
    """raise ApiError(404), or with extra fields: ApiError(503, code='voice_unavailable', message='...')."""

    def __init__(self, status: int, clear_cookie: str | None = None, **extra):
        super().__init__(status)
        self.status, self.extra, self.clear_cookie = status, extra, clear_cookie


def error_body(status: int, **extra):
    return {"error": {"code": CODES.get(status, CODES[500]), "message": MESSAGES.get(status, MESSAGES[500]), **extra}}


def _message(e):
    if e["type"] == "missing":
        return "Fill this in."
    if e["type"] == "too_short":
        return "Add at least one."
    return f"Up to {e['ctx']['max_length']}." if e["type"] == "too_long" else e["msg"]


def register_error_handlers(app, clear_cookie):
    @app.exception_handler(ApiError)
    async def api_error(request, exc):
        response = JSONResponse(jsonable_encoder(error_body(exc.status, **exc.extra)), exc.status)
        if exc.clear_cookie:
            clear_cookie(response, exc.clear_cookie)
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        # A body of one of several kinds has its kind in the place of the error, which the forms do not know.
        body = exc.body if isinstance(exc.body, dict) else {}
        kinds, fields = [k for k in (body.get("kind"), body.get("decision")) if isinstance(k, str)], {}
        for e in exc.errors():
            if e["type"] == "json_invalid":
                return JSONResponse(error_body(400), 400)
            part, *loc = e["loc"]
            if loc and loc[0] in kinds:
                loc = loc[1:]
            fields.setdefault(".".join(str(p) for p in loc if p != "[key]") or "_form", []).append(_message(e))
            if part == "path":  # an id that cannot exist
                return JSONResponse(error_body(404), 404)
        status = 400 if all(e["loc"][0] == "query" for e in exc.errors()) else 422
        return JSONResponse(error_body(status, fieldErrors=fields), status)

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        status = 404 if exc.status_code == 405 else exc.status_code
        return JSONResponse(error_body(status), status if status in CODES else 400)

    @app.exception_handler(Exception)
    async def failed(request, exc):
        log.error("request failed: %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(error_body(500), 500)
