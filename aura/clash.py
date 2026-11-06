"""One themed challenge: submit an outfit, vote, and rank the looks."""

import sqlite3

from aura.db import challenge, connect, now


def _owner(owner: str) -> str:
    owner = owner.strip()
    if not owner:
        raise ValueError("Enter your name first.")
    return owner.casefold()


def current_challenge() -> dict:
    with connect() as conn:
        row = challenge(conn)
    return dict(row)


def submit_outfit(owner: str, outfit_id: int) -> int:
    owner = _owner(owner)
    with connect() as conn:
        outfit = conn.execute(
            "SELECT id FROM outfits WHERE id = ? AND owner = ?",
            (outfit_id, owner),
        ).fetchone()
        if outfit is None:
            raise ValueError("Submit an outfit you built.")
        already = conn.execute(
            "SELECT 1 FROM entries WHERE outfit_id = ?",
            (outfit_id,),
        ).fetchone()
        if already is not None:
            raise ValueError("That outfit is already in the challenge.")
        theme = challenge(conn)
        cursor = conn.execute(
            """
            INSERT INTO entries (challenge_id, outfit_id, created_at)
            VALUES (?, ?, ?)
            """,
            (theme["id"], outfit_id, now()),
        )
        return int(cursor.lastrowid)


def cast_vote(entry_id: int, voter: str) -> None:
    voter = voter.strip()
    if not voter:
        raise ValueError("Enter a name to vote.")
    with connect() as conn:
        entry = conn.execute(
            "SELECT id FROM entries WHERE id = ?",
            (entry_id,),
        ).fetchone()
        if entry is None:
            raise ValueError("That entry is not in the challenge.")
        try:
            conn.execute(
                """
                INSERT INTO votes (entry_id, voter, created_at)
                VALUES (?, ?, ?)
                """,
                (entry_id, voter, now()),
            )
        except sqlite3.IntegrityError:
            raise ValueError("You already voted for this look.") from None


def ranking() -> list[dict]:
    with connect() as conn:
        theme = challenge(conn)
        entries = conn.execute(
            """
            SELECT e.id, e.outfit_id, o.name AS outfit_name, o.owner,
                   COUNT(v.id) AS votes
            FROM entries e
            JOIN outfits o ON o.id = e.outfit_id
            LEFT JOIN votes v ON v.entry_id = e.id
            WHERE e.challenge_id = ?
            GROUP BY e.id
            ORDER BY votes DESC, e.created_at ASC, e.id ASC
            """,
            (theme["id"],),
        ).fetchall()
        result = []
        for entry in entries:
            items = conn.execute(
                """
                SELECT c.name, c.category, c.color, c.image_path
                FROM outfit_items oi
                JOIN clothing_items c ON c.id = oi.clothing_item_id
                WHERE oi.outfit_id = ?
                ORDER BY c.category, c.name
                """,
                (entry["outfit_id"],),
            ).fetchall()
            result.append(
                {
                    "id": entry["id"],
                    "outfit_name": entry["outfit_name"],
                    "owner": entry["owner"],
                    "votes": entry["votes"],
                    "items": [dict(item) for item in items],
                }
            )
        return result
