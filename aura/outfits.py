"""Outfits built only from the owner's wardrobe."""

from aura.db import connect, now


def _owner(owner: str) -> str:
    owner = owner.strip()
    if not owner:
        raise ValueError("Enter your name first.")
    return owner.casefold()


def create_outfit(owner: str, name: str, item_ids: list[int]) -> int:
    owner = _owner(owner)
    name = name.strip()
    if not name:
        raise ValueError("Give the outfit a name.")
    unique_ids = list(dict.fromkeys(item_ids))
    if not unique_ids:
        raise ValueError("Pick at least one item from your wardrobe.")

    placeholders = ",".join("?" for _ in unique_ids)
    with connect() as conn:
        rows = conn.execute(
            f"""
            SELECT id FROM clothing_items
            WHERE owner = ? AND id IN ({placeholders})
            """,
            (owner, *unique_ids),
        ).fetchall()
        if len(rows) != len(unique_ids):
            raise ValueError("Outfits can only use clothes in your wardrobe.")
        cursor = conn.execute(
            """
            INSERT INTO outfits (owner, name, created_at)
            VALUES (?, ?, ?)
            """,
            (owner, name, now()),
        )
        outfit_id = int(cursor.lastrowid)
        conn.executemany(
            "INSERT INTO outfit_items (outfit_id, clothing_item_id) VALUES (?, ?)",
            [(outfit_id, item_id) for item_id in unique_ids],
        )
        return outfit_id


def list_outfits(owner: str) -> list[dict]:
    owner = _owner(owner)
    with connect() as conn:
        outfits = conn.execute(
            """
            SELECT id, name
            FROM outfits
            WHERE owner = ?
            ORDER BY created_at, id
            """,
            (owner,),
        ).fetchall()
        result = []
        for outfit in outfits:
            items = conn.execute(
                """
                SELECT c.id, c.name, c.category, c.color, c.image_path
                FROM outfit_items oi
                JOIN clothing_items c ON c.id = oi.clothing_item_id
                WHERE oi.outfit_id = ?
                ORDER BY c.category, c.name
                """,
                (outfit["id"],),
            ).fetchall()
            submitted = conn.execute(
                "SELECT 1 FROM entries WHERE outfit_id = ?",
                (outfit["id"],),
            ).fetchone()
            result.append(
                {
                    "id": outfit["id"],
                    "name": outfit["name"],
                    "items": [dict(item) for item in items],
                    "submitted": submitted is not None,
                }
            )
        return result


def delete_outfit(owner: str, outfit_id: int) -> None:
    owner = _owner(owner)
    with connect() as conn:
        outfit = conn.execute(
            "SELECT id FROM outfits WHERE id = ? AND owner = ?",
            (outfit_id, owner),
        ).fetchone()
        if outfit is None:
            raise ValueError("That outfit is not yours.")
        submitted = conn.execute(
            "SELECT 1 FROM entries WHERE outfit_id = ?",
            (outfit_id,),
        ).fetchone()
        if submitted is not None:
            raise ValueError("This outfit is in the challenge, so it stays up for voting.")
        conn.execute("DELETE FROM outfits WHERE id = ?", (outfit_id,))
