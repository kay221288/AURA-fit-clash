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
@import url('https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500;6..96,600;6..96,700&family=Outfit:wght@300;400;500&display=swap');

html, body, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {
  background: #F4EFE6;
  color: #111111;
}
html, body, [data-testid="stAppViewContainer"],
[data-testid="stMarkdown"] p, [data-testid="stWidgetLabel"] p,
label, input, textarea, button {
  font-family: Outfit, sans-serif;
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
  background: #F4EFE6 !important;
}
[data-testid="stExpandSidebarButton"] button,
[data-testid="stSidebarCollapseButton"] button {
  color: #161616;
}
[data-testid="stSidebarCollapseButton"] {
  visibility: visible !important;
}
[data-testid="stSidebar"] {
  background: #F4EFE6;
  border-right: 1px solid #111111;
}
[data-testid="stSidebar"] [data-testid="stSidebarContent"] {
  background: #F4EFE6;
}
.side-label {
  font-family: Outfit, sans-serif !important;
  letter-spacing: 0.32em !important;
  text-transform: uppercase;
  font-size: 0.68rem !important;
  color: #111111 !important;
  margin: 0 0 1.1rem !important;
}
[data-testid="stSidebar"] div.stButton > button {
  width: 100%;
  border-radius: 0;
  justify-content: flex-start;
  text-align: left;
  border-color: transparent;
  background: transparent;
  color: #111111;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  font-family: Outfit, sans-serif;
  font-size: 0.72rem;
}
[data-testid="stSidebar"] div.stButton > button p {
  text-align: left;
  width: 100%;
}
[data-testid="stSidebar"] div.stButton > button[kind="primary"] {
  background: #111111;
  color: #F4EFE6;
  border-color: #111111;
}
[data-testid="stSegmentedControl"] button,
[data-testid="stBaseButton-segmented_control"] {
  border-radius: 0 !important;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  font-family: Outfit, sans-serif;
}
[data-testid="stMainBlockContainer"] {
  max-width: 1120px;
  padding-top: 1.2rem;
  padding-bottom: 5rem;
}
.wordmark, .cover-name, .section-title, .rank {
  font-family: "Bodoni Moda", serif !important;
  font-weight: 500 !important;
  letter-spacing: -0.02em;
}
.issue, .kicker, .piece-meta, .look-meta, .tagline, .day-label {
  font-family: Outfit, sans-serif !important;
}
.issue {
  text-align: center;
  letter-spacing: 0.42em !important;
  text-transform: uppercase;
  font-size: 0.68rem !important;
  margin: 0 0 0.35rem !important;
}
.wordmark {
  font-size: clamp(4.8rem, 13vw, 8.4rem) !important;
  line-height: 0.78 !important;
  letter-spacing: 0.14em !important;
  text-align: center;
  margin: 0 !important;
  font-weight: 500 !important;
}
.mast-rule {
  height: 11px;
  background: #111111;
  margin: 0.7rem 0 1.5rem;
}
.tagline, .kicker {
  color: #111111 !important;
  letter-spacing: 0.28em !important;
  text-transform: uppercase;
  font-size: 0.72rem !important;
  margin: 0.2rem 0 0 !important;
}
.cover-name {
  font-size: clamp(3.4rem, 8vw, 6.2rem) !important;
  line-height: 0.82 !important;
  margin: 0.15rem 0 0.4rem !important;
}
.section-title {
  font-size: 2rem !important;
  line-height: 1 !important;
  margin: 0 0 0.85rem !important;
}
.piece-name, .look-title {
  font-family: Outfit, sans-serif !important;
  font-size: 1rem !important;
  font-weight: 500 !important;
  line-height: 1.25 !important;
  letter-spacing: 0 !important;
  text-transform: none !important;
  margin: 0.55rem 0 0 !important;
  min-height: 2.5rem;
}
.piece-meta, .look-meta, .kicker, .tagline, .issue, .day-label {
  font-family: Outfit, sans-serif !important;
}
.piece-meta, .look-meta {
  color: #3a342c !important;
  font-size: 0.68rem !important;
  letter-spacing: 0.18em !important;
  text-transform: uppercase !important;
  margin: 0.15rem 0 0.55rem !important;
  min-height: 1rem;
}
.section-rule {
  height: 1px;
  background: #111111;
  margin: 1.6rem 0 1.1rem;
}
.swatch {
  width: 100%;
  height: 148px;
  border-radius: 0;
  border: 1px solid rgba(0, 0, 0, 0.08);
}
.flatlay {
  background: transparent;
  border: none;
  border-top: 1px solid #111111;
  border-radius: 0;
  padding: 18px 0 8px;
  min-height: 180px;
}
.flatlay .swatch {
  width: 68%;
  height: 58px;
  margin: 8px auto 0;
  display: block;
  border-radius: 0;
}
.flatlay .swatch:first-of-type { margin-top: 14px; }
.rank {
  font-size: 2rem !important;
  line-height: 1 !important;
  margin: 0 0 0.4rem !important;
}
div.stButton > button {
  border-radius: 0;
  border: 1px solid #111111;
  font-weight: 400;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  font-family: Outfit, sans-serif;
  font-size: 0.72rem;
}
div.stButton > button[kind="primary"] {
  background: #111111;
  color: #F4EFE6;
}
div.stButton > button[kind="secondary"],
div.stButton > button[kind="tertiary"] {
  background: transparent;
  color: #111111;
}
[data-testid="stExpander"] {
  background: transparent;
  border: 1px solid #111111;
  border-radius: 0;
}
[data-testid="stAlert"] {
  background: transparent;
  border: 1px solid #111111;
  border-radius: 0;
  color: #111111;
}
[data-testid="stTextInput"] input,
[data-testid="stSelectbox"] div[data-baseweb="select"] > div,
[data-testid="stDateInput"] input,
[data-testid="stWidgetLabel"] p {
  background: transparent !important;
  border-radius: 0 !important;
  border-color: #111111 !important;
  font-family: Outfit, sans-serif !important;
}
[data-testid="stImage"] {
  background: transparent;
  border: none;
  border-radius: 0;
  padding: 0;
}
[data-testid="stImage"] img {
  object-fit: contain;
}
.ghost {
  width: 42px;
  height: 72px;
  margin: 8px auto 0;
  border-radius: 0;
  background: #ddd4c6;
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
  border-radius: 0;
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


def _heading(title: str, meta: str) -> str:
    lines = []
    if title:
        lines.append(f'<p class="piece-name">{html.escape(title)}</p>')
    if meta:
        lines.append(f'<p class="piece-meta">{html.escape(meta)}</p>')
    return "".join(lines)


def show_flatlay(items: list[dict], title: str, meta: str = "") -> None:
    photos = [item for item in items if image_file(item.get("image_path") or "")]
    if not photos:
        st.markdown(flatlay(items, title, meta), unsafe_allow_html=True)
        return
    heading = _heading(title, meta)
    if heading:
        st.markdown(heading, unsafe_allow_html=True)
    for item in items:
        path = image_file(item.get("image_path") or "")
        if path is not None:
            st.image(path, width="stretch")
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
    return f'<div class="flatlay">{_heading(title, meta)}{"".join(blocks)}</div>'
