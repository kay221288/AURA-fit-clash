"""AURA: Fit Clash. Run with `streamlit run app.py`."""

import html
import importlib
from datetime import date, datetime, timedelta

import streamlit as st

import aura.planner as aura_planner
import aura.theme as aura_theme

importlib.reload(aura_planner)
importlib.reload(aura_theme)

from aura.clash import cast_vote, current_challenge, ranking, submit_outfit
from aura.db import init_db
from aura.images import as_png, cut_out
from aura.outfits import create_outfit, delete_outfit, list_outfits
add_inspiration = aura_planner.add_inspiration
add_trip = aura_planner.add_trip
add_wishlist = aura_planner.add_wishlist
assign_trip_day = aura_planner.assign_trip_day
delete_inspiration = aura_planner.delete_inspiration
delete_wishlist = aura_planner.delete_wishlist
list_inspiration = aura_planner.list_inspiration
list_trips = aura_planner.list_trips
list_wishlist = aura_planner.list_wishlist
log_wear = aura_planner.log_wear
logs_between = aura_planner.logs_between
rejected_keys = aura_planner.rejected_keys
remember_feedback = aura_planner.remember_feedback
trip_days = aura_planner.trip_days
from aura.suggest import OCCASIONS, ask, suggest
inject = aura_theme.inject
show_flatlay = aura_theme.show_flatlay
show_piece = aura_theme.show_piece
day_look = aura_theme.day_look
from aura.wardrobe import CATEGORIES, add_item, delete_item, list_items
from aura.weather import current_weather

MAIN_PAGES = ["Today", "Outfits"]
SIDE_PAGES = ["Closet", "Calendar", "Trips", "Inspo", "Wishlist", "Fit Clash"]

init_db()
st.set_page_config(
    page_title="AURA",
    page_icon="✦",
    layout="wide",
    initial_sidebar_state="collapsed",
)
inject()

st.markdown('<p class="issue">The daily issue</p>', unsafe_allow_html=True)
st.markdown('<p class="wordmark">AURA</p>', unsafe_allow_html=True)
st.markdown('<div class="mast-rule"></div>', unsafe_allow_html=True)
_, name_col = st.columns([3, 1])
with name_col:
    player = st.text_input("Your name", placeholder="Your name", label_visibility="collapsed")

if not player.strip():
    st.markdown(
        '<p class="kicker">Add your name to open the issue</p>',
        unsafe_allow_html=True,
    )
    st.components.v1.html(
        """
        <script>
        const storage = window.parent.localStorage;
        for (const key of Object.keys(storage)) {
          if (key.startsWith("stSidebarCollapsed")) storage.setItem(key, "true");
        }
        storage.setItem("stSidebarCollapsed-", "true");
        </script>
        """,
        height=0,
        width=0,
    )
    st.stop()

if "page" not in st.session_state:
    st.session_state.page = "Today"

pending = st.session_state.pop("pending_page", None)
main_nav = st.session_state.get("main_nav")
if pending:
    st.session_state.page = pending
    st.session_state.main_nav = pending if pending in MAIN_PAGES else None
elif main_nav in MAIN_PAGES and main_nav != st.session_state.page:
    st.session_state.page = main_nav
elif st.session_state.page in SIDE_PAGES:
    st.session_state.main_nav = None
elif st.session_state.page in MAIN_PAGES:
    st.session_state.main_nav = st.session_state.page

with st.sidebar:
    st.markdown('<p class="side-label">Contents</p>', unsafe_allow_html=True)
    for name in SIDE_PAGES:
        selected = st.session_state.page == name
        if st.button(
            name,
            key=f"side_{name}",
            type="primary" if selected else "secondary",
            width="stretch",
        ):
            st.session_state.page = name
            st.session_state.main_nav = None
            st.rerun()

page = st.segmented_control(
    "Go to",
    MAIN_PAGES,
    selection_mode="single",
    label_visibility="collapsed",
    key="main_nav",
    wrap=True,
)
page = st.session_state.page


