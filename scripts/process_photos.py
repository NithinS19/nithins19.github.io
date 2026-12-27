#!/usr/bin/env python3
"""Convert heavy edited images in _local/raw_exports/ into WebP assets and update photos/photos.json.

Usage:
    python scripts/process_photos.py
    python scripts/process_photos.py --force
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps

try:
    import pillow_heif  # type: ignore

    pillow_heif.register_heif_opener()
except ImportError:
    pass


ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "_local" / "raw_exports"
THUMBS_DIR = ROOT / "photos" / "thumbs"
FULL_DIR = ROOT / "photos" / "full"
MANIFEST_PATH = ROOT / "photos" / "photos.json"

THUMB_WIDTH = 600
THUMB_QUALITY = 80
FULL_LONG_EDGE = 2560
FULL_QUALITY = 82

SUPPORTED_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".tif",
    ".tiff",
    ".bmp",
    ".webp",
    ".heic",
    ".heif",
}

RESAMPLE_LANCZOS = getattr(Image, "Resampling", Image).LANCZOS


def slugify(stem: str) -> str:
    slug = stem.strip().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug)
    slug = slug.strip("-")
    return slug or "photo"


def humanize_alt(stem: str) -> str:
    words = re.sub(r"[_-]+", " ", stem).strip()
    words = re.sub(r"\s+", " ", words)
    if not words:
        return "Photograph by Nithin"
    return words[0].upper() + words[1:]


def to_rgb(image: Image.Image) -> Image.Image:
    image = ImageOps.exif_transpose(image)
    if image.mode == "RGB":
        return image
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    return image.convert("RGB")


def resize_by_width(image: Image.Image, target_width: int) -> Image.Image:
    width, height = image.size
    if width <= target_width:
        return image.copy()
    ratio = target_width / float(width)
    new_size = (target_width, max(1, round(height * ratio)))
    return image.resize(new_size, RESAMPLE_LANCZOS)


def resize_by_long_edge(image: Image.Image, max_long_edge: int) -> Image.Image:
    width, height = image.size
    long_edge = max(width, height)
    if long_edge <= max_long_edge:
        return image.copy()
    ratio = max_long_edge / float(long_edge)
    new_size = (max(1, round(width * ratio)), max(1, round(height * ratio)))
    return image.resize(new_size, RESAMPLE_LANCZOS)


def save_webp(image: Image.Image, dest: Path, quality: int, icc_profile: bytes | None) -> None:
    save_kwargs: dict[str, Any] = {
        "format": "WEBP",
        "quality": quality,
        "method": 6,
    }
    if icc_profile:
        save_kwargs["icc_profile"] = icc_profile
    image.save(dest, **save_kwargs)


def load_manifest() -> list[dict[str, Any]]:
    if not MANIFEST_PATH.exists():
        return []
    with MANIFEST_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, list):
        raise ValueError(f"{MANIFEST_PATH.name} must contain a JSON array.")
    return data


def save_manifest(entries: list[dict[str, Any]]) -> None:
    with MANIFEST_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(entries, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def process_images(force: bool = False) -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    FULL_DIR.mkdir(parents=True, exist_ok=True)

    source_files = sorted(
        path
        for path in RAW_DIR.iterdir()
        if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS
    )

    if not source_files:
        print(f"No supported images found in {RAW_DIR.relative_to(ROOT)}/.")
        return 0

    manifest = load_manifest()
    by_full_path = {
        entry.get("full"): entry
        for entry in manifest
        if isinstance(entry, dict) and entry.get("full")
    }

    added = 0
    updated = 0
    skipped = 0

    for src in source_files:
        slug = slugify(src.stem)
        thumb_path = THUMBS_DIR / f"{slug}.webp"
        full_path = FULL_DIR / f"{slug}.webp"

        thumb_rel = thumb_path.relative_to(ROOT).as_posix()
        full_rel = full_path.relative_to(ROOT).as_posix()

        already_exists = thumb_path.exists() and full_path.exists() and full_rel in by_full_path
        if already_exists and not force:
            skipped += 1
            continue

        try:
            with Image.open(src) as opened:
                icc_profile = opened.info.get("icc_profile")
                rgb = to_rgb(opened)
        except Exception as exc:
            print(f"[skip] Failed to read {src.name}: {exc}", file=sys.stderr)
            continue

        full_img = resize_by_long_edge(rgb, FULL_LONG_EDGE)
        thumb_img = resize_by_width(rgb, THUMB_WIDTH)

        save_webp(full_img, full_path, FULL_QUALITY, icc_profile)
        save_webp(thumb_img, thumb_path, THUMB_QUALITY, icc_profile)

        full_w, full_h = full_img.size

        if full_rel in by_full_path:
            existing = by_full_path[full_rel]
            existing["thumb"] = thumb_rel
            existing["width"] = full_w
            existing["height"] = full_h
            updated += 1
            print(f"[updated] {src.name} -> {full_rel} ({full_w}x{full_h})")
        else:
            entry = {
                "thumb": thumb_rel,
                "full": full_rel,
                "alt": humanize_alt(src.stem),
                "width": full_w,
                "height": full_h,
                "title": "",
                "description": "",
                "youtube": "",
                "link": "",
            }
            manifest.append(entry)
            by_full_path[full_rel] = entry
            added += 1
            print(f"[added] {src.name} -> {full_rel} ({full_w}x{full_h})")

    if added or updated or not MANIFEST_PATH.exists():
        save_manifest(manifest)

    print(f"Done. Added: {added}, Updated: {updated}, Skipped: {skipped}.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Optimize images from _local/raw_exports/ into WebP thumbs & fulls and update photos/photos.json."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-encode already processed images and refresh their dimensions in photos/photos.json.",
    )
    args = parser.parse_args()
    return process_images(force=args.force)


if __name__ == "__main__":
    raise SystemExit(main())
