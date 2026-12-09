from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
OUTPUTS = {
    64: [
        ROOT / "packaging/fnos/ICON.PNG",
        ROOT / "packaging/fnos/app/ui/images/icon_64.png",
    ],
    256: [
        ROOT / "packaging/fnos/ICON_256.PNG",
        ROOT / "packaging/fnos/app/ui/images/icon_256.png",
    ],
}


def make_icon(size: int) -> Image.Image:
    scale = 4
    side = size * scale
    image = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    margin = round(side * 0.035)
    radius = round(side * 0.25)
    draw.rounded_rectangle(
        (margin, margin, side - margin, side - margin),
        radius=radius,
        fill=(19, 32, 52, 255),
        outline=(79, 115, 170, 255),
        width=max(1, round(side * 0.008)),
    )

    panel = (round(side * 0.17), round(side * 0.21), round(side * 0.83), round(side * 0.78))
    panel_radius = round(side * 0.09)
    draw.rounded_rectangle(panel, radius=panel_radius, fill=(10, 16, 26, 255), outline=(66, 94, 137, 255), width=round(side * 0.012))

    header_bottom = round(side * 0.36)
    draw.rounded_rectangle(
        (panel[0], panel[1], panel[2], header_bottom),
        radius=panel_radius,
        fill=(26, 42, 63, 255),
    )
    draw.rectangle((panel[0], header_bottom - round(side * 0.05), panel[2], header_bottom), fill=(26, 42, 63, 255))
    dot_y = round(side * 0.285)
    dot_r = round(side * 0.018)
    for index, color in enumerate(((238, 111, 119, 255), (232, 190, 108, 255), (92, 198, 151, 255))):
        x = round(side * (0.245 + index * 0.07))
        draw.ellipse((x - dot_r, dot_y - dot_r, x + dot_r, dot_y + dot_r), fill=color)

    blue = (130, 179, 255, 255)
    line_width = round(side * 0.04)
    left = round(side * 0.34)
    center_y = round(side * 0.55)
    arrow_width = round(side * 0.19)
    arrow_height = round(side * 0.15)
    draw.line(
        (
            (left + arrow_width, center_y - arrow_height),
            (left, center_y),
            (left + arrow_width, center_y + arrow_height),
        ),
        fill=blue,
        width=line_width,
        joint="curve",
    )
    underscore_left = round(side * 0.53)
    underscore_right = round(side * 0.72)
    draw.line(
        ((underscore_left, center_y + arrow_height), (underscore_right, center_y + arrow_height)),
        fill=(145, 197, 255, 255),
        width=line_width,
    )
    draw.ellipse(
        (round(side * 0.71), round(side * 0.64), round(side * 0.74), round(side * 0.67)),
        fill=(104, 222, 170, 255),
    )

    return image.resize((size, size), Image.Resampling.LANCZOS)


for size, paths in OUTPUTS.items():
    icon = make_icon(size)
    for path in paths:
        path.parent.mkdir(parents=True, exist_ok=True)
        icon.save(path, format="PNG", optimize=True)
