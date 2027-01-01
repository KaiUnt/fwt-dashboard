"""Archive endpoints, tested with an invented data package."""

import sqlite3
import time

import jwt
import pytest
from fastapi.testclient import TestClient

import backend_api
from backend.routers import lines

SECRET = "lines-test-only-hs256-secret-with-64-characters-not-a-real-secret"
ISSUER = "https://lines-test.supabase.co"
client = TestClient(backend_api.app)

PATHS = [
    "/api/lines/events",
    "/api/lines/riders",
    "/api/lines/riders/r1/overview",
    "/api/lines/events/AA26/runs",
    "/api/lines/events/AA26/lines",
    "/api/lines/events/AA26/overlay/AA25",
    "/api/lines/locations/spot-0",
    "/api/lines/images/aa26/face.jpg",
]

SCHEMA = """
CREATE TABLE events (event_code TEXT PRIMARY KEY, season INTEGER, date TEXT, venue TEXT, face TEXT,
    title TEXT, series TEXT);
CREATE TABLE riders (rider_id TEXT PRIMARY KEY, name TEXT, nation TEXT);
CREATE TABLE videos (video_id TEXT PRIMARY KEY, host TEXT);
CREATE TABLE runs (run_id TEXT PRIMARY KEY, event_code TEXT, rider_id TEXT, category TEXT, bib INTEGER,
    round INTEGER DEFAULT 1, place INTEGER, score REAL, status TEXT, video_id TEXT, entry_ms INTEGER,
    end_ms INTEGER, url TEXT, reviewed INTEGER, has_line INTEGER);
CREATE TABLE map_views (map_view_id TEXT PRIMARY KEY, event_code TEXT, title TEXT, image TEXT,
    width INTEGER, height INTEGER, main INTEGER);
CREATE TABLE jumps (jump_id TEXT PRIMARY KEY, run_id TEXT, number INTEGER, trick TEXT, trick_detail TEXT,
    outcome TEXT, uncertain INTEGER DEFAULT 0, sequence_id TEXT, video_id TEXT, from_ms INTEGER, to_ms INTEGER,
    live INTEGER DEFAULT 1, feature TEXT, location_key TEXT, map_view_id TEXT, x REAL, y REAL,
    position TEXT, note TEXT);
CREATE TABLE views (view_id TEXT PRIMARY KEY, jump_id TEXT, kind TEXT, video_id TEXT, from_ms INTEGER, url TEXT);
CREATE TABLE line_points (run_id TEXT, seq INTEGER, ms INTEGER, map_view_id TEXT, x REAL, y REAL, segment TEXT);
"""
SPOTS = [(100, 80), (300, 90), (520, 140), (760, 110), (150, 300), (420, 340), (640, 310), (880, 360), (500, 520)]


@pytest.fixture
def package(tmp_path, monkeypatch):
    db = sqlite3.connect(tmp_path / "openfaces.sqlite3")
    db.executescript(SCHEMA)
    db.executemany("INSERT INTO events VALUES (?,?,?,?,?,?,?)", [
        ("AA25", 2025, "2025-02-01", "Testberg", "North", "2025 Testberg", None),
        ("AA26", 2026, "2026-02-01", "Testberg", "North", "2026 Testberg", None),
    ])
    db.executemany("INSERT INTO riders VALUES (?,?,?)", [("r1", "Test Rider", "AUT"), ("r2", "Other Rider", None)])
    db.execute("INSERT INTO videos VALUES ('vid', 'YouTube')")
    for year in ("25", "26"):
        db.execute("INSERT INTO map_views VALUES (?,?,?,?,1000,600,1)",
                   (f"AA{year}/face", f"AA{year}", "Face", f"hangbilder/aa{year}/face.jpg"))
        for rider in ("r1", "r2"):
            run = f"AA{year}-{rider}"
            db.execute("""INSERT INTO runs (run_id, event_code, rider_id, category, place, status, video_id,
                entry_ms, end_ms, url, reviewed, has_line)
                VALUES (?,?,?,'Ski Men',1,'Finished','vid',1000,90000,'https://youtu.be/vid?t=1',1,1)""",
                       (run, f"AA{year}", rider))
            # 2026 is 2025 moved by (20, 10): the overlay has to find exactly that.
            shift = (20, 10) if year == "26" else (0, 0)
            for i, (x, y) in enumerate(SPOTS):
                trick = "BACKFLIP" if i == 0 else "STRAIGHT_AIR"
                outcome = "CRASH" if i == 1 else "NO_CRASH"
                db.execute("""INSERT INTO jumps (jump_id, run_id, number, trick, outcome, video_id, from_ms,
                    location_key, map_view_id, x, y) VALUES (?,?,?,?,?,'vid',?,?,?,?,?)""",
                           (f"{run}-{i}", run, i + 1, trick, outcome, 5000 * (i + 1), f"spot-{i}",
                            f"AA{year}/face", x + shift[0], y + shift[1]))
            db.executemany("INSERT INTO line_points VALUES (?,?,?,?,?,?,?)", [
                (run, 1, 2000, f"AA{year}/face", 10.04, 20, "start"),
                (run, 2, 3000, None, None, None, "gap"),
                (run, 3, 4000, f"AA{year}/face", 30, 40, "estimate"),
            ])
    db.executemany("INSERT INTO views VALUES (?,?,?,?,?,?)", [
        ("v1", "AA26-r1-0", "REPLAY", "vid", 99000, "https://youtu.be/vid?t=99"),
        ("v2", "AA26-r1-0", "REPLAY", "local", 1, None),
    ])
    db.commit()
    db.close()
    (tmp_path / "hangbilder/aa26").mkdir(parents=True)
    (tmp_path / "hangbilder/aa26/face.jpg").write_bytes(b"\xff\xd8invented")
    monkeypatch.setattr(lines, "PACKAGE", tmp_path)
    return tmp_path


