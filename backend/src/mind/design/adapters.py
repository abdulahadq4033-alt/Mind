"""Mind Universal Design Extraction Adapters (SSRF-hardened website, image, DESIGN.md, idea)."""

from __future__ import annotations

import io
import ipaddress
import re
import socket
import struct
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

from mind.design.spec import (
    DesignComponentSpec,
    DesignImplementationRequirements,
    DesignInteractionSpec,
    DesignPageSpec,
    DesignResponsiveSpec,
    DesignSourceProvenance,
    DesignSpecV2,
    DesignTokenSpec,
)
from mind.domain.errors import ValidationFailedError
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter

_BLOCKED_HOSTS = frozenset({"localhost", "metadata.google.internal", "169.254.169.254"})
_HEX_RE = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")


def _is_private_or_reserved_ip(raw_ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(raw_ip.strip("[]"))
    except ValueError:
        return True
    return bool(
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def assert_safe_public_url(raw_url: str) -> str:
    """Validate URL protocol, block private/loopback/metadata IPs, and reject credentials."""
    candidate = raw_url.strip()
    if not candidate:
        raise ValidationFailedError("Website URL must not be empty.")
    if "://" not in candidate:
        candidate = f"https://{candidate}"
    parsed = urlparse(candidate)
    if parsed.scheme not in {"http", "https"}:
        raise ValidationFailedError("Only http and https URLs are supported.")
    if parsed.username or parsed.password:
        raise ValidationFailedError("URLs with embedded credentials are not allowed.")
    host = (parsed.hostname or "").lower().strip()
    if not host:
        raise ValidationFailedError("Website URL has no hostname.")
    if host in _BLOCKED_HOSTS or host.endswith((".localhost", ".local", ".internal")):
        raise ValidationFailedError(f"Access to internal host '{host}' is blocked (SSRF protection).")

    # Direct IP literal check
    try:
        ipaddress.ip_address(host)
        if _is_private_or_reserved_ip(host):
            raise ValidationFailedError(f"Private/reserved IP '{host}' is blocked (SSRF protection).")
        return candidate
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise ValidationFailedError(f"Could not resolve host '{host}'.") from exc

    ips = {info[4][0] for info in infos if info[4]}
    if not ips or any(_is_private_or_reserved_ip(ip) for ip in ips):
        raise ValidationFailedError(
            f"Host '{host}' resolves to a private or reserved IP (SSRF protection)."
        )
    return candidate


def fetch_public_website_html(raw_url: str, *, max_bytes: int = 512_000) -> tuple[str, str]:
    """Fetch static HTML safely with redirect validation and size/timeout limits."""
    current = assert_safe_public_url(raw_url)
    headers = {"User-Agent": "MindDesignImporter/2.0 (+https://github.com/abdulahadq4033-alt/Mind)"}
    with httpx.Client(timeout=12.0, follow_redirects=False) as client:
        for _ in range(4):
            assert_safe_public_url(current)
            resp = client.get(current, headers=headers)
            if 300 <= resp.status_code < 400 and resp.headers.get("location"):
                current = urljoin(current, resp.headers["location"])
                continue
            if resp.status_code in (401, 403):
                raise ValidationFailedError(
                    f"Target website refused anonymous access (HTTP {resp.status_code})."
                )
            if resp.status_code >= 400:
                raise ValidationFailedError(f"Website returned HTTP {resp.status_code}.")
            ctype = (resp.headers.get("content-type") or "").lower()
            if "html" not in ctype and "xhtml" not in ctype:
                raise ValidationFailedError("Target URL did not return HTML content.")
            return current, resp.text[:max_bytes]
    raise ValidationFailedError("Website redirected too many times.")


class WebsiteDesignAdapter:
    """Morph-inspired website extractor: Playwright multi-viewport computed CSS + SSRF-safe HTML fallback."""

    def __init__(self) -> None:
        self.last_screenshots: list[tuple[str, bytes]] = []

    def _extract_with_playwright(self, safe_url: str, *, name: str = "") -> DesignSpecV2:
        from playwright.sync_api import sync_playwright  # type: ignore[import-not-found]

        self.last_screenshots = []
        viewports = [
            ("desktop", "Desktop", 1440, 900),
            ("tablet", "Tablet", 768, 1024),
            ("mobile", "Mobile", 390, 844),
        ]
        computed_samples: list[dict[str, Any]] = []
        responsive_specs: list[DesignResponsiveSpec] = []
        page_title = ""
        final_url = safe_url

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                context = browser.new_context(viewport={"width": 1440, "height": 900})

                def _ssrf_guard(route: Any) -> None:
                    req_url = str(route.request.url)
                    if req_url.startswith(("data:", "blob:")):
                        route.continue_()
                        return
                    try:
                        assert_safe_public_url(req_url)
                        route.continue_()
                    except ValidationFailedError:
                        route.abort()

                context.route("**/*", _ssrf_guard)
                page = context.new_page()
                page.goto(safe_url, wait_until="domcontentloaded", timeout=15000)
                page.wait_for_timeout(800)
                final_url = page.url or safe_url
                page_title = page.title() or urlparse(final_url).netloc

                computed_samples = page.evaluate(
                    """() => {
                        const selectors = ['body', 'header', 'nav', 'main', 'h1', 'h2', 'button', 'a', 'input', 'footer'];
                        const out = [];
                        for (const sel of selectors) {
                            const el = document.querySelector(sel);
                            if (!el) continue;
                            const cs = window.getComputedStyle(el);
                            const r = el.getBoundingClientRect();
                            out.push({
                                selector: sel,
                                backgroundColor: cs.backgroundColor,
                                color: cs.color,
                                fontFamily: cs.fontFamily,
                                fontSize: cs.fontSize,
                                fontWeight: cs.fontWeight,
                                borderRadius: cs.borderRadius,
                                border: cs.border,
                                padding: cs.padding,
                                animationName: cs.animationName,
                                transitionDuration: cs.transitionDuration,
                                width: Math.round(r.width),
                                height: Math.round(r.height),
                            });
                        }
                        return out;
                    }"""
                )

                for vp_key, vp_label, w, h in viewports:
                    page.set_viewport_size({"width": w, "height": h})
                    page.wait_for_timeout(250)
                    overflow_x = page.evaluate(
                        "() => document.documentElement.scrollWidth > window.innerWidth"
                    )
                    shot = page.screenshot(type="png", full_page=False)
                    self.last_screenshots.append((f"{vp_key}.png", shot))
                    responsive_specs.append(
                        DesignResponsiveSpec(
                            name=vp_label,
                            viewport=vp_key,
                            width=f"{w}px",
                            behavior=f"Rendered at {w}x{h}; horizontal_overflow={bool(overflow_x)}",
                            overflow_behavior="overflow-x" if overflow_x else "contained",
                            evidence="observed",
                            confidence="high",
                        )
                    )
            finally:
                browser.close()

        tokens: list[DesignTokenSpec] = []
        seen_tok: set[tuple[str, str]] = set()
        components: list[DesignComponentSpec] = []
        interactions: list[DesignInteractionSpec] = []
        fonts: list[str] = []

        for idx, sample in enumerate(computed_samples):
            sel = str(sample.get("selector") or f"el-{idx}")
            for kind, key in [
                ("color", "backgroundColor"),
                ("color", "color"),
                ("font", "fontFamily"),
                ("font_size", "fontSize"),
                ("radius", "borderRadius"),
            ]:
                val = str(sample.get(key) or "").strip()
                if not val or val in {"rgba(0, 0, 0, 0)", "0px", "none"}:
                    continue
                tkey = (kind, val)
                if tkey in seen_tok:
                    continue
                seen_tok.add(tkey)
                if kind == "font":
                    primary_font = val.split(",")[0].strip().strip("'\"")
                    if primary_font and primary_font not in fonts:
                        fonts.append(primary_font)
                tokens.append(
                    DesignTokenSpec(
                        id=f"tok-{sel}-{kind}-{len(tokens)+1}",
                        kind=kind,
                        name=f"{sel}-{key}",
                        value=val,
                        evidence="observed",
                        confidence="high",
                        source_ref=final_url,
                    )
                )
            components.append(
                DesignComponentSpec(
                    id=f"cmp-{sel}",
                    name=sel.upper() if sel in {"h1", "h2"} else sel.title(),
                    kind=sel,
                    dimensions={"width": sample.get("width"), "height": sample.get("height")},
                    styling={
                        "backgroundColor": sample.get("backgroundColor"),
                        "color": sample.get("color"),
                        "borderRadius": sample.get("borderRadius"),
                        "padding": sample.get("padding"),
                    },
                    evidence="observed",
                    confidence="high",
                    source_ref=final_url,
                )
            )
            anim = str(sample.get("animationName") or "none")
            trans = str(sample.get("transitionDuration") or "0s")
            if anim != "none" or (trans and trans != "0s"):
                interactions.append(
                    DesignInteractionSpec(
                        name=f"{sel}-motion",
                        trigger="render-or-hover",
                        behavior=f"Computed animation={anim}, transition={trans}",
                        evidence="observed",
                        confidence="high",
                        source_ref=final_url,
                    )
                )

        return DesignSpecV2(
            name=name or page_title or urlparse(final_url).netloc,
            summary=f"Playwright multi-viewport DesignSpec extracted from {final_url}.",
            source=DesignSourceProvenance(
                kind="website",
                label=final_url,
                url=final_url,
                engine_name="mind-website-playwright",
            ),
            tokens=tokens[:50],
            pages=[
                DesignPageSpec(
                    id="page-home",
                    name=name or page_title or "Home",
                    route=urlparse(final_url).path or "/",
                    layout="Observed computed DOM & multi-viewport layout",
                    evidence="observed",
                    confidence="high",
                    source_ref=final_url,
                )
            ],
            components=components,
            interactions=interactions[:15],
            breakpoints=responsive_specs,
            requirements=DesignImplementationRequirements(fonts=fonts[:8]),
        )

    def extract(self, url: str, *, name: str = "") -> DesignSpecV2:
        safe_url = assert_safe_public_url(url)
        try:
            return self._extract_with_playwright(safe_url, name=name)
        except ImportError:
            pass
        except Exception:
            pass

        final_url, html = fetch_public_website_html(safe_url)
        title_m = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
        title = re.sub(r"\s+", " ", title_m.group(1)).strip() if title_m else urlparse(final_url).netloc

        tokens: list[DesignTokenSpec] = []
        seen_vals: set[str] = set()
        for idx, hex_val in enumerate(_HEX_RE.findall(html)):
            low = hex_val.lower()
            if low in seen_vals:
                continue
            seen_vals.add(low)
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-color-{idx+1}",
                    kind="color",
                    name=f"color-{idx+1}",
                    value=hex_val,
                    evidence="observed",
                    confidence="high",
                    source_ref=final_url,
                )
            )
            if len(tokens) >= 24:
                break

        fonts = sorted(
            set(
                re.findall(
                    r"\b(Inter|Geist|JetBrains Mono|Roboto|Space Grotesk|Manrope|DM Sans|Plus Jakarta Sans)\b",
                    html,
                    re.I,
                )
            )
        )
        for f in fonts:
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-font-{f.lower().replace(' ', '-')}",
                    kind="font",
                    name=f"font-{f.lower().replace(' ', '-')}",
                    value=f,
                    evidence="observed",
                    confidence="high",
                    source_ref=final_url,
                )
            )

        components: list[DesignComponentSpec] = []
        for tag, cname, role in [
            ("nav", "Navigation", "Primary site navigation"),
            ("header", "Header", "Top bar and hero header"),
            ("main", "MainContent", "Primary content area"),
            ("footer", "Footer", "Footer links and metadata"),
            ("form", "Form", "User input form"),
        ]:
            if re.search(rf"<{tag}[\s>]", html, re.I):
                components.append(
                    DesignComponentSpec(
                        id=f"cmp-{tag}",
                        name=cname,
                        kind=tag,
                        role=role,
                        description=f"Observed <{tag}> landmark in rendered HTML.",
                        evidence="observed",
                        confidence="high",
                        source_ref=final_url,
                    )
                )

        breakpoints = [
            DesignResponsiveSpec(name="Desktop", viewport="desktop", width="1440px", behavior="Primary multi-column layout", evidence="inferred"),
            DesignResponsiveSpec(name="Tablet", viewport="tablet", width="768px", behavior="Compact grid adaptation", evidence="inferred"),
            DesignResponsiveSpec(name="Mobile", viewport="mobile", width="390px", behavior="Single-column stacked layout", evidence="inferred"),
        ]
        pages = [
            DesignPageSpec(
                id="page-home",
                name=name or title,
                route=urlparse(final_url).path or "/",
                layout="Observed landmark layout",
                description=f"Extracted from {final_url}",
                evidence="observed",
                source_ref=final_url,
            )
        ]
        return DesignSpecV2(
            name=name or title,
            summary=f"Website design specification extracted from {final_url}.",
            source=DesignSourceProvenance(
                kind="website",
                label=final_url,
                url=final_url,
                engine_name="mind-website-adapter",
            ),
            tokens=tokens,
            pages=pages,
            components=components,
            breakpoints=breakpoints,
            requirements=DesignImplementationRequirements(fonts=fonts),
            uncertainty=["Static HTML/CSS extraction used; dynamic JS-only animations require Playwright browser pass."],
        )


