"""SQLite connection and schema for the Fit Clash MVP."""

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "aura.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS clothing_items (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outfits (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outfit_items (
    outfit_id INTEGER NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
    clothing_item_id INTEGER NOT NULL REFERENCES clothing_items(id),
    PRIMARY KEY (outfit_id, clothing_item_id)
);

CREATE TABLE IF NOT EXISTS challenges (
    id INTEGER PRIMARY KEY,
    theme TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY,
    challenge_id INTEGER NOT NULL REFERENCES challenges(id),
    outfit_id INTEGER NOT NULL UNIQUE REFERENCES outfits(id),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    voter TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (entry_id, voter)
);

CREATE TABLE IF NOT EXISTS wear_logs (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    worn_on TEXT NOT NULL,
    outfit_id INTEGER NOT NULL REFERENCES outfits(id),
    occasion TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wishlist (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    destination TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_days (
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    outfit_id INTEGER REFERENCES outfits(id),
    PRIMARY KEY (trip_id, day)
);

CREATE TABLE IF NOT EXISTS inspiration (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suggestion_feedback (
    id INTEGER PRIMARY KEY,
    owner TEXT NOT NULL,
    occasion TEXT NOT NULL,
    item_key TEXT NOT NULL,
    liked INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
"""

CHALLENGE_THEME = "90s Retro"
CHALLENGE_DESCRIPTION = (
    "Style a look from clothes you own that feels 1990s."
)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        columns = {
            row[1] for row in conn.execute("PRAGMA table_info(clothing_items)")
        }
        if "image_path" not in columns:
            conn.execute(
                "ALTER TABLE clothing_items ADD COLUMN image_path TEXT NOT NULL DEFAULT ''"
            )
        if "brand" not in columns:
            conn.execute(
                "ALTER TABLE clothing_items ADD COLUMN brand TEXT NOT NULL DEFAULT ''"
            )
        conn.execute(
            """
            INSERT INTO challenges (theme, description)
            SELECT ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM challenges WHERE theme = ?)
            """,
            (CHALLENGE_THEME, CHALLENGE_DESCRIPTION, CHALLENGE_THEME),
        )


def challenge(conn: sqlite3.Connection) -> sqlite3.Row:
    row = conn.execute(
        "SELECT id, theme, description FROM challenges WHERE theme = ?",
        (CHALLENGE_THEME,),
    ).fetchone()
    if row is None:
        raise RuntimeError("The 90s Retro challenge is missing. Restart the app.")
    return row
