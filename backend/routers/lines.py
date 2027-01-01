"""
Lines Router - runs, jumps and lines from the Open Faces archive (read-only).

The data package (openfaces.sqlite3 and hangbilder/) is not part of this
repository. Its folder comes from OPENFACES_ARCHIV. Without the package every
endpoint answers 503 and the frontend hides the section.
"""

import os
import sqlite3
from collections import defaultdict
from contextlib import closing
from itertools import product
from math import dist
from pathlib import Path
from statistics import fmean, median

from fastapi import APIRouter, Depends, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse

from backend.routers.events import extract_user_id_from_token

PACKAGE = Path(os.getenv("OPENFACES_ARCHIV") or "/opt/openfaces-archiv/aktuell")

# Every endpoint needs a signed-in user, including the images.
router = APIRouter(
    prefix="/api/lines",
    tags=["Lines"],
    dependencies=[Depends(extract_user_id_from_token)],
)


class LinesGzip(GZipMiddleware):
    """Compress only the event lists here (up to 450 kB), leave all other routes alone."""

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].startswith("/api/lines/events"):
            await super().__call__(scope, receive, send)
        else:
            await self.app(scope, receive, send)


RUN = """
    SELECT r.run_id, r.rider_id, p.name AS rider, p.nation,
           r.event_code, e.season, e.date, e.venue, e.face, e.title AS event_title,
           r.category, r.bib, r.round, r.place, r.score, r.status, r.reviewed, r.has_line,
           r.video_id, v.host, r.entry_ms, r.end_ms, r.url
    FROM runs r JOIN riders p USING (rider_id)
    JOIN events e USING (event_code) JOIN videos v USING (video_id)
"""
SEGMENTS = ("start", "seen", "estimate", "gap")
# Two years are only drawn on top of each other if enough shared take-offs fit.
MIN_SPOTS = 8
MAX_MEDIAN, MAX_WORST = 0.01, 0.02  # error relative to the image width


def connect():
    # Open per request, so a new upload is live immediately.
    path = PACKAGE / "openfaces.sqlite3"
    if not path.is_file():
        raise HTTPException(503, "Archive package not found")
    db = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return closing(db)


def ask(db, sql, *args):
    return [dict(row) for row in db.execute(sql, args)]


@router.get("/events")
def events():
    """All events with their size, newest first."""
    with connect() as db:
        return ask(db, """
            SELECT e.event_code, e.season, e.date, e.venue, e.face, e.title, e.series,
                   count(*) AS runs, sum(r.reviewed) AS reviewed, sum(r.has_line) AS lines
            FROM events e JOIN runs r USING (event_code)
            GROUP BY e.event_code ORDER BY e.date DESC, e.event_code""")


@router.get("/riders")
def riders():
    """All riders for the search. The key is the LiveHeats id or name:<name>."""
    with connect() as db:
        return ask(db, """
            SELECT p.rider_id, p.name, p.nation, count(*) AS runs, sum(r.reviewed) AS reviewed
            FROM riders p JOIN runs r USING (rider_id)
            GROUP BY p.rider_id ORDER BY p.name""")


@router.get("/riders/{rider_id}/overview")
def overview(rider_id: str):
    """Runs of one rider: straight airs only as a count, everything else one by one."""
    with connect() as db:
        runs = ask(db, RUN + "WHERE r.rider_id=? ORDER BY e.date DESC, r.round DESC", rider_id)
        jumps = defaultdict(list)
        for jump in ask(db, """
            SELECT j.run_id, j.number, j.trick, j.trick_detail, j.outcome, j.uncertain,
                   j.sequence_id, j.video_id, j.from_ms
            FROM jumps j JOIN runs r USING (run_id)
            WHERE r.rider_id=? ORDER BY j.run_id, j.number""", rider_id):
            jumps[jump.pop("run_id")].append(jump)
        for run in runs:
            own = jumps[run["run_id"]]
            # A double drop counts as one entry and stays visible.
            airs = [j for j in own if j["trick"] == "STRAIGHT_AIR" and not j["sequence_id"]]
            run["airs"] = len(airs)
            run["air_crashes"] = [j for j in airs if j["outcome"] == "CRASH"]
            run["tricks"] = [j for j in own if j["trick"] != "STRAIGHT_AIR" or j["sequence_id"]]
        found = ask(db, "SELECT rider_id, name, nation FROM riders WHERE rider_id=?", rider_id)
        return {**(found[0] if found else {"rider_id": rider_id, "name": None, "nation": None}),
                "runs": runs}


@router.get("/events/{event_code}/runs")
def event_runs(event_code: str):
    """All runs of an event with jumps, replays and positions on the face."""
    with connect() as db:
        runs = ask(db, RUN + """WHERE r.event_code=?
            ORDER BY r.category, r.round, r.place IS NULL, r.place, p.name""", event_code)
        replays = defaultdict(list)
        # Own camera footage has no public link.
        for view in ask(db, """
            SELECT w.jump_id, w.video_id, w.from_ms
            FROM views w JOIN jumps j USING (jump_id) JOIN runs r USING (run_id)
            WHERE r.event_code=? AND w.kind='REPLAY' AND w.url IS NOT NULL
            ORDER BY w.from_ms""", event_code):
            replays[view.pop("jump_id")].append(view)
        jumps = defaultdict(list)
        for jump in ask(db, """
            SELECT j.run_id, j.jump_id, j.number, j.trick, j.trick_detail, j.outcome, j.uncertain,
                   j.sequence_id, j.video_id, j.from_ms, j.to_ms, j.live, j.feature,
                   j.location_key, j.map_view_id, j.x, j.y, j.position, j.note,
                   (SELECT count(*) FROM jumps o WHERE o.location_key=j.location_key
                    AND o.run_id<>j.run_id) AS others
            FROM jumps j JOIN runs r USING (run_id)
            WHERE r.event_code=? ORDER BY j.run_id, j.number""", event_code):
            jump["replays"] = replays[jump["jump_id"]]
            jumps[jump.pop("run_id")].append(jump)
        for run in runs:
            run["jumps"] = jumps[run["run_id"]]
        return runs


