"""CSV exports. Every cell is quoted, and one that a spreadsheet would run as a formula gets a quote in front."""

import re

from fastapi import Response


def _cell(value):
    s = "" if value is None else str(value)
    if re.match(r"[=+\-@\t\r]", s):
        s = f"'{s}"
    return '"' + s.replace('"', '""') + '"'


def to_csv(rows, columns):
    """columns: [(header, row -> value), ...]"""
    lines = [",".join(_cell(header) for header, _ in columns)]
    lines += [",".join(_cell(get(row)) for _, get in columns) for row in rows]
    return "\r\n".join(lines) + "\r\n"


def csv_file(name, rows, columns):
    return Response(to_csv(rows, columns), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})
