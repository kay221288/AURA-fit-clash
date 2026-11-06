"""Visual language for the closet: monochrome chrome, color only on the clothes."""

import base64
import hashlib
import html

import streamlit as st

from aura.images import image_file

NAMED_COLORS = {
    "black": "#1a1a1a",
    "white": "#f4f4f2",
    "ivory": "#f3efe4",
    "cream": "#f0e6d4",
    "beige": "#d9c7aa",
    "tan": "#c4a574",
    "khaki": "#b7a56b",
    "brown": "#6d4c36",
    "camel": "#c19a6b",
    "red": "#b23a3a",
    "burgundy": "#6e2430",
    "pink": "#e7b7c2",
    "orange": "#e07a3d",
    "yellow": "#e2c15a",
    "gold": "#c6a15b",
    "green": "#3f6b4e",
    "olive": "#6d7043",
    "sage": "#a3b18a",
    "blue": "#3d5a80",
    "navy": "#1d3557",
    "denim": "#4a628a",
    "purple": "#6d4c7d",
    "grey": "#9a958e",
    "gray": "#9a958e",
    "silver": "#c5c1bb",
}

CSS = """
<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:opsz,wght@6..72,500;6..72,600&display=swap');

html, body, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {
  background: #F6F4F1;
}
footer, [data-testid="stDecoration"], #MainMenu {
  display: none;
}
[data-testid="stToolbar"] {
  background: transparent;
}
[data-testid="stHeader"] {
  background: transparent !important;
  height: 0 !important;
  min-height: 0 !important;
}
[data-testid="stHeader"]:has([data-testid="stExpandSidebarButton"]) {
  height: 3.25rem !important;
  min-height: 3.25rem !important;
  background: #F6F4F1 !important;
}
[data-testid="stExpandSidebarButton"] button,
[data-testid="stSidebarCollapseButton"] button {
  color: #161616;
}
[data-testid="stSidebarCollapseButton"] {
  visibility: visible !important;
}
[data-testid="stSidebar"] {
  background: #F6F4F1;
  border-right: 1px solid #e7e2db;
}
[data-testid="stSidebar"] [data-testid="stSidebarContent"] {
  background: #F6F4F1;
}
.side-label {
  font-family: Newsreader, Georgia, serif !important;
  letter-spacing: 0.18em !important;
  text-transform: uppercase;
  font-size: 0.78rem !important;
  color: #6f6a64 !important;
  margin: 0 0 0.75rem !important;
}
[data-testid="stSidebar"] div.stButton > button {
  width: 100%;
  border-radius: 12px;
  justify-content: flex-start;
  text-align: left;
  border-color: transparent;
  background: transparent;
  color: #161616;
}
[data-testid="stSidebar"] div.stButton > button p {
  text-align: left;
  width: 100%;
}
[data-testid="stSidebar"] div.stButton > button[kind="primary"] {
  background: #161616;
  color: #fff;
  border-color: #161616;
}
[data-testid="stMainBlockContainer"] {
  max-width: 1040px;
  padding-top: 2.4rem;
  padding-bottom: 4rem;
}
h1, h2, h3, .wordmark, .look-title, .piece-name {
  font-family: Newsreader, Georgia, serif !important;
  letter-spacing: -0.03em;
}
.wordmark {
  font-size: 2.75rem !important;
  line-height: 0.9 !important;
  letter-spacing: 0.22em !important;
  margin: 0 !important;
}
.tagline {
  color: #6f6a64 !important;
  margin: 0.45rem 0 0 !important;
  font-size: 0.95rem !important;
}
.piece-name, .look-title {
  font-size: 1.35rem !important;
  margin: 0.75rem 0 0 !important;
}
.piece-meta, .look-meta {
  color: #7a746c !important;
  font-size: 0.72rem !important;
  letter-spacing: 0.12em !important;
  text-transform: uppercase !important;
  margin: 0.2rem 0 0.2rem !important;
}
.swatch {
  width: 100%;
  height: 148px;
  border-radius: 16px;
  border: 1px solid rgba(0, 0, 0, 0.06);
}
.flatlay {
  background: #fff;
  border: 1px solid #e7e2db;
  border-radius: 20px;
  padding: 22px 22px 16px;
  min-height: 220px;
}
.flatlay .swatch {
  width: 68%;
  height: 58px;
  margin: 8px auto 0;
  display: block;
  border-radius: 12px;
}
.flatlay .swatch:first-of-type { margin-top: 14px; }
.rank {
  font-family: Newsreader, Georgia, serif;
  font-size: 1.7rem !important;
  margin: 0 !important;
}
div.stButton > button {
  border-radius: 999px;
  border: 1px solid #161616;
  font-weight: 500;
}
div.stButton > button[kind="primary"] {
  background: #161616;
  color: #fff;
}
div.stButton > button[kind="secondary"],
div.stButton > button[kind="tertiary"] {
  background: transparent;
  color: #161616;
}
[data-testid="stExpander"] {
  background: #fff;
  border: 1px solid #e7e2db;
  border-radius: 16px;
}
[data-testid="stAlert"] {
  background: #fff;
  border: 1px solid #e7e2db;
  color: #161616;
}
[data-testid="stImage"] {
  background: #fff;
  border: 1px solid #e7e2db;
  border-radius: 16px;
  padding: 10px;
}
[data-testid="stImage"] img {
  object-fit: contain;
}
.ghost {
  width: 42px;
  height: 72px;
  margin: 8px auto 0;
  border-radius: 21px 21px 10px 10px;
  background: #e3dfd8;
}
.day-label {
  color: #7a746c !important;
  font-size: 0.72rem !important;
  letter-spacing: 0.12em !important;
  text-transform: uppercase !important;
  text-align: center;
  margin: 0.2rem 0 0.2rem !important;
}
.day-look {
  width: 72px;
  margin: 8px auto 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.day-look img {
  width: 64px;
  height: 72px;
  object-fit: contain;
}
.day-look .chip {
  width: 56px;
  height: 64px;
  border-radius: 14px;
}
[data-testid="stHorizontalBlock"] [data-testid="stColumn"] {
  min-width: 0;
}
</style>
"""


