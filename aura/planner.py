"""Calendar, trips, wishlist, inspiration, and suggestion feedback."""

from datetime import date, timedelta

from aura.db import connect, now
from aura.images import delete_cutout, save_png


def _owner(owner: str) -> str:
    owner = owner.strip()
    if not owner:
        raise ValueError("Enter your name first.")
    return owner.casefold()


def log_wear(owner: str, worn_on: str, outfit_id: int, occasion: str = "") -> int:
    owner = _owner(owner)
    with connect() as conn:
        outfit = conn.execute(
            "SELECT id FROM outfits WHERE id = ? AND owner = ?",
            (outfit_id, owner),
        ).fetchone()
        if outfit is None:
            raise ValueError("Log a look you saved.")
        cursor = conn.execute(
            """
            INSERT INTO wear_logs (owner, worn_on, outfit_id, occasion, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (owner, worn_on, outfit_id, occasion.strip(), now()),
        )
        return int(cursor.lastrowid)


def logs_between(owner: str, start: str, end: str) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT w.id, w.worn_on, w.occasion, w.outfit_id, o.name AS outfit_name
            FROM wear_logs w
            JOIN outfits o ON o.id = w.outfit_id
            WHERE w.owner = ? AND w.worn_on >= ? AND w.worn_on <= ?
            ORDER BY w.worn_on, w.id
            """,
            (owner, start, end),
        ).fetchall()
        result = []
        for row in rows:
            items = conn.execute(
                """
                SELECT c.id, c.name, c.category, c.color, c.image_path
                FROM outfit_items oi
                JOIN clothing_items c ON c.id = oi.clothing_item_id
                WHERE oi.outfit_id = ?
                ORDER BY c.category, c.name
                """,
                (row["outfit_id"],),
            ).fetchall()
            entry = dict(row)
            entry["items"] = [dict(item) for item in items]
            result.append(entry)
    return result


def add_wishlist(
    owner: str,
    name: str,
    category: str,
    note: str = "",
    image_png: bytes | None = None,
) -> int:
    owner = _owner(owner)
    name = name.strip()
    if not name:
        raise ValueError("Name the piece you want.")
    with connect() as conn:
        cursor = conn.execute(
            """
            INSERT INTO wishlist (owner, name, category, note, image_path, created_at)
            VALUES (?, ?, ?, ?, '', ?)
            """,
            (owner, name, category, note.strip(), now()),
        )
        item_id = int(cursor.lastrowid)
        if image_png:
            path = save_png("wishlist", image_png)
            conn.execute(
                "UPDATE wishlist SET image_path = ? WHERE id = ?",
                (path, item_id),
            )
        return item_id


def list_wishlist(owner: str) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT id, name, category, note, image_path
            FROM wishlist
            WHERE owner = ?
            ORDER BY created_at DESC, id DESC
            """,
            (owner,),
        ).fetchall()
    return [dict(row) for row in rows]


def delete_wishlist(owner: str, item_id: int) -> None:
    owner = _owner(owner)
    with connect() as conn:
        row = conn.execute(
            "SELECT image_path FROM wishlist WHERE id = ? AND owner = ?",
            (item_id, owner),
        ).fetchone()
        if row is None:
            raise ValueError("That wishlist piece is not yours.")
        image_path = row["image_path"]
        conn.execute("DELETE FROM wishlist WHERE id = ?", (item_id,))
    delete_cutout(image_path)


def add_trip(owner: str, name: str, destination: str, start: date, end: date) -> int:
    owner = _owner(owner)
    name = name.strip()
    destination = destination.strip()
    if not name or not destination:
        raise ValueError("Give the trip a name and a destination.")
    if end < start:
        raise ValueError("The trip has to end on or after the day it starts.")
    if (end - start).days > 21:
        raise ValueError("Plan up to three weeks at a time.")
    with connect() as conn:
        cursor = conn.execute(
            """
            INSERT INTO trips (owner, name, destination, start_date, end_date, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (owner, name, destination, start.isoformat(), end.isoformat(), now()),
        )
        trip_id = int(cursor.lastrowid)
        day = start
        while day <= end:
            conn.execute(
                "INSERT INTO trip_days (trip_id, day, outfit_id) VALUES (?, ?, NULL)",
                (trip_id, day.isoformat()),
            )
            day += timedelta(days=1)
        return trip_id