def token(**claims):
    return jwt.encode({"iss": f"{ISSUER}/auth/v1", "exp": int(time.time()) + 300, **claims}, SECRET, algorithm="HS256")


@pytest.fixture
def get(monkeypatch):
    monkeypatch.setattr(backend_api, "SUPABASE_URL", ISSUER)
    monkeypatch.setattr(backend_api, "SUPABASE_JWT_SECRET", SECRET)

    def call(path, **claims):
        return client.get(path, headers={"Authorization": f"Bearer {token(**(claims or {'sub': 'user-1'}))}"})
    return call


def test_every_endpoint_needs_a_signed_in_user(package, get):
    assert len(PATHS) == len(lines.router.routes)
    for path in PATHS:
        assert client.get(path).status_code in {401, 403}, path
        assert client.get(path, headers={"Authorization": "Bearer nonsense"}).status_code == 401, path
        assert get(path, role="anon").status_code == 401, path
        assert get(path).status_code == 200, path


def test_missing_package_answers_503(tmp_path, monkeypatch, get):
    monkeypatch.setattr(lines, "PACKAGE", tmp_path)
    assert get("/api/lines/events").status_code == 503
    assert get("/api/lines/riders/r1/overview").status_code == 503


def test_events_and_riders_count_runs(package, get):
    events = get("/api/lines/events").json()
    assert [(e["event_code"], e["runs"], e["reviewed"], e["lines"]) for e in events] == [("AA26", 2, 2, 2), ("AA25", 2, 2, 2)]
    assert [(r["name"], r["runs"]) for r in get("/api/lines/riders").json()] == [("Other Rider", 2), ("Test Rider", 2)]


def test_overview_counts_airs_and_keeps_tricks_and_crashes(package, get):
    data = get("/api/lines/riders/r1/overview").json()
    assert data["name"] == "Test Rider"
    assert [r["season"] for r in data["runs"]] == [2026, 2025]
    run = data["runs"][0]
    assert (run["airs"], [t["trick"] for t in run["tricks"]], [t["number"] for t in run["air_crashes"]]) == (8, ["BACKFLIP"], [2])
    assert get("/api/lines/riders/unknown/overview").json() == {"rider_id": "unknown", "name": None, "nation": None, "runs": []}


def test_event_runs_and_lines(package, get):
    response = get("/api/lines/events/AA26/runs")
    assert response.headers["content-encoding"] == "gzip"
    run = next(r for r in response.json() if r["rider_id"] == "r1")
    assert run["jumps"][0]["others"] == 3
    assert run["jumps"][0]["replays"] == [{"video_id": "vid", "from_ms": 99000}]
    data = get("/api/lines/events/AA26/lines").json()
    assert data["maps"][0]["image"] == "/api/lines/images/aa26/face.jpg"
    assert data["lines"]["AA26-r1"] == [[2000, 0, 10.0, 20, 0], [4000, 0, 30, 40, 2]]


def test_overlay_maps_one_year_onto_the_other(package, get):
    fit = get("/api/lines/events/AA26/overlay/AA25").json()
    assert [(f["from_map"], f["to_map"], f["spots"]) for f in fit] == [("AA25/face", "AA26/face", 9)]
    assert lines.move(fit[0]["matrix"], (100, 100)) == pytest.approx((120, 110))
    assert get("/api/lines/events/AA26/overlay/AA26").json() == []


def test_images_stay_inside_their_folder(package, get):
    response = get("/api/lines/images/aa26/face.jpg")
    assert response.content == b"\xff\xd8invented"
    assert response.headers["cache-control"].startswith("private")
    assert "content-encoding" not in response.headers
    for path in ("..%2Fopenfaces.sqlite3", "%2E%2E/openfaces.sqlite3", "aa26", "missing.jpg"):
        assert get(f"/api/lines/images/{path}").status_code == 404, path