def try_action(action) -> bool:
    try:
        action()
    except ValueError as error:
        st.error(str(error))
        return False
    return True


def _greeting(name: str) -> str:
    hour = datetime.now().hour
    if hour < 12:
        hello = "Good morning"
    elif hour < 17:
        hello = "Good afternoon"
    else:
        hello = "Good evening"
    return f"{hello}, {name.strip()}"


def _week_start(day: date) -> date:
    return day - timedelta(days=(day.weekday() + 1) % 7)


def today_page() -> None:
    items = list_items(player)
    outfits = list_outfits(player)
    today = date.today()
    hello = _greeting(player)
    lead, _, reader = hello.partition(", ")
    left, right = st.columns([2, 1])
    with left:
        st.markdown(
            f'<p class="kicker">{html.escape(lead)}</p>'
            f'<p class="cover-name">{html.escape(reader or player.strip())}</p>',
            unsafe_allow_html=True,
        )
    with right:
        city = st.text_input("City", placeholder="City for weather", key="weather_city")
    report = current_weather(city) if city.strip() else None
    cold = False
    if report:
        cold = report["temp"] < 20
        st.markdown(
            f'<p class="tagline">{report["temp"]}° in {report["city"]} · '
            f'H:{report["high"]}° L:{report["low"]}°</p>',
            unsafe_allow_html=True,
        )

    start = _week_start(today)
    days = [start + timedelta(days=offset) for offset in range(7)]
    logged = {
        row["worn_on"]: row
        for row in logs_between(player, days[0].isoformat(), days[-1].isoformat())
    }
    columns = st.columns(7)
    for column, day in zip(columns, days):
        with column:
            st.markdown(
                f'<p class="day-label">{day:%a} {day.day}</p>',
                unsafe_allow_html=True,
            )
            if day.isoformat() in logged:
                st.markdown(
                    day_look(logged[day.isoformat()]["items"]),
                    unsafe_allow_html=True,
                )
            else:
                st.markdown('<div class="ghost"></div>', unsafe_allow_html=True)

    st.markdown(
        '<p class="kicker">Cover story</p><p class="section-title">Today\'s look</p>',
        unsafe_allow_html=True,
    )
    occasion = st.pills(
        "Occasion",
        OCCASIONS,
        default="Casual",
        selection_mode="single",
        key="today_occasion",
    ) or "Casual"
    question = st.text_input(
        "Ask for a look",
        placeholder="dinner party with black shoes",
        key="ask_look",
    )
    rejected = rejected_keys(player)
    if question.strip():
        answer = ask(items, question, cold=cold, rejected=rejected)
        suggestion = answer["items"]
        occasion = answer["occasion"]
        if answer["note"]:
            st.markdown(f'<p class="tagline">{answer["note"]}</p>', unsafe_allow_html=True)
    else:
        suggestion = suggest(items, occasion, cold=cold, rejected=rejected)

    if not suggestion:
        st.markdown(
            '<p class="tagline">Add a few pieces to your closet and a look will show up here.</p>',
            unsafe_allow_html=True,
        )
    else:
        show_flatlay(suggestion, occasion, "From your closet")
        save_col, skip_col = st.columns(2)
        with save_col:
            if st.button("Save this look", type="primary"):
                ids = [item["id"] for item in suggestion]

                def save() -> None:
                    outfit_id = create_outfit(player, f"{occasion} look", ids)
                    log_wear(player, today.isoformat(), outfit_id, occasion)
                    remember_feedback(player, occasion, suggestion, True)

                if try_action(save):
                    st.rerun()
        with skip_col:
            reason = st.text_input("Why not", placeholder="Too formal", key="skip_reason")
            if st.button("Not for me", type="secondary"):
                remember_feedback(player, occasion, suggestion, False, reason)
                st.rerun()

    if outfits:
        st.markdown('<p class="piece-meta">Dressing room</p>', unsafe_allow_html=True)
        labels = {outfit["id"]: outfit["name"] for outfit in outfits}
        chosen = st.selectbox(
            "Try on a saved look",
            options=list(labels),
            format_func=lambda outfit_id: labels[outfit_id],
        )
        match = next(outfit for outfit in outfits if outfit["id"] == chosen)
        show_flatlay(match["items"], match["name"], "On you, from clothes you own")


