"""
Locally recolor the mis-tinted sandy North China Plain on eurasia_style_g.png
(4096x2048 256-color indexed PNG) into a warm fertile wheat-green plain tone,
while strictly preserving rivers, coastlines, western Gobi desert, mountain
relief shadows, and the original 256-color palette (mode 'P').

Pure Pillow implementation (no numpy required).

Usage:
  python scripts/fix-style-g-north-china.py --src <in.png> --dst <out.png> [--preview <compare.png>]
"""
import argparse
from PIL import Image, ImageDraw, ImageFilter


def clampf(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def build_region_mask(w: int, h: int) -> Image.Image:
    """Soft feathered polygon covering North China Plain (col ~177..197, row ~43..60)."""
    mask_img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask_img)
    poly_grid = [
        (181, 43.0),
        (197, 42.5),
        (198, 48.0),
        (196, 52.0),
        (194, 56.5),
        (191, 60.0),
        (182, 60.5),
        (177.5, 58.0),
        (177.0, 53.0),
        (178.5, 48.0),
    ]
    poly_px = [(c / 240.0 * w, r / 100.0 * h) for c, r in poly_grid]
    draw.polygon(poly_px, fill=255)
    return mask_img.filter(ImageFilter.GaussianBlur(radius=42))


def recolor_north_china(src_path: str, dst_path: str, preview_path: str | None = None) -> None:
    src_im = Image.open(src_path)
    if src_im.mode != "P":
        raise ValueError(f"Expected palette mode 'P', got {src_im.mode}")
    pal = src_im.getpalette()
    info = src_im.info.copy()
    w, h = src_im.size

    mask_im = build_region_mask(w, h)
    bbox = mask_im.getbbox()
    if bbox is None:
        raise RuntimeError("Empty region mask")
    x0, y0, x1, y1 = bbox

    sub_mask = mask_im.crop(bbox)
    sub_rgb = src_im.crop(bbox).convert("RGB")
    mask_px = list(sub_mask.getdata())
    rgb_px = list(sub_rgb.getdata())

    new_rgb_px = []
    active_flags = bytearray(len(rgb_px))
    changed = 0

    for i, ((r, g, b), m_byte) in enumerate(zip(rgb_px, mask_px)):
        if m_byte <= 4:
            new_rgb_px.append((r, g, b))
            continue
        region = m_byte / 255.0
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        warmth = r - b
        green_deficit = r - g

        sand_warmth = clampf((warmth - 28.0) / 55.0)
        sand_dry = clampf((green_deficit + 8.0) / 36.0)
        not_blue = clampf((r - b - 18.0) / 25.0) * clampf((g - b - 12.0) / 22.0)
        luma_ok = clampf((luma - 52.0) / 40.0) * clampf((225.0 - luma) / 35.0)
        flat_boost = clampf((luma - 105.0) / 65.0, 0.35, 1.0)
        wm = region * sand_warmth * sand_dry * not_blue * luma_ok * flat_boost

        if wm <= 0.02:
            new_rgb_px.append((r, g, b))
            continue

        rn = r * (1.0 - 0.33 * wm) + g * (0.04 * wm)
        gn = g * (1.0 + 0.08 * wm) + (luma * 0.08 - 4.0) * wm
        bn = b * (1.0 - 0.16 * wm)
        new_rgb_px.append((
            int(clampf(rn, 0.0, 255.0)),
            int(clampf(gn, 0.0, 255.0)),
            int(clampf(bn, 0.0, 255.0)),
        ))
        active_flags[i] = 1
        changed += 1

    # Preserve exact original 256-color palette (mode 'P')
    pal_im = Image.new("P", (1, 1))
    pal_im.putpalette(pal)

    recolored_sub_rgb = Image.new("RGB", (x1 - x0, y1 - y0))
    recolored_sub_rgb.putdata(new_rgb_px)
    recolored_sub_p = recolored_sub_rgb.quantize(palette=pal_im, dither=Image.Dither.NONE)

    orig_sub_p = src_im.crop(bbox)
    orig_idx = list(orig_sub_p.getdata())
    new_idx = list(recolored_sub_p.getdata())
    merged_idx = [new_idx[i] if active_flags[i] else orig_idx[i] for i in range(len(orig_idx))]

    merged_sub_p = Image.new("P", (x1 - x0, y1 - y0))
    merged_sub_p.putpalette(pal)
    merged_sub_p.putdata(merged_idx)

    out_im = src_im.copy()
    out_im.paste(merged_sub_p, (x0, y0))
    out_im.putpalette(pal)

    save_kwargs = {"optimize": True}
    if "transparency" in info:
        save_kwargs["transparency"] = info["transparency"]
    out_im.save(dst_path, "PNG", **save_kwargs)
    print(f"Saved recolored 256-color PNG: {dst_path} (bbox={bbox}, changed pixels={changed})")

    if preview_path:
        px0, py0 = int(162 / 240 * w), int(40 / 100 * h)
        px1, py1 = int(204 / 240 * w), int(74 / 100 * h)
        before = src_im.convert("RGB").crop((px0, py0, px1, py1))
        after = out_im.convert("RGB").crop((px0, py0, px1, py1))
        cities = [
            ("Z", 193, 45, (255, 80, 80)),
            ("T", 184, 49, (255, 80, 80)),
            ("B", 187, 54, (255, 80, 80)),
            ("C", 177, 69, (0, 255, 255)),
            ("X", 185, 69, (0, 255, 255)),
            ("L", 196, 68, (0, 255, 255)),
            ("Q", 171, 47, (255, 200, 0)),
        ]
        for im_c in (before, after):
            d = ImageDraw.Draw(im_c)
            for lbl, c, r_, col_ in cities:
                cx = int((c + 0.5) / 240 * w) - px0
                cy = int((r_ + 0.5) / 100 * h) - py0
                d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), outline=col_, width=3)
                d.text((cx + 10, cy - 6), lbl, fill=col_)
        cw, ch = before.size
        comp = Image.new("RGB", (cw * 2 + 12, ch), (20, 20, 20))
        comp.paste(before, (0, 0))
        comp.paste(after, (cw + 12, 0))
        comp.save(preview_path, "PNG")
        print(f"Saved preview comparison: {preview_path} ({comp.size})")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--src", required=True)
    p.add_argument("--dst", required=True)
    p.add_argument("--preview", default=None)
    args = p.parse_args()
    recolor_north_china(args.src, args.dst, args.preview)