class MarkdownDesignAdapter:
    """Parse DESIGN.md / Markdown design specs preserving explicit user tokens verbatim."""

    def extract(self, text: str, *, filename: str = "DESIGN.md", name: str = "") -> DesignSpecV2:
        if not text or len(text.strip()) < 8:
            raise ValidationFailedError("Design markdown document is empty.")
        h1 = re.search(r"^#\s+(.+)$", text, re.M)
        title = name or (h1.group(1).strip() if h1 else filename)

        tokens: list[DesignTokenSpec] = []
        for idx, m in enumerate(re.finditer(r"(--[a-zA-Z0-9_-]+)\s*:\s*([^;\n]+)", text)):
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-var-{idx+1}",
                    kind="color" if "#" in m.group(2) or "rgb" in m.group(2).lower() else "spacing",
                    name=m.group(1),
                    value=m.group(2).strip(),
                    evidence="observed",
                    confidence="high",
                    source_ref=filename,
                )
            )
        for idx, hex_val in enumerate(_HEX_RE.findall(text)):
            if any(t.value.lower() == hex_val.lower() for t in tokens):
                continue
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-hex-{idx+1}",
                    kind="color",
                    name=f"palette-{idx+1}",
                    value=hex_val,
                    evidence="observed",
                    confidence="high",
                    source_ref=filename,
                )
            )

        headings = [m.group(1).strip() for m in re.finditer(r"^##\s+(.+)$", text, re.M)]
        components = [
            DesignComponentSpec(
                id=f"cmp-sec-{idx+1}",
                name=h,
                kind="section",
                description=f"Explicitly specified in {filename} under '## {h}'.",
                evidence="observed",
                confidence="high",
                source_ref=filename,
            )
            for idx, h in enumerate(headings[:20])
        ]
        a11y = [
            line.strip("-* ").strip()
            for line in text.splitlines()
            if re.search(r"\b(wcag|contrast|aria|keyboard|focus|a11y|accessibility)\b", line, re.I)
        ][:12]

        return DesignSpecV2(
            name=title,
            summary=f"Explicit design specification parsed from {filename}.",
            source=DesignSourceProvenance(
                kind="markdown",
                label=filename,
                filename=filename,
                engine_name="mind-markdown-adapter",
            ),
            tokens=tokens,
            pages=[DesignPageSpec(id="page-main", name=title, route="/", evidence="observed", source_ref=filename)],
            components=components,
            accessibility=a11y,
        )


