#!/usr/bin/env python3
"""Draws docs/screenshots/<sheet>_<language>.png, for the README and the store listing.

The wording of the popup is read from _locales/, and its colors and sizes from
popup.css. With --out <folder>, writes the pictures there instead. With --check,
writes nothing and compares the committed ones with what the code draws now.

Exits 1 where they differ or cannot be written, 2 for a wrong argument, and 3
where this machine cannot draw.
"""
# The python3 of macOS is 3.9, which cannot evaluate `str | None`.
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

CANNOT_DRAW = 3

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    Image = None

ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "docs" / "screenshots"
# Committed, so that every machine draws the same pixels.
FONT_DIR = ROOT / "tools" / "fonts"
LANGUAGES = ("en", "ja")

# A size the Chrome Web Store takes.
WIDTH, HEIGHT = 640, 400
# The popup is drawn this many times larger than on the screen.
SCALE = 1.3
# Shapes are drawn this many times larger and scaled down, for smooth edges.
SMOOTH = 4

BACKGROUND = "#0f0f23"
PLAYER = "#181818"
PLAYER_TITLE = "#c8c8c8"
TRACK = "#5a5a5a"
WATCHED = "#ff0000"
WHITE = "#ffffff"

# The elements of the popup the pictures show, in the order of popup.html: the ID,
# the kind, and the message. #notRecorded and #error are empty in both pictures.
POPUP = (
    ("count", "text", "savedCount"),
    ("tabVideoPosition", "text", "tabVideoPosition"),
    ("forget", "button", "forget"),
    ("deleteAll", "button", "deleteAll"),
    ("question", "text", "deleteAllQuestion"),
    ("confirmDelete", "button", "confirmDelete"),
    ("cancelDelete", "button", "cancelDelete"),
    ("expiry", "text", "expiry"),
)
# What takes the place of #deleteAll while it asks.
ASKING = ("question", "confirmDelete", "cancelDelete")

# What no catalog holds: the captions around the two players, and a made-up video.
CAPTIONS = {
    "en": {"before": "Stopped at {}", "after": "Opened again: plays from {}", "title": "Sample video"},
    "ja": {"before": "{} で見るのをやめる", "after": "次に開くと {} から再生", "title": "サンプル動画"},
}
VIDEO_LENGTH = "1:42:10"


def read_styles() -> dict[str, dict[str, str]]:
    """The declarations of popup.css, by selector."""
    css = re.sub(r"/\*.*?\*/", "", (ROOT / "popup.css").read_text(encoding="utf-8"), flags=re.S)
    styles: dict[str, dict[str, str]] = {}
    for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        declared = dict(part.split(":", 1) for part in body.split(";") if ":" in part)
        for selector in selectors.split(","):
            styles.setdefault(selector.strip(), {}).update(
                {name.strip(): value.strip() for name, value in declared.items()})
    return styles


STYLES = read_styles()
CATALOGS = {language: json.loads((ROOT / "_locales" / language / "messages.json").read_text(encoding="utf-8"))
            for language in LANGUAGES}


def style(selector: str, name: str, default: str | None = None) -> str:
    value = STYLES.get(selector, {}).get(name, default)
    if value is None:
        sys.exit(f"popup.css has no {name} for {selector}, which the pictures draw")
    return value


def lengths(selector: str, name: str, default: str | None = None) -> list[float]:
    """The lengths of a declaration in px, at the scale of the pictures."""
    values = style(selector, name, default).split()
    if not all(re.fullmatch(r"[\d.]+px|0", value) for value in values):
        sys.exit(f"the {name} of {selector} in popup.css is not in px")
    return [float(value.removesuffix("px")) * SCALE for value in values]


def color(selector: str, name: str) -> str:
    """The color of a declaration: `1px solid #2a2a4a` holds one too."""
    found = re.search(r"#[0-9a-f]{3,6}\b", style(selector, name), flags=re.I)
    if found is None:
        sys.exit(f"the {name} of {selector} in popup.css is not a color like #1a1a2e")
    return found[0]