def calendar_page() -> None:
    outfits = list_outfits(player)
    today = date.today()
    month_start = today.replace(day=1)
    if today.month == 12:
        month_end = date(today.year + 1, 1, 1) - timedelta(days=1)
    else:
        month_end = date(today.year, today.month + 1, 1) - timedelta(days=1)
    st.markdown('<p class="section-title">Calendar</p>', unsafe_allow_html=True)
    if not outfits:
        st.markdown(
            '<p class="tagline">Save a look before you log what you wore.</p>',
            unsafe_allow_html=True,
        )
    else:
        worn_on = st.date_input("Day", value=today)
        labels = {outfit["id"]: outfit["name"] for outfit in outfits}
        outfit_id = st.selectbox(
            "Look you wore",
            options=list(labels),
            format_func=lambda item_id: labels[item_id],
        )
        occasion = st.selectbox("Occasion", OCCASIONS)
        if st.button("Log this day", type="primary"):
            if try_action(
                lambda: log_wear(player, worn_on.isoformat(), int(outfit_id), occasion)
            ):
                st.rerun()
    rows = logs_between(player, month_start.isoformat(), month_end.isoformat())
    if not rows:
        st.markdown('<p class="tagline">Nothing logged this month.</p>', unsafe_allow_html=True)
        return
    for row in rows:
        picture, text = st.columns([1, 4], vertical_alignment="center")
        with picture:
            st.markdown(day_look(row["items"]), unsafe_allow_html=True)
        with text:
            st.markdown(
                f'<p class="piece-name">{row["worn_on"]} · {row["outfit_name"]}</p>'
                f'<p class="piece-meta">{row["occasion"] or "Logged"}</p>',
                unsafe_allow_html=True,
            )


def trips_page() -> None:
    st.markdown('<p class="section-title">Trips</p>', unsafe_allow_html=True)
    with st.expander("Plan a trip"):
        name = st.text_input("Trip name", placeholder="Weekend away", key="trip_name")
        destination = st.text_input("Destination", placeholder="Bandung", key="trip_destination")
        start = st.date_input("Starts", key="trip_start")
        end = st.date_input("Ends", key="trip_end")
        if st.button("Create trip", type="primary"):
            if try_action(lambda: add_trip(player, name, destination, start, end)):
                st.rerun()
    trips = list_trips(player)
    outfits = list_outfits(player)
    if not trips:
        st.markdown('<p class="tagline">No trips yet.</p>', unsafe_allow_html=True)
        return
    labels = {outfit["id"]: outfit["name"] for outfit in outfits}
    for trip in trips:
        st.markdown(
            f'<p class="piece-name">{trip["name"]}</p>'
            f'<p class="piece-meta">{trip["destination"]} · {trip["start_date"]} to {trip["end_date"]}</p>',
            unsafe_allow_html=True,
        )
        if not labels:
            st.markdown(
                '<p class="tagline">Save a look, then pack it for a day.</p>',
                unsafe_allow_html=True,
            )
            continue
        for day in trip_days(player, trip["id"]):
            options = [0, *labels]
            current = day["outfit_id"] if day["outfit_id"] in labels else 0
            choice = st.selectbox(
                day["day"],
                options=options,
                index=options.index(current),
                format_func=lambda outfit_id: "No look yet" if outfit_id == 0 else labels[outfit_id],
                key=f"trip-{trip['id']}-{day['day']}",
            )
            packed = None if choice == 0 else int(choice)
            if packed != day["outfit_id"] and st.button(
                "Pack this",
                key=f"pack-{trip['id']}-{day['day']}",
            ):
                if try_action(lambda: assign_trip_day(player, trip["id"], day["day"], packed)):
                    st.rerun()