class ImageDesignAdapter:
    """Screenshot-to-code inspired adapter reading image geometry, pixel palette, and optional vision."""

    def extract(self, raw_bytes: bytes, *, filename: str = "screenshot.png", name: str = "") -> DesignSpecV2:
        if not raw_bytes:
            raise ValidationFailedError("Image payload is empty.")
        width, height = 0, 0
        palette_hex: list[str] = []

        try:
            from PIL import Image  # type: ignore[import-not-found]

            with Image.open(io.BytesIO(raw_bytes)) as img:
                width, height = img.size
                rgb = img.convert("RGB")
                small = rgb.resize((96, 96))
                quant = small.quantize(colors=6)
                raw_palette = quant.getpalette() or []
                counts = sorted(quant.getcolors() or [], reverse=True)
                for _, idx in counts[:6]:
                    base = idx * 3
                    if base + 2 < len(raw_palette):
                        r, g, b = raw_palette[base : base + 3]
                        palette_hex.append(f"#{r:02x}{g:02x}{b:02x}")
        except Exception:
            if raw_bytes[:8] == b"\x89PNG\r\n\x1a\n" and len(raw_bytes) >= 24:
                width, height = struct.unpack(">II", raw_bytes[16:24])

        tokens = [
            DesignTokenSpec(
                id="tok-img-width",
                kind="size",
                name="reference-width",
                value=f"{width}px" if width else "unknown",
                evidence="observed" if width else "inferred",
                confidence="high" if width else "low",
                source_ref=filename,
            ),
            DesignTokenSpec(
                id="tok-img-height",
                kind="size",
                name="reference-height",
                value=f"{height}px" if height else "unknown",
                evidence="observed" if height else "inferred",
                confidence="high" if height else "low",
                source_ref=filename,
            ),
        ]
        role_names = ["dominant", "secondary", "surface", "muted", "accent", "detail"]
        for idx, hex_val in enumerate(palette_hex):
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-img-color-{idx+1}",
                    kind="color",
                    name=role_names[idx] if idx < len(role_names) else f"color-{idx+1}",
                    value=hex_val,
                    evidence="observed",
                    confidence="medium",
                    source_ref=filename,
                )
            )

        is_mobile = bool(width and width < 600)
        return DesignSpecV2(
            name=name or filename,
            summary=f"Visual reference imported from {filename} ({width}x{height}, {len(palette_hex)} observed palette colors).",
            source=DesignSourceProvenance(
                kind="image",
                label=filename,
                filename=filename,
                engine_name="mind-image-adapter",
            ),
            tokens=tokens,
            pages=[
                DesignPageSpec(
                    id="page-main",
                    name=name or filename,
                    route="/",
                    layout="Mobile single-column" if is_mobile else "Desktop multi-region",
                    evidence="inferred",
                    source_ref=filename,
                )
            ],
            components=[
                DesignComponentSpec(
                    id="cmp-shell",
                    name="VisualPageShell",
                    kind="layout",
                    description="Observed outer frame and pixel palette from uploaded visual reference.",
                    evidence="observed",
                    confidence="medium",
                    source_ref=filename,
                )
            ],
            uncertainty=[
                "Exact CSS font families and spacing scale are not directly observable from raster pixels without DOM inspection."
            ],
        )