def example(language: str, key: str, placeholder: str) -> str:
    return CATALOGS[language][key]["placeholders"][placeholder]["example"]


def say(language: str, key: str) -> str:
    """A message, with the examples of the catalog as its values."""
    if key not in CATALOGS[language]:
        sys.exit(f"_locales/{language} has no message {key}, which the pictures draw")
    return re.sub(r"\$(\w+)\$", lambda match: example(language, key, match[1].lower()),
                  CATALOGS[language][key]["message"])


def cannot_draw(why: str) -> None:
    print(why, file=sys.stderr)
    sys.exit(CANNOT_DRAW)


def font(size: float, bold: bool = False):
    path = FONT_DIR / f"MPLUS1p-{'Bold' if bold else 'Regular'}.ttf"
    try:
        # The basic layout: where raqm is installed, Pillow would place the text otherwise.
        return ImageFont.truetype(str(path), round(size), layout_engine=ImageFont.Layout.BASIC)
    except OSError as error:
        cannot_draw(f"{path} cannot be read ({error})")


def wrap(text: str, face, width: float) -> list[str]:
    """The lines of a text: broken between words, and in Japanese between any two characters."""
    lines = [""]
    for part in re.findall(r"[!-~]+ ?|.[、。？！]*", text):
        if lines[-1] and face.getlength((lines[-1] + part).rstrip()) > width:
            lines.append("")
        lines[-1] += part
    for line in lines:
        if face.getlength(line.rstrip()) > width:
            sys.exit(f"{line!r} is wider than the {width:.0f} px it has")
    return [line.rstrip() for line in lines]


class Canvas:
    """A picture in the making: the shapes, and the text that goes on top of them."""

    def __init__(self, width: int, height: int, fill: str) -> None:
        self.shapes = Image.new("RGB", (width * SMOOTH, height * SMOOTH), fill)
        self.pen = ImageDraw.Draw(self.shapes)
        self.texts = []

    def box(self, left: float, top: float, width: float, height: float, fill: str, radius: float = 0,
            outline: str | None = None) -> None:
        corners = [round(value) * SMOOTH for value in (left, top, left + width, top + height)]
        self.pen.rounded_rectangle((corners[0], corners[1], corners[2] - 1, corners[3] - 1),
                                   radius=round(radius * SMOOTH), fill=fill, outline=outline, width=SMOOTH)

    def disc(self, x: float, y: float, radius: float, fill: str) -> None:
        self.pen.ellipse([value * SMOOTH for value in (x - radius, y - radius, x + radius, y + radius)], fill=fill)

    def polygon(self, points, fill: str) -> None:
        self.pen.polygon([(x * SMOOTH, y * SMOOTH) for x, y in points], fill=fill)

    def lines(self, left: float, top: float, width: float, lines: list[str], face, fill: str, line_height: float,
              centered: bool = False) -> None:
        """Text from the left, the top and the width of its box, each line in the middle of its height."""
        for number, line in enumerate(lines):
            x = left + (width - face.getlength(line)) / 2 if centered else left
            y = top + number * line_height + (line_height - sum(face.getmetrics())) / 2
            self.texts.append(((round(x), round(y)), line, face, fill))

    def finish(self):
        image = self.shapes.reduce(SMOOTH)
        pen = ImageDraw.Draw(image)
        for place, line, face, fill in self.texts:
            pen.text(place, line, font=face, fill=fill)
        return image


def draw_button(canvas: Canvas, left: float, top: float, width: float, element: str, label: str) -> float:
    """Returns the height of the button."""
    own = f"#{element}" if f"#{element}" in STYLES else "button"
    height = lengths("button", "min-height")[0]
    canvas.box(left, top, width, height, color(own, "background"), lengths("button", "border-radius")[0],
               outline=color(own, "border" if own == "button" else "border-color"))
    face = font(lengths("body", "font-size")[0], bold=True)
    lines = wrap(label, face, width - 2 * lengths("button", "padding")[1])
    if len(lines) > 1:
        sys.exit(f"{label!r} does not fit on one line of its button")
    canvas.lines(left, top, width, lines, face, color(own, "color"), height, centered=True)
    return height


