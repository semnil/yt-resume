#!/usr/bin/env python3
"""Draws icons/icon<size>.png: a position bar that goes on as a play triangle."""
from pathlib import Path

from PIL import Image, ImageDraw

SIZES = (16, 32, 48, 128)
# Each icon is drawn this many times larger and scaled down.
SCALE = 16

BACKGROUND = (26, 26, 46, 255)
WATCHED = (78, 205, 196, 255)
PLAY = (240, 240, 245, 255)


def draw(size: int) -> Image.Image:
    side = size * SCALE
    image = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    pen = ImageDraw.Draw(image)

    def box(left: float, top: float, right: float, bottom: float) -> tuple[int, ...]:
        return tuple(round(value * side) for value in (left, top, right, bottom))

    pen.rounded_rectangle(box(0, 0, 1, 1), radius=round(side * 0.2), fill=BACKGROUND)
    # What was watched already, up to the position.
    pen.rounded_rectangle(box(0.16, 0.24, 0.32, 0.76), radius=round(side * 0.04), fill=WATCHED)
    # The rest of the video.
    pen.polygon([(side * x, side * y) for x, y in ((0.42, 0.22), (0.42, 0.78), (0.86, 0.5))], fill=PLAY)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    folder = Path(__file__).resolve().parent / "icons"
    folder.mkdir(exist_ok=True)
    for size in SIZES:
        draw(size).save(folder / f"icon{size}.png", optimize=True)


if __name__ == "__main__":
    main()