def inspo_page() -> None:
    st.markdown('<p class="section-title">Inspiration</p>', unsafe_allow_html=True)
    title = st.text_input("Title", placeholder="Linen and loafers", key="inspo_title")
    note = st.text_input("Note", placeholder="Wear this when it is hot", key="inspo_note")
    photo = st.file_uploader(
        "Reference photo",
        type=["png", "jpg", "jpeg", "webp"],
        key="inspo_photo",
    )
    if st.button("Save inspiration", type="primary"):
        png = as_png(photo.getvalue()) if photo is not None else None
        if try_action(lambda: add_inspiration(player, title, note, png)):
            st.rerun()
    posts = list_inspiration(player)
    if not posts:
        st.markdown('<p class="tagline">Save looks you want to recreate.</p>', unsafe_allow_html=True)
        return
    for start in range(0, len(posts), 2):
        columns = st.columns(2)
        for column, post in zip(columns, posts[start : start + 2]):
            with column:
                show_piece({"name": post["title"], "category": post["note"], "image_path": post["image_path"]})
                if st.button("Remove", key=f"inspo-{post['id']}", type="tertiary"):
                    if try_action(lambda item_id=post["id"]: delete_inspiration(player, item_id)):
                        st.rerun()


def wishlist_page() -> None:
    st.markdown('<p class="section-title">Wishlist</p>', unsafe_allow_html=True)
    st.markdown(
        '<p class="tagline">Pieces you do not own yet. Photos are cut out the same way as closet items.</p>',
        unsafe_allow_html=True,
    )
    name = st.text_input("Piece", placeholder="Black loafers", key="wish_name")
    category = st.selectbox("Category", CATEGORIES, key="wish_category")
    note = st.text_input("Note", placeholder="For interviews", key="wish_note")
    photo = st.file_uploader(
        "Photo",
        type=["png", "jpg", "jpeg", "webp"],
        key="wish_photo",
    )
    if st.button("Add to wishlist", type="primary"):
        def save() -> None:
            png = cut_out(photo.getvalue()) if photo is not None else None
            add_wishlist(player, name, category, note, png)

        if try_action(save):
            st.rerun()
    wishes = list_wishlist(player)
    if not wishes:
        return
    for start in range(0, len(wishes), 3):
        columns = st.columns(3)
        for column, wish in zip(columns, wishes[start : start + 3]):
            with column:
                show_piece(
                    {
                        "name": wish["name"],
                        "category": wish["category"],
                        "brand": wish["note"],
                        "image_path": wish["image_path"],
                    }
                )
                if st.button("Remove", key=f"wish-{wish['id']}", type="tertiary"):
                    if try_action(lambda item_id=wish["id"]: delete_wishlist(player, item_id)):
                        st.rerun()