def draw_popup(language: str, asking: bool):
    """The popup alone, over a tab whose video has a saved position."""
    width = round(lengths("body", "width")[0])
    canvas = Canvas(width, HEIGHT * 2, color("body", "background"))
    line = float(style("body", "line-height"))

    top, side, bottom = lengths("header", "padding")
    size = lengths("h1", "font-size")[0]
    canvas.lines(side, top, width, [say(language, "extName")], font(size, bold=True), color("h1", "color"), size * line)
    y = top + size * line + bottom
    canvas.box(0, y, width, 1, color("header", "border-bottom"))

    top, side, bottom = lengths("main", "padding")
    y += 1 + top
    inner = width - 2 * side
    gap = lengths("#confirm", "gap")[0]
    for element, kind, message in POPUP:
        if element in (("deleteAll",) if asking else ASKING):
            continue
        text = say(language, message)
        selector = f"#{element}"
        if kind == "text":
            size = lengths(selector, "font-size", style("body", "font-size"))[0]
            face = font(size)
            lines = wrap(text, face, inner)
            y += lengths(selector, "margin-top", "0")[0]
            canvas.lines(side, y, inner, lines, face, color(selector if "color" in STYLES.get(selector, {}) else "body",
                                                            "color"), size * line)
            if element == "question":
                y += max(len(lines) * size * line, lengths(selector, "min-height")[0]) + gap
            else:
                y += len(lines) * size * line + lengths(selector, "margin-bottom", "0")[0]
        elif element == "confirmDelete":
            draw_button(canvas, side, y, (inner - gap) / 2, element, text)
        elif element == "cancelDelete":
            y += draw_button(canvas, side + (inner + gap) / 2, y, (inner - gap) / 2, element, text)
        else:
            y += draw_button(canvas, side, y, inner, element, text)
            y += lengths("#tabVideo", "margin-bottom")[0] if element == "forget" else 0
    return canvas.finish().crop((0, 0, width, round(y + bottom)))


