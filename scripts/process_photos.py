#!/usr/bin/env python3
"""Convert heavy edited images in _local/raw_exports/ into WebP assets and prepend to photos/photos.json.

Usage:
    python scripts/process_photos.py
    python scripts/process_photos.py --force
    python scripts/process_photos.py --force _local/raw_exports/my-photo.jpg
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlparse
from xml.sax.saxutils import escape as xml_escape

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
VIDEOS_MANIFEST_PATH = ROOT / "videos" / "videos.json"
SITEMAP_PATH = ROOT / "sitemap.xml"
SITE_URL = "https://nithins19.github.io"
STATIC_PAGES = ("videos.html", "about.html", "contact.html")

THUMB_WIDTH = 1200
THUMB_QUALITY = 84
FULL_LONG_EDGE = 2560
FULL_QUALITY = 88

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

RESAMPLE_LANCZOS = (
    Image.Resampling.LANCZOS if hasattr(Image, "Resampling") else Image.LANCZOS
)

# Standard EXIF tag IDs
TAG_MAKE = 0x010F
TAG_MODEL = 0x0110
TAG_EXIF_IFD = 0x8769
TAG_EXPOSURE_TIME = 0x829A
TAG_FNUMBER = 0x829D
TAG_ISO = 0x8827
TAG_DATE_TIME_ORIGINAL = 0x9003
TAG_FOCAL_LENGTH = 0x920A
TAG_FOCAL_LENGTH_35MM = 0xA405
TAG_LENS_MODEL = 0xA434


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


def clean_exif_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bytes):
        value = value.decode("utf-8", errors="ignore")
    text = str(value).replace("\x00", "").strip()
    return re.sub(r"\s+", " ", text)


def to_float(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (list, tuple)):
        if len(value) == 2 and all(isinstance(v, (int, float)) for v in value):
            return float(value[0]) / float(value[1]) if value[1] else None
        return to_float(value[0]) if value else None
    try:
        num = float(value)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    return num if num == num else None  # guard against NaN


def parse_taken_at(raw_date: Any) -> str:
    text = clean_exif_str(raw_date)
    if not text:
        return ""
    match = re.search(r"(\d{4})[:\-](\d{2})[:\-](\d{2})", text)
    if not match:
        return ""
    year, month, day = (int(part) for part in match.groups())
    try:
        validated = datetime(year, month, day)
    except ValueError:
        return ""
    return validated.strftime("%Y-%m-%d")


def format_focal_length(value: Any) -> str:
    num = to_float(value)
    if num is None or num <= 0:
        return ""
    if abs(num - round(num)) < 0.05:
        return f"{round(num)}mm"
    return f"{num:.1f}".rstrip("0").rstrip(".") + "mm"


def format_aperture(value: Any) -> str:
    num = to_float(value)
    if num is None or num <= 0:
        return ""
    formatted = f"{num:.1f}".rstrip("0").rstrip(".")
    return f"f/{formatted}"


def format_shutter_speed(value: Any) -> str:
    num = to_float(value)
    if num is None or num <= 0:
        return ""
    if num >= 1.0:
        formatted = f"{num:.1f}".rstrip("0").rstrip(".")
        return f"{formatted}s"
    denom = round(1.0 / num)
    if denom >= 2 and abs(num - (1.0 / denom)) / num < 0.05:
        return f"1/{denom}s"
    formatted = f"{num:.2f}".rstrip("0").rstrip(".")
    return f"{formatted}s"


def parse_iso(value: Any) -> int | None:
    if isinstance(value, (list, tuple)):
        value = value[0] if value else None
    num = to_float(value)
    if num is None or num <= 0:
        return None
    return int(round(num))


def extract_exif_metadata(image: Image.Image) -> tuple[str, dict[str, Any]]:
    """Extract taken_at (YYYY-MM-DD) and camera/exposure settings from EXIF."""
    try:
        exif = image.getexif()
    except Exception:
        return "", {}

    if not exif:
        return "", {}

    try:
        exif_ifd = exif.get_ifd(TAG_EXIF_IFD) or {}
    except Exception:
        exif_ifd = {}

    taken_at = parse_taken_at(
        exif_ifd.get(TAG_DATE_TIME_ORIGINAL) or exif.get(TAG_DATE_TIME_ORIGINAL)
    )

    make = clean_exif_str(exif.get(TAG_MAKE))
    model = clean_exif_str(exif.get(TAG_MODEL))
    camera = ""
    if make and model:
        camera = model if model.lower().startswith(make.lower()) else f"{make} {model}"
    else:
        camera = model or make

    lens = clean_exif_str(exif_ifd.get(TAG_LENS_MODEL))
    focal_length = format_focal_length(exif_ifd.get(TAG_FOCAL_LENGTH))
    focal_length_35mm = format_focal_length(exif_ifd.get(TAG_FOCAL_LENGTH_35MM))
    aperture = format_aperture(exif_ifd.get(TAG_FNUMBER))
    shutter_speed = format_shutter_speed(exif_ifd.get(TAG_EXPOSURE_TIME))
    iso = parse_iso(exif_ifd.get(TAG_ISO))

    exif_data: dict[str, Any] = {}
    if camera:
        exif_data["camera"] = camera
    if lens:
        exif_data["lens"] = lens
    if focal_length:
        exif_data["focal_length"] = focal_length
    if focal_length_35mm and focal_length_35mm != focal_length:
        exif_data["focal_length_35mm"] = focal_length_35mm
    if aperture:
        exif_data["aperture"] = aperture
    if shutter_speed:
        exif_data["shutter_speed"] = shutter_speed
    if iso is not None:
        exif_data["iso"] = iso

    return taken_at, exif_data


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


def extract_youtube_id(raw_value: Any) -> str:
    if not isinstance(raw_value, str):
        return ""
    raw = raw_value.strip()
    if not raw:
        return ""
    if re.fullmatch(r"[a-zA-Z0-9_-]{11}", raw):
        return raw
    try:
        parsed = urlparse(raw)
        host = parsed.netloc.lower().removeprefix("www.")
        if host == "youtu.be":
            candidate = parsed.path.lstrip("/").split("/")[0]
            return candidate if re.fullmatch(r"[a-zA-Z0-9_-]{11}", candidate) else ""
        if host in ("youtube.com", "m.youtube.com", "youtube-nocookie.com"):
            v_vals = parse_qs(parsed.query).get("v")
            if v_vals and re.fullmatch(r"[a-zA-Z0-9_-]{11}", v_vals[0]):
                return v_vals[0]
            parts = parsed.path.lstrip("/").split("/")
            if len(parts) >= 2 and parts[0] in ("embed", "shorts"):
                if re.fullmatch(r"[a-zA-Z0-9_-]{11}", parts[1]):
                    return parts[1]
    except Exception:
        return ""
    return ""


def load_videos() -> list[dict[str, Any]]:
    if not VIDEOS_MANIFEST_PATH.exists():
        return []
    try:
        with VIDEOS_MANIFEST_PATH.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
    except Exception:
        return []
    return data if isinstance(data, list) else []


def save_sitemap(entries: list[dict[str, Any]]) -> None:
    videos = load_videos()
    video_items: list[tuple[str, str, str]] = []
    for item in videos:
        if not isinstance(item, dict):
            continue
        vid = extract_youtube_id(item.get("id") or item.get("url"))
        if not vid:
            continue
        v_title = (item.get("title") or item.get("alt") or "Video by Nithin").strip()
        v_desc = (item.get("description") or item.get("alt") or v_title).strip()
        video_items.append((vid, v_title, v_desc))

    urlset_attrs = [
        'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"',
    ]
    if video_items:
        urlset_attrs.append('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"')

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f"<urlset {urlset_attrs[0]}",
    ]
    for attr in urlset_attrs[1:-1]:
        lines.append(f"        {attr}")
    lines.append(f"        {urlset_attrs[-1]}>")
    lines.extend(
        [
            "  <url>",
            f"    <loc>{SITE_URL}/</loc>",
        ]
    )

    for entry in entries:
        if not isinstance(entry, dict):
            continue
        rel_path = (entry.get("full") or entry.get("thumb") or "").strip()
        if not rel_path:
            continue
        if rel_path.startswith(("http://", "https://")):
            img_url = rel_path
        else:
            img_url = f"{SITE_URL}/{quote(rel_path.lstrip('/'), safe='/')}"
        label = (entry.get("alt") or entry.get("title") or humanize_alt(Path(rel_path).stem)).strip()
        lines.append("    <image:image>")
        lines.append(f"      <image:loc>{xml_escape(img_url)}</image:loc>")
        if label:
            lines.append(f"      <image:title>{xml_escape(label)}</image:title>")
        lines.append("    </image:image>")

    lines.append("  </url>")

    for page in STATIC_PAGES:
        if not (ROOT / page).exists():
            continue
        lines.append("  <url>")
        lines.append(f"    <loc>{SITE_URL}/{page}</loc>")
        if page == "videos.html" and video_items:
            for vid, v_title, v_desc in video_items:
                thumb_url = f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg"
                player_url = f"https://www.youtube.com/embed/{vid}"
                lines.append("    <video:video>")
                lines.append(f"      <video:thumbnail_loc>{xml_escape(thumb_url)}</video:thumbnail_loc>")
                lines.append(f"      <video:title>{xml_escape(v_title)}</video:title>")
                lines.append(f"      <video:description>{xml_escape(v_desc)}</video:description>")
                lines.append(f"      <video:player_loc>{xml_escape(player_url)}</video:player_loc>")
                lines.append("    </video:video>")
        lines.append("  </url>")

    lines.append("</urlset>")

    with SITEMAP_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(lines) + "\n")


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_sources(files: list[str] | None) -> list[Path]:
    if not files:
        return sorted(
            path
            for path in RAW_DIR.iterdir()
            if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS
        )

    resolved: list[Path] = []
    for raw in files:
        candidate = Path(raw)
        if not candidate.is_absolute():
            if (Path.cwd() / candidate).exists():
                candidate = (Path.cwd() / candidate).resolve()
            elif (RAW_DIR / candidate).exists():
                candidate = (RAW_DIR / candidate).resolve()
            else:
                candidate = (ROOT / candidate).resolve()
        if candidate.is_file() and candidate.suffix.lower() in SUPPORTED_EXTENSIONS:
            resolved.append(candidate)
        else:
            print(f"[skip] Not a supported image file: {raw}", file=sys.stderr)
    return resolved


def process_images(force: bool = False, files: list[str] | None = None) -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    FULL_DIR.mkdir(parents=True, exist_ok=True)

    manifest = load_manifest()

    source_files = resolve_sources(files)
    if not source_files:
        save_sitemap(manifest)
        print(f"No supported images found in {RAW_DIR.relative_to(ROOT)}/. Synced sitemap.xml.")
        return 0

    by_full_path = {
        entry.get("full"): entry
        for entry in manifest
        if isinstance(entry, dict) and entry.get("full")
    }

    new_entries: list[dict[str, Any]] = []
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
                taken_at, exif_data = extract_exif_metadata(opened)
                rgb = to_rgb(opened)
        except Exception as exc:
            print(f"[skip] Failed to read {src.name}: {exc}", file=sys.stderr)
            continue

        full_img = resize_by_long_edge(rgb, FULL_LONG_EDGE)
        thumb_img = resize_by_width(rgb, THUMB_WIDTH)

        save_webp(full_img, full_path, FULL_QUALITY, icc_profile)
        save_webp(thumb_img, thumb_path, THUMB_QUALITY, icc_profile)

        full_w, full_h = full_img.size
        uploaded_at = now_utc_iso()

        if full_rel in by_full_path:
            existing = by_full_path[full_rel]
            existing["thumb"] = thumb_rel
            existing["width"] = full_w
            existing["height"] = full_h
            if taken_at or "taken_at" not in existing:
                existing["taken_at"] = taken_at
            if not existing.get("uploaded_at"):
                existing["uploaded_at"] = uploaded_at
            if exif_data or "exif" not in existing:
                existing["exif"] = exif_data
            updated += 1
            print(f"[updated] {src.name} -> {full_rel} ({full_w}x{full_h})")
        else:
            entry = {
                "thumb": thumb_rel,
                "full": full_rel,
                "alt": humanize_alt(src.stem),
                "width": full_w,
                "height": full_h,
                "taken_at": taken_at,
                "uploaded_at": uploaded_at,
                "exif": exif_data,
                "title": "",
                "description": "",
                "youtube": "",
                "link": "",
            }
            new_entries.append(entry)
            by_full_path[full_rel] = entry
            added += 1
            print(f"[added] {src.name} -> {full_rel} ({full_w}x{full_h})")

    if new_entries:
        manifest = new_entries + manifest

    if added or updated or not MANIFEST_PATH.exists():
        save_manifest(manifest)

    save_sitemap(manifest)

    print(f"Done. Added: {added}, Updated: {updated}, Skipped: {skipped}. Synced sitemap.xml.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Optimize images from _local/raw_exports/ into WebP thumbs & fulls and prepend to photos/photos.json."
    )
    parser.add_argument(
        "files",
        nargs="*",
        help="Optional specific image file(s) to process (defaults to all files in _local/raw_exports/).",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-encode already processed images and refresh their dimensions and EXIF metadata in photos/photos.json.",
    )
    args = parser.parse_args()
    return process_images(force=args.force, files=args.files)


if __name__ == "__main__":
    raise SystemExit(main())
