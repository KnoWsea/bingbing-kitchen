# -*- coding: utf-8 -*-
"""Generate 饼饼小厨房 app icons (Web/PWA + Android Adaptive + knowsea.github.io portal) from the matching kawaii mochi chef master."""
import base64
import io
import pathlib
from PIL import Image, ImageDraw

ROOT = pathlib.Path(r"C:\Users\admin\bingbing-kitchen")
PORTAL_ICON = pathlib.Path(r"C:\Users\admin\knowsea.github.io\assets\icon-kitchen.png")
SRC_MASTER = pathlib.Path(
    r"C:\Users\admin\.gemini\antigravity-cli\brain\499d997c-eca1-4be2-a32a-30058d239051\kitchen_mochi_icon_1797233492381.jpg"
)
SAVED_SRC = ROOT / "public" / "icon-source.png"
COMPARE_OUT = pathlib.Path(
    r"C:\Users\admin\.gemini\antigravity-cli\brain\499d997c-eca1-4be2-a32a-30058d239051\kitchen_icon_three_siblings.png"
)


def load_master() -> Image.Image:
    if SRC_MASTER.exists():
        im = Image.open(SRC_MASTER).convert("RGBA")
        im.save(SAVED_SRC, "PNG", optimize=True)
        return im
    return Image.open(SAVED_SRC).convert("RGBA")


def make_adaptive_foreground(master: Image.Image, size: int) -> Image.Image:
    """Android 108dp adaptive icon foreground with safe-zone margin (66% scale) so round/squircle masks never clip the chef hat or spoon."""
    bg = master.getpixel((4, 4))
    canvas = Image.new("RGBA", (size, size), bg)
    inner = int(round(size * 0.66))
    resized = master.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.alpha_composite(resized, (off, off))
    return canvas


def write_svg_wrapper(master: Image.Image, out_svg: pathlib.Path):
    buf = io.BytesIO()
    master.resize((256, 256), Image.LANCZOS).save(buf, "PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">\n'
        f'  <image width="512" height="512" href="data:image/png;base64,{b64}"/>\n'
        "</svg>\n"
    )
    out_svg.write_text(svg, encoding="utf-8")


def save_comparison_sheet(kitchen_master: Image.Image):
    memo_p = pathlib.Path(r"C:\Users\admin\knowsea.github.io\assets\icon-memo.png")
    cinema_p = pathlib.Path(r"C:\Users\admin\jiuyue-cinema\public\icon-source.png")
    if not (memo_p.exists() and cinema_p.exists()):
        return

    icons = [
        Image.open(memo_p).convert("RGBA").resize((240, 240), Image.LANCZOS),
        kitchen_master.resize((240, 240), Image.LANCZOS),
        Image.open(cinema_p).convert("RGBA").resize((240, 240), Image.LANCZOS),
    ]
    sheet = Image.new("RGBA", (820, 560), (255, 249, 242, 255))

    # Row 1: Rounded-square iOS/HarmonyOS/Portal icons
    rmask = Image.new("L", (240, 240), 0)
    ImageDraw.Draw(rmask).rounded_rectangle((0, 0, 239, 239), radius=54, fill=255)
    for i, ic in enumerate(icons):
        x = 30 + i * 260
        sheet.paste(ic, (x, 30), rmask)

    # Row 2: Android Adaptive Circle preview (simulated 66/108 crop of foreground)
    cmask = Image.new("L", (240, 240), 0)
    ImageDraw.Draw(cmask).ellipse((0, 0, 239, 239), fill=255)
    for i, ic in enumerate(icons):
        fg = make_adaptive_foreground(ic, 360)
        # Central 66/108 (~61.1%) visible circle in Android launchers
        crop_sz = int(round(360 * (72.0 / 108.0)))
        off = (360 - crop_sz) // 2
        cropped = fg.crop((off, off, off + crop_sz, off + crop_sz)).resize((240, 240), Image.LANCZOS)
        x = 30 + i * 260
        sheet.paste(cropped, (x, 295), cmask)

    sheet.save(COMPARE_OUT, "PNG", optimize=True)


def main():
    master = load_master()
    bg_rgba = master.getpixel((4, 4))
    bg_hex = f"#{bg_rgba[0]:02X}{bg_rgba[1]:02X}{bg_rgba[2]:02X}"

    # 1. Web / iOS / HarmonyOS PWA icons
    master.resize((512, 512), Image.LANCZOS).save(ROOT / "public" / "icon-512.png", "PNG", optimize=True)
    master.resize((192, 192), Image.LANCZOS).save(ROOT / "public" / "icon-192.png", "PNG", optimize=True)
    master.resize((180, 180), Image.LANCZOS).save(ROOT / "public" / "apple-touch-icon.png", "PNG", optimize=True)
    write_svg_wrapper(master, ROOT / "public" / "favicon.svg")

    # 2. Portal icon on knowsea.github.io
    if PORTAL_ICON.parent.exists():
        master.resize((256, 256), Image.LANCZOS).save(PORTAL_ICON, "PNG", optimize=True)

    # 3. Android mipmap launcher icons + adaptive foreground
    res = ROOT / "android" / "app" / "src" / "main" / "res"
    densities = [
        ("mipmap-mdpi", 48, 108),
        ("mipmap-hdpi", 72, 162),
        ("mipmap-xhdpi", 96, 216),
        ("mipmap-xxhdpi", 144, 324),
        ("mipmap-xxxhdpi", 192, 432),
    ]
    for folder, ic_sz, fg_sz in densities:
        mdir = res / folder
        if mdir.is_dir():
            ic = master.resize((ic_sz, ic_sz), Image.LANCZOS)
            ic.save(mdir / "ic_launcher.png", "PNG", optimize=True)
            ic.save(mdir / "ic_launcher_round.png", "PNG", optimize=True)
            make_adaptive_foreground(master, fg_sz).save(
                mdir / "ic_launcher_foreground.png", "PNG", optimize=True
            )

    bg_xml = res / "values" / "ic_launcher_background.xml"
    if bg_xml.exists():
        bg_xml.write_text(
            f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{bg_hex}</color>\n</resources>\n',
            encoding="utf-8",
        )

    save_comparison_sheet(master)
    print(f"Generated 饼饼小厨房 icons (bg={bg_hex}) + Android adaptive mipmaps + portal icon!")


if __name__ == "__main__":
    main()