@router.get("/events/{event_code}/lines")
def event_lines(event_code: str):
    """Face images and all lines of an event. Point: [ms, image, x, y, segment]."""
    with connect() as db:
        maps = ask(db, """
            SELECT map_view_id, title, image, width, height, main FROM map_views
            WHERE event_code=? OR map_view_id IN (
                SELECT j.map_view_id FROM jumps j JOIN runs r USING (run_id) WHERE r.event_code=?)
            ORDER BY main DESC, map_view_id""", event_code, event_code)
        for m in maps:
            m["image"] = "/api/lines/images/" + m["image"].removeprefix("hangbilder/")
        index = {m["map_view_id"]: i for i, m in enumerate(maps)}
        lines = defaultdict(list)
        for p in db.execute("""
            SELECT l.run_id, l.ms, l.map_view_id, l.x, l.y, l.segment
            FROM line_points l JOIN runs r USING (run_id)
            WHERE r.event_code=? AND l.map_view_id IS NOT NULL AND l.x IS NOT NULL
            ORDER BY l.run_id, l.seq""", (event_code,)):
            lines[p["run_id"]].append([p["ms"], index[p["map_view_id"]], round(p["x"], 1),
                                       round(p["y"], 1), SEGMENTS.index(p["segment"])])
        return {"maps": maps, "lines": lines}


def affine(pairs):
    """Best affine transform (least squares) as [a, b, c, d, e, f] or None."""
    mx, my = fmean(p[0][0] for p in pairs), fmean(p[0][1] for p in pairs)
    mu, mv = fmean(p[1][0] for p in pairs), fmean(p[1][1] for p in pairs)
    rows = [(x - mx, y - my, u - mu, v - mv) for (x, y), (u, v) in pairs]
    xx, xy, yy = (sum(r[i] * r[j] for r in rows) for i, j in ((0, 0), (0, 1), (1, 1)))
    det = xx * yy - xy * xy
    if det < 1e-6 * max(xx * yy, 1):
        return None
    out = []
    for k, mean in ((2, mu), (3, mv)):
        xk, yk = sum(r[0] * r[k] for r in rows), sum(r[1] * r[k] for r in rows)
        a, b = (xk * yy - yk * xy) / det, (yk * xx - xk * xy) / det
        out += [a, b, mean - a * mx - b * my]
    return out


def move(m, point):
    x, y = point
    return m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]


@router.get("/events/{event_code}/overlay/{other_code}")
def overlay(event_code: str, other_code: str):
    """Transforms that place lines of another year on the images of this event.

    Based on take-offs known in both years. Each one is left out once and predicted from
    the others. If that is too inaccurate or take-offs are missing, the list stays empty.
    """
    if event_code == other_code:
        return []
    with connect() as db:
        spots = {code: defaultdict(lambda: defaultdict(list)) for code in (event_code, other_code)}
        for code, maps in spots.items():
            for j in ask(db, """
                SELECT j.map_view_id, j.location_key, j.x, j.y
                FROM jumps j JOIN runs r USING (run_id) JOIN map_views m USING (map_view_id)
                WHERE r.event_code=? AND j.location_key IS NOT NULL
                  AND j.x IS NOT NULL AND m.main=1""", code):
                maps[j["map_view_id"]][j["location_key"]].append((j["x"], j["y"]))
        width = {m["map_view_id"]: m["width"] for m in ask(db, "SELECT * FROM map_views")}
    result = []
    for (to, here), (source, there) in product(*(spots[c].items() for c in spots)):
        def mean(points):
            return fmean(p[0] for p in points), fmean(p[1] for p in points)

        keys = sorted(here.keys() & there.keys())
        pairs = [(mean(there[k]), mean(here[k])) for k in keys]
        if len(pairs) < MIN_SPOTS:
            continue
        errors = []
        for i, (point, target) in enumerate(pairs):
            matrix = affine(pairs[:i] + pairs[i + 1:])
            errors.append(dist(move(matrix, point), target) if matrix else float("inf"))
        typical, worst = median(errors) / width[to], max(errors) / width[to]
        if typical <= MAX_MEDIAN and worst <= MAX_WORST:
            result.append({"from_map": source, "to_map": to, "matrix": affine(pairs),
                           "spots": len(pairs), "error": round(typical, 4)})
    return result


@router.get("/locations/{location_key}")
def location(location_key: str):
    """Who else jumped at the same spot, including other years?"""
    with connect() as db:
        return ask(db, """
            SELECT j.jump_id, j.run_id, p.rider_id, p.name AS rider, r.event_code,
                   r.category, r.place, r.status, r.entry_ms, e.season, e.venue, v.host,
                   j.trick, j.trick_detail, j.outcome, j.uncertain,
                   j.sequence_id, j.video_id, j.from_ms
            FROM jumps j JOIN runs r USING (run_id) JOIN riders p USING (rider_id)
            JOIN events e USING (event_code) JOIN videos v ON v.video_id=j.video_id
            WHERE j.location_key=?
            ORDER BY e.date DESC, r.category, r.place IS NULL, r.place""", location_key)


@router.get("/images/{path:path}")
def image(path: str):
    root = (PACKAGE / "hangbilder").resolve()
    file = (root / path).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        raise HTTPException(404, "Image not found")
    return FileResponse(file, headers={"Cache-Control": "private, max-age=86400"})