def closet_page() -> None:
    if st.session_state.pop("reset_piece_form", False):
        st.session_state.uploader_key = st.session_state.get("uploader_key", 0) + 1
        st.session_state.piece_name = ""
        st.session_state.piece_brand = ""
        st.session_state.piece_color = ""
        st.session_state.pop("cutout_png", None)
        st.session_state.pop("cutout_sig", None)

    controls, sort_col = st.columns([3, 1])
    with controls:
        if st.button("+ Add to Closet", type="primary"):
            st.session_state.show_add = not st.session_state.get("show_add", False)
    with sort_col:
        order = st.selectbox(
            "Sort",
            ["newest", "most worn", "least worn"],
            format_func=lambda value: value.title(),
            label_visibility="collapsed",
        )
    items = list_items(player, order)
    category = st.pills(
        "Category",
        ["All", *CATEGORIES],
        default="All",
        selection_mode="single",
        label_visibility="collapsed",
        key="closet_filter",
    )
    search = st.text_input("Search", placeholder="Search your closet", label_visibility="collapsed")
    if st.session_state.get("show_add") or not items:
        photo = st.file_uploader(
            "Photo",
            type=["png", "jpg", "jpeg", "webp"],
            key=f"piece_photo_{st.session_state.setdefault('uploader_key', 0)}",
            help="The background is removed, then the picture is cropped to the garment.",
        )
        cutout_png = None
        if photo is not None:
            signature = f"{photo.name}:{photo.size}"
            if st.session_state.get("cutout_sig") != signature:
                with st.spinner("Removing the background..."):
                    try:
                        st.session_state.cutout_png = cut_out(photo.getvalue())
                        st.session_state.cutout_sig = signature
                    except ValueError as error:
                        st.session_state.cutout_png = None
                        st.session_state.cutout_sig = signature
                        st.error(str(error))
            cutout_png = st.session_state.get("cutout_png")
            if cutout_png:
                st.image(cutout_png, caption="Background removed", width=240)
        name = st.text_input("Item name", placeholder="Plaid flannel", key="piece_name")
        brand = st.text_input("Brand", placeholder="Optional", key="piece_brand")
        chosen_category = st.selectbox("Category", CATEGORIES, key="piece_category")
        color = st.text_input("Color", placeholder="Navy", key="piece_color")
        if st.button("Add to closet", type="primary"):
            png = cutout_png

            def save() -> None:
                add_item(player, name, chosen_category, color, png, brand)

            if try_action(save):
                st.session_state.reset_piece_form = True
                st.rerun()

    visible = items if category in (None, "All") else [
        item for item in items if item["category"] == category
    ]
    if search.strip():
        words = search.lower().split()
        visible = [
            item
            for item in visible
            if all(
                word
                in " ".join(
                    [
                        item["name"],
                        item["category"],
                        item.get("color") or "",
                        item.get("brand") or "",
                    ]
                ).lower()
                for word in words
            )
        ]
    count = len(items)
    piece_word = "piece" if count == 1 else "pieces"
    st.markdown(f'<p class="piece-meta">{count} {piece_word}</p>', unsafe_allow_html=True)

    if not visible:
        st.markdown(
            '<p class="tagline">Nothing in this part of the closet yet.</p>',
            unsafe_allow_html=True,
        )
        return

    for start in range(0, len(visible), 3):
        columns = st.columns(3)
        for column, item in zip(columns, visible[start : start + 3]):
            with column:
                show_piece(item)
                style_col, remove_col = st.columns(2)
                with style_col:
                    if st.button("Style this", key=f"style-{item['id']}", type="secondary"):
                        st.session_state.draft_ids = [item["id"]]
                        st.session_state.draft_owner = player.strip()
                        st.session_state.pending_page = "Outfits"
                        st.rerun()
                with remove_col:
                    if st.button("Remove", key=f"remove-item-{item['id']}", type="tertiary"):
                        if try_action(lambda item_id=item["id"]: delete_item(player, item_id)):
                            st.rerun()


