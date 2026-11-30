"""Image optimisation checks."""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote, urlsplit

from .. import http
from ..context import PageContext
from ..findings import Collector

POOR_ALT = {"image", "img", "photo", "picture", "foto", "immagine", "bild", "logo", "icon", "banner", "untitled", "placeholder"}
CAMERA_NAME = re.compile(r"^(img|dsc|dscn|dcim|pxl|photo|image|screenshot|screen shot|whatsapp image|untitled)[-_ ]?\d", re.I)
HASH_NAME = re.compile(r"^[a-f0-9]{16,}$|^\d{6,}$", re.I)
HEAVY_BYTES = 300 * 1024
TRACKING = re.compile(r"(facebook\.com/tr|google-analytics|doubleclick|pixel|/collect\?|bat\.bing)", re.I)


def _filename(url: str) -> str:
    return unquote(urlsplit(url).path.rsplit("/", 1)[-1])


def _ext(url: str) -> str:
    name = _filename(url).lower()
    return name.rsplit(".", 1)[-1] if "." in name else ""


def run(ctx: PageContext, c: Collector) -> dict:
    c.touch("images")
    p = ctx.rendered or ctx.page
    imgs = [i for i in p.images if i.url and not i.url.startswith("data:") and not TRACKING.search(i.url)]
    extras: dict = {"images_total": len(imgs), "image_sizes": []}
    if not imgs:
        c.ok("IMG-ALT-MISSING", "No content images on the page")
        return extras

    missing = [i for i in imgs if i.alt is None and i.role != "presentation"]
    if missing:
        c.add(
            "IMG-ALT-MISSING",
            f"{len(missing)} of {len(imgs)} images have no alt attribute.",
            [i.url for i in missing[:12]],
            severity="medium" if len(missing) / len(imgs) > 0.2 else "low",
        )
    else:
        c.ok("IMG-ALT-MISSING", f"All {len(imgs)} images have alt attributes")
    poor = [
        i for i in imgs
        if i.alt and (i.alt.strip().lower() in POOR_ALT or re.search(r"\.(jpe?g|png|gif|webp|avif|svg)$", i.alt.strip(), re.I) or CAMERA_NAME.match(i.alt.strip()))
    ]
    if poor:
        c.add("IMG-ALT-POOR", f"{len(poor)} image(s) have meaningless alt text.", [f'alt="{i.alt}" → {i.url}' for i in poor[:10]])

    no_dims = [i for i in imgs if not (i.width and i.height) and not _ext(i.url) == "svg"]
    if no_dims:
        c.add("IMG-DIMENSIONS", f"{len(no_dims)} of {len(imgs)} images lack width/height attributes.", [i.url for i in no_dims[:12]],
              severity="medium" if len(no_dims) >= 3 else "low")
    else:
        c.ok("IMG-DIMENSIONS", "All images declare width and height")

    first = imgs[0]
    if first.loading == "lazy":
        c.add("IMG-LAZY-LCP", "The first image on the page is lazy-loaded.", [f'<img src="{first.src}" loading="lazy">'])
    later = imgs[3:]
    if len(later) >= 3 and not any(i.loading == "lazy" for i in later):
        c.add("IMG-NO-LAZY", f"None of the {len(later)} images after the first three are lazy-loaded.", [i.url for i in later[:6]])

    legacy = [i for i in imgs if _ext(i.url) in ("jpg", "jpeg", "png", "gif", "bmp", "tif", "tiff") and not i.in_picture]
    if len(legacy) >= 2:
        c.add("IMG-FORMAT", f"{len(legacy)} images are JPEG/PNG/GIF without a WebP/AVIF alternative.", [i.url for i in legacy[:10]])

    bad_names = [i for i in imgs if CAMERA_NAME.match(_filename(i.url)) or HASH_NAME.match(_filename(i.url).rsplit(".", 1)[0])]
    if len(bad_names) >= 2:
        c.add("IMG-FILENAME", f"{len(bad_names)} image filenames are camera/hash names.", [_filename(i.url) for i in bad_names[:10]])

    # --- weight & broken (network) -----------------------------------------------
    if ctx.options.check_resources and ctx.options.html_override is None:
        sample = list(dict.fromkeys(i.url for i in imgs))[: ctx.options.max_resource_checks]
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda u: (u, *http.resource_size(u)), sample))
        heavy, broken = [], []
        for url, status, size, ctype in results:
            extras["image_sizes"].append({"url": url, "status": status, "bytes": size, "type": ctype})
            if status == 0 or status >= 400:
                broken.append(f"{url} → {'unreachable' if status == 0 else f'HTTP {status}'}")
            elif size and size > HEAVY_BYTES:
                heavy.append((size, url))
        if broken:
            c.add("IMG-BROKEN", f"{len(broken)} image(s) failed to load.", broken[:10])
        if heavy:
            heavy.sort(reverse=True)
            c.add("IMG-HEAVY", f"{len(heavy)} image(s) are over {HEAVY_BYTES // 1024} KB.", [f"{s / 1024:.0f} KB — {u}" for s, u in heavy[:10]],
                  severity="medium" if heavy[0][0] > 600 * 1024 else "low")
            big_no_srcset = [u for s, u in heavy if not next((i.srcset for i in imgs if i.url == u), None)]
            if big_no_srcset:
                c.add("IMG-RESPONSIVE", f"{len(big_no_srcset)} large image(s) have no srcset.", big_no_srcset[:8])
        else:
            c.ok("IMG-HEAVY", f"Checked {len(results)} image(s); none over {HEAVY_BYTES // 1024} KB")
    return extras
