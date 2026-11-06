"""Personal wardrobe: clothes a player actually owns."""

from aura.db import connect, now
from aura.images import delete_cutout, save_cutout

CATEGORIES = ("Top", "Bottom", "Dress", "Outerwear", "Shoes", "Accessory")


def _owner(owner: str) -> str:
    owner = owner.strip()
    if not owner:
        raise ValueError("Enter your name first.")
    return owner.casefold()


def add_item(
    owner: str,
    name: str,
    category: str,
    color: str = "",
    image_png: bytes | None = None,
    brand: str = "",
) -> int:
    owner = _owner(owner)
    name = name.strip()
    color = color.strip()
    brand = brand.strip()
    if not name:
        raise ValueError("Give the item a name.")
    if category not in CATEGORIES:
        raise ValueError("Pick a category.")
    with connect() as conn:
        cursor = conn.execute(
            """
            INSERT INTO clothing_items
                (owner, name, category, color, brand, image_path, created_at)
            VALUES (?, ?, ?, ?, ?, '', ?)
            """,
            (owner, name, category, color, brand, now()),
        )
        item_id = int(cursor.lastrowid)
        if image_png:
            conn.execute(
                "UPDATE clothing_items SET image_path = ? WHERE id = ?",
                (save_cutout(item_id, image_png), item_id),
            )
        return item_id


def list_items(owner: str, order: str = "newest") -> list[dict]:
    owner = _owner(owner)
    ordering = {
        "newest": "c.created_at DESC, c.id DESC",
        "most worn": "times_worn DESC, c.name",
        "least worn": "times_worn ASC, c.name",
    }.get(order, "created_at DESC, id DESC")
    with connect() as conn:
        rows = conn.execute(
            f"""
            SELECT c.id, c.name, c.category, c.color, c.brand, c.image_path,
                   c.created_at, COUNT(w.id) AS times_worn
            FROM clothing_items c
            LEFT JOIN outfit_items oi ON oi.clothing_item_id = c.id
            LEFT JOIN wear_logs w ON w.outfit_id = oi.outfit_id AND w.owner = c.owner
            WHERE c.owner = ?
            GROUP BY c.id
            ORDER BY {ordering}
            """,
            (owner,),
        ).fetchall()
    return [dict(row) for row in rows]


def delete_item(owner: str, item_id: int) -> None:
    owner = _owner(owner)
    with connect() as conn:
        item = conn.execute(
            "SELECT id, image_path FROM clothing_items WHERE id = ? AND owner = ?",
            (item_id, owner),
        ).fetchone()
        if item is None:
            raise ValueError("That item is not in your wardrobe.")
        used = conn.execute(
            "SELECT 1 FROM outfit_items WHERE clothing_item_id = ?",
            (item_id,),
        ).fetchone()
        if used is not None:
            raise ValueError("Remove this piece from your outfits before deleting it.")
        image_path = item["image_path"]
        conn.execute("DELETE FROM clothing_items WHERE id = ?", (item_id,))
    delete_cutout(image_path)