def inject() -> None:
    st.markdown(CSS, unsafe_allow_html=True)


def swatch_color(color: str) -> str:
    key = color.strip().lower()
    if not key:
        return "#E6E1DA"
    if key in NAMED_COLORS:
        return NAMED_COLORS[key]
    hue = int(hashlib.md5(key.encode()).hexdigest()[:2], 16) * 360 // 255
    return f"hsl({hue} 24% 58%)"


def day_look(items: list[dict]) -> str:
    pieces = []
    for item in items[:4]:
        label = html.escape(item.get("name") or "Piece")
        path = image_file(item.get("image_path") or "")
        if path is not None:
            encoded = base64.b64encode(path.read_bytes()).decode()
            pieces.append(f'<img src="data:image/png;base64,{encoded}" alt="{label}">')
            continue
        color = swatch_color(item.get("color") or "")
        pieces.append(f'<div class="chip" style="background:{color}" title="{label}"></div>')
    if not pieces:
        return '<div class="ghost"></div>'
    return f'<div class="day-look">{"".join(pieces)}</div>'


def show_piece(item: dict) -> None:
    path = image_file(item.get("image_path") or "")
    if path is not None:
        st.image(path, width="stretch")
        st.markdown(_caption(item), unsafe_allow_html=True)
        return
    st.markdown(piece(item), unsafe_allow_html=True)


def show_flatlay(items: list[dict], title: str, meta: str = "") -> None:
    photos = [item for item in items if image_file(item.get("image_path") or "")]
    if not photos:
        st.markdown(flatlay(items, title, meta), unsafe_allow_html=True)
        return
    st.markdown(
        f'<p class="look-title">{html.escape(title)}</p>'
        f'<p class="look-meta">{html.escape(meta)}</p>',
        unsafe_allow_html=True,
    )
    for item in items:
        path = image_file(item.get("image_path") or "")
        if path is not None:
            st.image(path, width=220)
        else:
            color = swatch_color(item.get("color") or "")
            label = html.escape(item["name"])
            st.markdown(
                f'<div class="swatch" style="background:{color}" title="{label}"></div>',
                unsafe_allow_html=True,
            )


def _caption(item: dict) -> str:
    name = html.escape(item.get("name") or item.get("title") or "")
    brand = (item.get("brand") or "").strip()
    category = item.get("category") or ""
    worn = item.get("times_worn") or 0
    detail = brand or category
    if worn:
        detail = f"{detail} · {worn} worn" if detail else f"{worn} worn"
    return (
        f'<p class="piece-name">{name}</p>'
        f'<p class="piece-meta">{html.escape(detail)}</p>'
    )


def piece(item: dict) -> str:
    color = swatch_color(item.get("color") or "")
    return (
        '<div class="piece">'
        f'<div class="swatch" style="background:{color}"></div>'
        f"{_caption(item)}"
        "</div>"
    )


def flatlay(items: list[dict], title: str, meta: str = "") -> str:
    blocks = []
    for item in items:
        color = swatch_color(item.get("color") or "")
        label = html.escape(item["name"])
        blocks.append(
            f'<div class="swatch" style="background:{color}" title="{label}"></div>'
        )
    if not blocks:
        blocks.append('<p class="piece-meta">Nothing selected</p>')
    return (
        '<div class="flatlay">'
        f'<p class="look-title">{html.escape(title)}</p>'
        f'<p class="look-meta">{html.escape(meta)}</p>'
        f'{"".join(blocks)}'
        "</div>"
    )