def popup_sheet(language: str, asking: bool):
    popup = draw_popup(language, asking)
    if popup.height > HEIGHT:
        sys.exit(f"the popup needs {popup.height} px of the {HEIGHT} the picture has")
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    corners = Canvas(*popup.size, "black")
    corners.box(0, 0, *popup.size, "white", radius=10)
    image.paste(popup, ((WIDTH - popup.width) // 2, (HEIGHT - popup.height) // 2), corners.finish().convert("L"))
    return image


def seconds(position: str) -> int:
    total = 0
    for part in position.split(":"):
        total = total * 60 + int(part)
    return total


def draw_player(canvas: Canvas, left: int, top: int, width: int, title: str, position: str, playing: bool) -> None:
    height = width * 9 // 16
    canvas.box(left, top, width, height, PLAYER, radius=8)
    canvas.lines(left + 12, top + 8, width, [title], font(13), PLAYER_TITLE, 20)
    if not playing:
        x, y = left + width / 2, top + height / 2 - 6
        canvas.disc(x, y, 24, "#303030")
        canvas.polygon(((x - 7, y - 12), (x - 7, y + 12), (x + 13, y)), WHITE)

    track, whole = top + height - 36, width - 24
    watched = whole * seconds(position) / seconds(VIDEO_LENGTH)
    canvas.box(left + 12, track, whole, 4, TRACK)
    canvas.box(left + 12, track, watched, 4, WATCHED)
    canvas.disc(left + 12 + watched, track + 2, 6, WATCHED)

    x, y = left + 14, top + height - 24
    if playing:
        for bar in (x, x + 7):
            canvas.box(bar, y, 4, 13, WHITE)
    else:
        canvas.polygon(((x, y), (x, y + 13), (x + 11, y + 6.5)), WHITE)
    canvas.lines(x + 22, y - 4, width, [f"{position} / {VIDEO_LENGTH}"], font(13), WHITE, 20)


def resume_sheet(language: str):
    """What the extension does, as two players: one stopped, and the same video opened again."""
    canvas = Canvas(WIDTH, HEIGHT, BACKGROUND)
    accent = color("h1", "color")
    margin, between = 24, 40
    head = font(19, bold=True)
    # A sentence in Japanese starts a line of its own.
    lines = [line for sentence in re.findall(r"[^。]+。?", say(language, "extDescription"))
             for line in wrap(sentence, head, WIDTH - 2 * margin)]
    canvas.lines(margin, 54, WIDTH - 2 * margin, lines, head, accent, 30, centered=True)

    position = example(language, "tabVideoPosition", "position")
    captions = CAPTIONS[language]
    face = font(15, bold=True)
    width, top = (WIDTH - 2 * margin - between) // 2, 184
    for left, caption, playing in ((margin, "before", False), (margin + width + between, "after", True)):
        lines = wrap(captions[caption].format(position), face, width)
        if len(lines) > 1:
            sys.exit(f"{lines} does not fit on one line over its player")
        canvas.lines(left, top - 34, width, lines, face, WHITE, 26, centered=True)
        draw_player(canvas, left, top, width, captions["title"], position, playing)

    x, y = WIDTH / 2, top + width * 9 // 32
    canvas.box(x - 13, y - 2, 16, 4, accent)
    canvas.polygon(((x + 2, y - 9), (x + 2, y + 9), (x + 13, y)), accent)
    return canvas.finish()


SHEETS = {
    "resume": resume_sheet,
    "popup": lambda language: popup_sheet(language, asking=False),
    "delete": lambda language: popup_sheet(language, asking=True),
}


def draw_all() -> dict:
    return {f"{sheet}_{language}.png": draw(language) for language in LANGUAGES for sheet, draw in SHEETS.items()}


def write(images: dict, folder: Path) -> None:
    try:
        folder.mkdir(parents=True, exist_ok=True)
        for name, image in images.items():
            beside = folder / f".{name}.tmp"
            try:
                image.save(beside, format="PNG", optimize=True)
                beside.replace(folder / name)
            finally:
                beside.unlink(missing_ok=True)
            print(folder / name)
    except OSError as error:
        sys.exit(f"could not write the pictures: {error}")


def check(images: dict) -> None:
    wrong = []
    for name, image in images.items():
        try:
            with Image.open(OUT_DIR / name) as saved:
                same = (saved.mode, saved.size, saved.tobytes()) == (image.mode, image.size, image.tobytes())
        except OSError as error:
            wrong.append(f"{name}: cannot be read ({error})")
            continue
        if not same:
            wrong.append(f"{name}: differs from what the code draws")
    wrong += [f"{path.name}: drawn by nothing" for path in sorted(OUT_DIR.glob("*.png")) if path.name not in images]
    if wrong:
        sys.exit("\n".join([*wrong, "Run `python3 gen_screenshots.py`, look at the pictures, and commit them."]))
    print(f"{len(images)} pictures match the code that draws them")


def main() -> None:
    parser = argparse.ArgumentParser(description="Draws the pictures of docs/screenshots.", allow_abbrev=False)
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--check", action="store_true", help="compare the committed pictures, and write nothing")
    choice.add_argument("--out", type=Path, default=OUT_DIR, metavar="<folder>", help="write the pictures there")
    options = parser.parse_args()
    if Image is None:
        cannot_draw("Pillow is needed to draw the pictures: pip install pillow")
    images = draw_all()
    if options.check:
        check(images)
    else:
        write(images, options.out)


if __name__ == "__main__":
    main()