def outfits_page() -> None:
    if st.session_state.pop("clear_look_name", False):
        st.session_state.look_name = ""
    items = list_items(player)
    if st.session_state.get("draft_owner") != player.strip():
        st.session_state.draft_ids = []
        st.session_state.draft_owner = player.strip()
    draft_ids = st.session_state.setdefault("draft_ids", [])
    owned_ids = {item["id"] for item in items}
    st.session_state.draft_ids = [item_id for item_id in draft_ids if item_id in owned_ids]
    draft_ids = st.session_state.draft_ids

    if not items:
        st.markdown(
            '<p class="tagline">Add clothes to your closet before building a look.</p>',
            unsafe_allow_html=True,
        )
        return

    by_id = {item["id"]: item for item in items}
    look, closet = st.columns(2, gap="large")
    with look:
        st.markdown(
            '<p class="kicker">Editing</p><p class="section-title">This look</p>',
            unsafe_allow_html=True,
        )
        selected = [by_id[item_id] for item_id in draft_ids]
        show_flatlay(selected, "", "")
        look_name = st.text_input("Look name", placeholder="Record store", key="look_name")
        if st.button("Save look", type="primary", width="stretch"):
            saved_name = look_name

            def save() -> None:
                create_outfit(player, saved_name, list(draft_ids))

            if try_action(save):
                st.session_state.draft_ids = []
                st.session_state.clear_look_name = True
                st.rerun()
    with closet:
        st.markdown(
            '<p class="kicker">Wardrobe</p><p class="section-title">Closet</p>',
            unsafe_allow_html=True,
        )
        for start in range(0, len(items), 2):
            columns = st.columns(2, gap="small")
            for column, item in zip(columns, items[start : start + 2]):
                with column:
                    show_piece(item)
                    in_look = item["id"] in draft_ids
                    label = "In this look" if in_look else "Add"
                    if st.button(
                        label,
                        key=f"toggle-{item['id']}",
                        type="secondary" if in_look else "primary",
                        width="stretch",
                    ):
                        if in_look:
                            draft_ids.remove(item["id"])
                        else:
                            draft_ids.append(item["id"])
                        st.rerun()

    saved = list_outfits(player)
    if not saved:
        return
    st.markdown('<div class="section-rule"></div>', unsafe_allow_html=True)
    st.markdown(
        '<p class="kicker">Archive</p><p class="section-title">Saved looks</p>',
        unsafe_allow_html=True,
    )
    for start in range(0, len(saved), 2):
        columns = st.columns(2)
        for column, outfit in zip(columns, saved[start : start + 2]):
            with column:
                status = "In Fit Clash" if outfit["submitted"] else "Not entered"
                show_flatlay(outfit["items"], outfit["name"], status)
                if not outfit["submitted"] and st.button(
                    "Delete look",
                    key=f"delete-outfit-{outfit['id']}",
                    type="tertiary",
                    width="stretch",
                ):
                    if try_action(lambda outfit_id=outfit["id"]: delete_outfit(player, outfit_id)):
                        st.rerun()


def clash_page() -> None:
    theme = current_challenge()
    st.markdown(f'<p class="section-title">{html.escape(theme["theme"])}</p>', unsafe_allow_html=True)
    st.markdown(f'<p class="tagline">{theme["description"]}</p>', unsafe_allow_html=True)

    available = [outfit for outfit in list_outfits(player) if not outfit["submitted"]]
    if available:
        labels = {outfit["id"]: outfit["name"] for outfit in available}
        outfit_id = st.selectbox(
            "Enter a saved look",
            options=list(labels),
            format_func=lambda item_id: labels[item_id],
        )
        if st.button("Enter Fit Clash", type="primary"):
            if try_action(lambda: submit_outfit(player, int(outfit_id))):
                st.rerun()
    else:
        st.markdown(
            '<p class="tagline">Save a look that is not already in the clash.</p>',
            unsafe_allow_html=True,
        )

    board = ranking()
    st.markdown('<p class="section-title">Ranking</p>', unsafe_allow_html=True)
    if not board:
        st.markdown('<p class="tagline">No looks entered yet.</p>', unsafe_allow_html=True)
        return

    voter = st.text_input("Voting as", value=player.strip())
    for start in range(0, len(board), 2):
        columns = st.columns(2)
        for offset, (column, entry) in enumerate(zip(columns, board[start : start + 2])):
            place = start + offset + 1
            with column:
                vote_word = "vote" if entry["votes"] == 1 else "votes"
                st.markdown(f'<p class="rank">#{place}</p>', unsafe_allow_html=True)
                show_flatlay(
                    entry["items"],
                    entry["outfit_name"],
                    f'{entry["owner"]} · {entry["votes"]} {vote_word}',
                )
                if st.button("Vote", key=f"vote-{entry['id']}", type="primary"):
                    if try_action(lambda entry_id=entry["id"]: cast_vote(entry_id, voter)):
                        st.rerun()


if page == "Today":
    today_page()
elif page == "Closet":
    closet_page()
elif page == "Outfits":
    outfits_page()
elif page == "Calendar":
    calendar_page()
elif page == "Trips":
    trips_page()
elif page == "Inspo":
    inspo_page()
elif page == "Wishlist":
    wishlist_page()
else:
    clash_page()
