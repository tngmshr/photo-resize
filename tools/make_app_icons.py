"""写真リサイズの Web アイコンと Android リソースを生成する。Pillow が必要。"""

from pathlib import Path
import re

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "android/app/src/main/res"
DOCS = ROOT / "docs"
WHITE = "#FFFFFF"
SCALE = 1.05
WEB_INSET = 12
LINES = (
    (((1, 15), (-22, 15), (-22, -17), (20, -17), (20, -5)), 4.4),
    (((-16, 7), (-10, -2), (-3, 5)), 4.0),
    (((20, 17), (7, 4)), 5.0),
    (((7, 14), (7, 4), (17, 4)), 5.0),
)
SUN_X, SUN_Y, SUN_RADIUS = 7, -8, 3.3
ANDROID_NS = 'xmlns:android="http://schemas.android.com/apk/res/android"'
XML = '<?xml version="1.0" encoding="utf-8"?>\n'


def accent_color():
    """HTML のライト配色から、アイコンの背景に使う青を取得する。"""
    html = (ROOT / "photo-resize.html").read_text(encoding="utf-8")
    return re.search(r"--accent:\s*(#[0-9a-fA-F]{6})", html)[1]


def paths():
    """同じ図柄を SVG と Android VectorDrawable 用のパスに変換する。"""
    for points, width in LINES:
        start, *rest = points
        data = f"M{start[0]} {start[1]}" + "".join(f" L{x} {y}" for x, y in rest)
        yield data, width
    x, y, r = SUN_X, SUN_Y, SUN_RADIUS
    yield f"M{x-r:g} {y} a{r} {r} 0 1 0 {2*r:g} 0 a{r} {r} 0 1 0 {-2*r:g} 0 Z", 0


def svg(color):
    """背景色付きの Web 用 SVG を作る。"""
    width = 108 - 2 * WEB_INSET
    elements = []
    for data, stroke in paths():
        paint = (f'fill="none" stroke="{WHITE}" stroke-width="{stroke:g}" '
                 'stroke-linecap="round" stroke-linejoin="round"') if stroke else f'fill="{WHITE}"'
        elements.append(f'    <path d="{data}" {paint} />')
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{WEB_INSET} {WEB_INSET} {width} {width}">',
        f'  <rect width="108" height="108" fill="{color}" />',
        f'  <g transform="translate(54 54) scale({SCALE})">',
        *elements, "  </g>", "</svg>", "",
    ])


def vector():
    """Android の前景とテーマアイコンに使う白い図柄を作る。"""
    elements = []
    for data, stroke in paths():
        paint = (f'android:strokeColor="{WHITE}" android:strokeWidth="{stroke:g}" '
                 'android:strokeLineCap="round" android:strokeLineJoin="round"') if stroke else f'android:fillColor="{WHITE}"'
        elements.append(f'        <path android:pathData="{data}" {paint} />')
    return XML + "\n".join([
        f'<vector {ANDROID_NS}',
        '    android:width="108dp" android:height="108dp"',
        '    android:viewportWidth="108" android:viewportHeight="108">',
        f'    <group android:translateX="54" android:translateY="54" android:scaleX="{SCALE}" android:scaleY="{SCALE}">',
        *elements, "    </group>", "</vector>", "",
    ])


def raster(color, size):
    """同じ線と円を4倍解像度で描き、Web 用の PNG・ICO サイズに縮小する。"""
    pixels = size * 4
    unit = pixels * SCALE / (108 - 2 * WEB_INSET)
    center = pixels / 2
    image = Image.new("RGB", (pixels, pixels), color)
    draw = ImageDraw.Draw(image)
    for points, stroke in LINES:
        scaled = [(center + x * unit, center + y * unit) for x, y in points]
        draw.line(scaled, fill=WHITE, width=round(stroke * unit))
        radius = stroke * unit / 2
        for x, y in scaled:
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=WHITE)
    x, y, r = center + SUN_X * unit, center + SUN_Y * unit, SUN_RADIUS * unit
    draw.ellipse((x - r, y - r, x + r, y + r), fill=WHITE)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def write(path, content):
    """UTF-8 のアイコン定義を書き出す。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def main():
    """Android の通常版・円形版と、Web の SVG・PNG・ICO を更新する。"""
    color = accent_color()
    write(RES / "drawable/ic_launcher_foreground.xml", vector())
    write(RES / "values/icon_colors.xml", XML + (
        f'<resources>\n    <color name="icon_background">{color}</color>\n</resources>\n'
    ))
    for api in (26, 33):
        layers = [
            '    <background android:drawable="@color/icon_background" />',
            '    <foreground android:drawable="@drawable/ic_launcher_foreground" />',
        ]
        if api >= 33:
            layers.append('    <monochrome android:drawable="@drawable/ic_launcher_foreground" />')
        content = XML + "\n".join([f'<adaptive-icon {ANDROID_NS}>', *layers, "</adaptive-icon>", ""])
        for icon in ("ic_launcher", "ic_launcher_round"):
            write(RES / f"mipmap-anydpi-v{api}/{icon}.xml", content)
    write(DOCS / "icon.svg", svg(color))
    for size in (192, 512):
        raster(color, size).save(DOCS / f"icon-{size}.png")
    sizes = (16, 32, 48, 64, 128, 256)
    images = [raster(color, size) for size in sizes]
    images[-1].save(DOCS / "favicon.ico", sizes=[(size, size) for size in sizes], append_images=images[:-1])


if __name__ == "__main__":
    main()