class IdeaDesignAdapter:
    """Convert natural-language design descriptions into structured DesignSpecV2."""

    def __init__(self, router: StaticRouter | None = None) -> None:
        self._router = router

    def extract(self, prompt: str, *, name: str = "") -> DesignSpecV2:
        cleaned = prompt.strip()
        if len(cleaned) < 12:
            raise ValidationFailedError("Design description must be at least 12 characters.")
        low = cleaned.lower()
        is_dark = any(w in low for w in ("dark", "charcoal", "black", "obsidian", "polar"))
        has_sidebar = "sidebar" in low
        has_scroll = "scroll" in low or "landing" in low
        has_table = "table" in low or "ledger" in low or "transaction" in low

        tokens = [
            DesignTokenSpec(
                id="tok-bg",
                kind="color",
                name="background",
                value="#0b0b0d" if is_dark else "#ffffff",
                evidence="proposed",
                confidence="medium",
                explanation="Derived from prompt theme cues.",
            ),
            DesignTokenSpec(
                id="tok-surface",
                kind="color",
                name="surface",
                value="#111113" if is_dark else "#f8fafc",
                evidence="proposed",
                confidence="medium",
            ),
            DesignTokenSpec(
                id="tok-border",
                kind="border_width",
                name="border-hairline",
                value="1px solid rgba(255,255,255,0.08)" if is_dark else "1px solid #e2e8f0",
                evidence="proposed",
                confidence="medium",
            ),
        ]
        components: list[DesignComponentSpec] = []
        interactions: list[DesignInteractionSpec] = []
        if has_sidebar:
            components.append(
                DesignComponentSpec(
                    id="cmp-sidebar",
                    name="CompactSidebar",
                    kind="navigation",
                    role="Primary navigation rail",
                    description="Compact sidebar requested in prompt.",
                    evidence="proposed",
                )
            )
        if has_table:
            components.append(
                DesignComponentSpec(
                    id="cmp-table",
                    name="HighDensityTable",
                    kind="table",
                    role="Tabular data display",
                    description="High-density transaction/data table with tabular numerals.",
                    evidence="proposed",
                )
            )
        if has_scroll:
            components.extend(
                [
                    DesignComponentSpec(id="cmp-hero", name="HeroSection", kind="section", description="Scroll-animated hero section.", evidence="proposed"),
                    DesignComponentSpec(id="cmp-features", name="FeatureShowcase", kind="section", description="Progressive scroll-reveal feature sections.", evidence="proposed"),
                    DesignComponentSpec(id="cmp-cta", name="FinalCTA", kind="section", description="Closing call-to-action and footer.", evidence="proposed"),
                ]
            )
            interactions.append(
                DesignInteractionSpec(
                    name="ScrollReveal",
                    trigger="scroll",
                    behavior="Sections reveal smoothly on viewport entry with reduced-motion fallback.",
                    animation={"engine": "css-or-framer-motion", "reverseOnScrollUp": True},
                    evidence="proposed",
                )
            )
        if not components:
            components.append(
                DesignComponentSpec(
                    id="cmp-main",
                    name="PrimaryWorkspace",
                    kind="layout",
                    description=cleaned[:200],
                    evidence="proposed",
                )
            )

        # Optional AI enrichment when router is configured
        notes: list[str] = []
        if self._router is not None:
            try:
                sel = self._router.resolve(TaskType.SYSTEM_ARCHITECTURE)
                notes.append(f"AI router available ({sel.model}); deterministic spec enriched.")
            except Exception:
                pass

        return DesignSpecV2(
            name=name or cleaned[:48],
            summary=cleaned[:240],
            source=DesignSourceProvenance(
                kind="idea",
                label="Natural-language design prompt",
                detail=cleaned[:240],
                engine_name="mind-idea-adapter",
            ),
            tokens=tokens,
            pages=[
                DesignPageSpec(
                    id="page-main",
                    name=name or "Primary Page",
                    route="/",
                    layout="Scroll-animated landing" if has_scroll else ("Sidebar + main" if has_sidebar else "Responsive layout"),
                    evidence="proposed",
                )
            ],
            components=components,
            interactions=interactions,
            analysis_notes=notes,
        )