def list_trips(owner: str) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT id, name, destination, start_date, end_date
            FROM trips
            WHERE owner = ?
            ORDER BY start_date DESC, id DESC
            """,
            (owner,),
        ).fetchall()
    return [dict(row) for row in rows]


def trip_days(owner: str, trip_id: int) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        trip = conn.execute(
            "SELECT id FROM trips WHERE id = ? AND owner = ?",
            (trip_id, owner),
        ).fetchone()
        if trip is None:
            raise ValueError("That trip is not yours.")
        rows = conn.execute(
            """
            SELECT d.day, d.outfit_id, o.name AS outfit_name
            FROM trip_days d
            LEFT JOIN outfits o ON o.id = d.outfit_id
            WHERE d.trip_id = ?
            ORDER BY d.day
            """,
            (trip_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def assign_trip_day(owner: str, trip_id: int, day: str, outfit_id: int | None) -> None:
    owner = _owner(owner)
    with connect() as conn:
        trip = conn.execute(
            "SELECT id FROM trips WHERE id = ? AND owner = ?",
            (trip_id, owner),
        ).fetchone()
        if trip is None:
            raise ValueError("That trip is not yours.")
        if outfit_id is not None:
            outfit = conn.execute(
                "SELECT id FROM outfits WHERE id = ? AND owner = ?",
                (outfit_id, owner),
            ).fetchone()
            if outfit is None:
                raise ValueError("Pack a look you saved.")
        conn.execute(
            """
            UPDATE trip_days SET outfit_id = ?
            WHERE trip_id = ? AND day = ?
            """,
            (outfit_id, trip_id, day),
        )


def add_inspiration(
    owner: str,
    title: str,
    note: str = "",
    image_png: bytes | None = None,
) -> int:
    owner = _owner(owner)
    title = title.strip()
    if not title:
        raise ValueError("Give the inspiration a title.")
    with connect() as conn:
        cursor = conn.execute(
            """
            INSERT INTO inspiration (owner, title, note, image_path, created_at)
            VALUES (?, ?, ?, '', ?)
            """,
            (owner, title, note.strip(), now()),
        )
        item_id = int(cursor.lastrowid)
        if image_png:
            path = save_png("inspiration", image_png)
            conn.execute(
                "UPDATE inspiration SET image_path = ? WHERE id = ?",
                (path, item_id),
            )
        return item_id


def list_inspiration(owner: str) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT id, title, note, image_path
            FROM inspiration
            WHERE owner = ?
            ORDER BY created_at DESC, id DESC
            """,
            (owner,),
        ).fetchall()
    return [dict(row) for row in rows]


def delete_inspiration(owner: str, item_id: int) -> None:
    owner = _owner(owner)
    with connect() as conn:
        row = conn.execute(
            "SELECT image_path FROM inspiration WHERE id = ? AND owner = ?",
            (item_id, owner),
        ).fetchone()
        if row is None:
            raise ValueError("That inspiration is not yours.")
        image_path = row["image_path"]
        conn.execute("DELETE FROM inspiration WHERE id = ?", (item_id,))
    delete_cutout(image_path)


def remember_feedback(owner: str, occasion: str, items: list[dict], liked: bool, reason: str = "") -> None:
    owner = _owner(owner)
    from aura.suggest import item_key

    with connect() as conn:
        conn.execute(
            """
            INSERT INTO suggestion_feedback
                (owner, occasion, item_key, liked, reason, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (owner, occasion, item_key(items), int(liked), reason.strip(), now()),
        )


def rejected_keys(owner: str) -> set[str]:
    owner = _owner(owner)
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT item_key FROM suggestion_feedback
            WHERE owner = ? AND liked = 0
            """,
            (owner,),
        ).fetchall()
    return {row["item_key"] for row in rows}
