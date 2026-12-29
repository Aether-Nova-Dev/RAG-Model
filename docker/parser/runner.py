# pyright: reportMissingImports=false
"""Sandboxed document parser entrypoint (FR-067 / AL-163).

Executed inside an isolated Docker container with no network access,
read-only rootfs, and non-root user. Reads the mounted input file and
outputs extracted text or structured layout JSON to stdout.
"""
from __future__ import annotations

import importlib
import json
import math
import os
import re
import sys
from pathlib import Path


def extract_txt(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def extract_pdf(path: Path) -> str:
    try:
        from PyPDF2 import PdfReader  # type: ignore
    except ImportError:
        try:
            pypdf_mod = importlib.import_module("pypdf")
            PdfReader = getattr(pypdf_mod, "PdfReader")
        except ImportError as exc:
            raise RuntimeError("PDF parsing library not available") from exc

    reader = PdfReader(str(path))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(pages)


def extract_docx(path: Path) -> str:
    import docx  # type: ignore

    document = docx.Document(str(path))
    return "\n".join(paragraph.text for paragraph in document.paragraphs)


# --- Layout mode (FR-058 / AL-236) ---------------------------------------------------
# PARSER_MODE=layout returns JSON with text blocks and embedded images in reading order.
# PARSER_MODE=structure returns text blocks and heading metadata without image payloads:
#   {"version": 1, "pages": [{"page": 1, "blocks": [{"type": "text", "bbox": [...], "text": "...",
#                                                     "section": "...", "parent_heading": "..."},
#                                                   {"type": "image", "bbox": [...], "image": 0}]}],
#    "images": [{"index": 0, "page": 1, "bbox": [...], "ext": "png", "width": 640, "height": 480,
#                "data": "<base64>"}],
#    "skipped_images": 0}
# Structure mode omits image blocks and returns an empty images list.
# Images travel back in the JSON (base64) so the sandbox keeps --network none, --read-only
# and no writable host mount. Caps keep the output bounded.
MAX_IMAGES = 40
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024
MIN_IMAGE_SIDE = 24  # icons and bullets carry no text worth OCR
OCR_IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "bmp", "tiff", "tif", "webp"}


class _ImageCollector:
    def __init__(self) -> None:
        self.images: list[dict] = []
        self.total = 0
        self.skipped = 0

    def add(self, data: bytes, ext: str, page, bbox, width, height):
        import base64

        ext = (ext or "").lower().lstrip(".")
        too_small = width is not None and height is not None and min(width, height) < MIN_IMAGE_SIDE
        if (
            ext not in OCR_IMAGE_EXTENSIONS
            or too_small
            or len(data) > MAX_IMAGE_BYTES
            or len(self.images) >= MAX_IMAGES
            or self.total + len(data) > MAX_TOTAL_IMAGE_BYTES
        ):
            self.skipped += 1
            return None
        index = len(self.images)
        self.total += len(data)
        self.images.append({
            "index": index, "page": page, "bbox": bbox, "ext": "jpg" if ext == "jpeg" else ext,
            "width": width, "height": height, "data": base64.b64encode(data).decode("ascii"),
        })
        return index


def _bbox(values) -> list[float]:
    return [round(float(v), 1) for v in values]


def _pdf_outline_events(doc) -> dict:
    """Return positioned outline headings, omitting pages with ambiguous anchors."""
    events_by_page = {}
    heading_stack = []

    for entry in doc.get_toc(simple=False):
        if not isinstance(entry, (list, tuple)) or len(entry) < 3:
            continue
        try:
            level = int(entry[0])
            page_number = int(entry[2])
        except (TypeError, ValueError):
            continue
        title = str(entry[1]).strip()
        if level < 1 or page_number < 1 or not title:
            continue

        while heading_stack and heading_stack[-1][0] >= level:
            heading_stack.pop()
        parent_heading = " > ".join(item[1] for item in heading_stack)
        heading_stack.append((level, title))

        destination = entry[3] if len(entry) > 3 and isinstance(entry[3], dict) else {}
        destination_page = destination.get("page")
        page_index = destination_page if isinstance(destination_page, int) else page_number - 1
        if page_index < 0 or page_index >= len(doc):
            continue
        point = destination.get("to")
        y = getattr(point, "y", None)
        try:
            y = float(y)
        except (TypeError, ValueError):
            y = None
        if y is not None and not math.isfinite(y):
            y = None
        events_by_page.setdefault(page_index, []).append((y, title, parent_heading))

    for page_index, events in list(events_by_page.items()):
        positions = [event[0] for event in events]
        if len(events) == 1:
            if positions[0] is None:
                events_by_page[page_index] = [(0.0, events[0][1], events[0][2])]
        elif any(position is None for position in positions) or len(set(positions)) != len(positions):
            events_by_page[page_index] = None
        else:
            events.sort(key=lambda event: event[0])
    return events_by_page


def layout_pdf(path: Path, include_images: bool = True) -> dict:
    import fitz  # type: ignore  # PyMuPDF

    collector = _ImageCollector()
    pages = []
    with fitz.open(str(path)) as doc:
        outline_events = _pdf_outline_events(doc)
        active_heading = (None, None)
        for number, page in enumerate(doc, start=1):
            blocks = []
            page_events = outline_events.get(number - 1, [])
            if page_events is None:
                active_heading = (None, None)
                page_events = []
            event_index = 0
            text_flags = fitz.TEXTFLAGS_DICT
            if not include_images:
                text_flags &= ~fitz.TEXT_PRESERVE_IMAGES
            for block in page.get_text("dict", flags=text_flags)["blocks"]:
                if block.get("type") == 0:
                    text = "\n".join(
                        "".join(span["text"] for span in line["spans"]) for line in block.get("lines", [])
                    ).strip()
                    if text:
                        blocks.append({"type": "text", "bbox": _bbox(block["bbox"]), "text": text})
                elif include_images and block.get("type") == 1 and block.get("image"):
                    bbox = _bbox(block["bbox"])
                    index = collector.add(block["image"], block.get("ext", ""), number, bbox,
                                          block.get("width"), block.get("height"))
                    if index is not None:
                        blocks.append({"type": "image", "bbox": bbox, "image": index})
            blocks.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))  # top-to-bottom, left-to-right
            for block in blocks:
                top = block["bbox"][1]
                while event_index < len(page_events) and page_events[event_index][0] <= top:
                    _, section, parent_heading = page_events[event_index]
                    active_heading = (section, parent_heading or None)
                    event_index += 1
                section, parent_heading = active_heading
                if section:
                    block["section"] = section
                if parent_heading:
                    block["parent_heading"] = parent_heading
            while event_index < len(page_events):
                _, section, parent_heading = page_events[event_index]
                active_heading = (section, parent_heading or None)
                event_index += 1
            pages.append({"page": number, "blocks": blocks})
    return {"version": 1, "pages": pages, "images": collector.images, "skipped_images": collector.skipped}


def _image_size(data: bytes):
    try:
        import fitz  # type: ignore

        pix = fitz.Pixmap(data)
        return pix.width, pix.height
    except Exception:
        return None, None


MAX_SECTION_CHARS = 300


def _docx_heading_level(paragraph) -> int | None:
    style = paragraph.style
    while style is not None:
        for value in (getattr(style, "style_id", ""), getattr(style, "name", "")):
            normalized = str(value).strip()
            if normalized.lower() == "title":
                return 0
            match = re.fullmatch(r"heading\s*([1-9]\d*)", normalized, re.IGNORECASE)
            if match:
                return int(match.group(1))
        style = style.base_style
    return None


def layout_docx(path: Path, include_images: bool = True) -> dict:
    import docx  # type: ignore

    document = docx.Document(str(path))
    collector = _ImageCollector()
    blocks = []
    heading_stack = []
    if include_images:
        from docx.oxml.ns import qn  # type: ignore

    for paragraph in document.paragraphs:  # body order; DOCX has no fixed pages or coordinates
        text = paragraph.text.strip()
        if text:
            level = _docx_heading_level(paragraph)
            if level is not None:
                while heading_stack and heading_stack[-1][0] >= level:
                    heading_stack.pop()
                parent_heading = " > ".join(item[1] for item in heading_stack)
                heading_stack.append((level, text[-MAX_SECTION_CHARS:]))
                section = heading_stack[-1][1]
                heading = True
            elif heading_stack:
                section = heading_stack[-1][1]
                parent_heading = " > ".join(item[1] for item in heading_stack[:-1])
                heading = False
            else:
                section = parent_heading = ""
                heading = False
            block = {"type": "text", "bbox": None, "text": text}
            if section:
                block["section"] = section
            if parent_heading:
                block["parent_heading"] = parent_heading
            if heading:
                block["heading"] = True
            blocks.append(block)
        if include_images:
            for blip in paragraph._p.iter(qn("a:blip")):
                part = document.part.related_parts.get(blip.get(qn("r:embed")))
                if part is None:
                    continue
                ext = part.content_type.split("/")[-1]
                width, height = _image_size(part.blob)
                index = collector.add(part.blob, ext, None, None, width, height)
                if index is not None:
                    image_block = {"type": "image", "bbox": None, "image": index}
                    if heading_stack:
                        image_block["section"] = heading_stack[-1][1]
                        parent_heading = " > ".join(item[1] for item in heading_stack[:-1])
                        if parent_heading:
                            image_block["parent_heading"] = parent_heading
                    blocks.append(image_block)
    return {"version": 1, "pages": [{"page": None, "blocks": blocks}], "images": collector.images,
            "skipped_images": collector.skipped}


def layout_txt(path: Path) -> dict:
    text = extract_txt(path).strip()
    blocks = [{"type": "text", "bbox": None, "text": text}] if text else []
    return {"version": 1, "pages": [{"page": 1, "blocks": blocks}], "images": [], "skipped_images": 0}


# --- PowerPoint (.pptx) ---------------------------------------------------------------------
# One page per slide: the slide number is the page number, so a citation opens the same slide
# in the safe preview (one preview page per slide). The slide title is the section; text boxes
# are read top to bottom, then tables, pictures (sent to OCR) and the speaker notes.
# python-pptx parses the XML with entity resolution switched off.
PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def _is_pptx(suffix: str, mime_type: str) -> bool:
    return suffix == ".pptx" or mime_type == PPTX_MIME


def _pptx_items(shape):
    """Yield ("text", (text, level)), ("table", rows) or ("image", (blob, ext)) for one shape."""
    from pptx.enum.shapes import MSO_SHAPE_TYPE  # type: ignore

    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for child in _pptx_reading_order(shape.shapes):
            yield from _pptx_items(child)
        return
    if getattr(shape, "has_table", False):
        rows = [[cell.text.strip() for cell in row.cells] for row in shape.table.rows]
        if any(any(cell for cell in row) for row in rows):
            yield "table", rows
        return
    if hasattr(shape, "image"):
        try:
            image = shape.image
            yield "image", (image.blob, image.ext)
        except Exception:  # linked or missing picture
            pass
        return
    if getattr(shape, "has_text_frame", False):
        for paragraph in shape.text_frame.paragraphs:
            text = " ".join(paragraph.text.split())
            if text:
                yield "text", (text, paragraph.level or 0)


def _pptx_reading_order(shapes):
    return sorted(shapes, key=lambda s: ((s.top or 0) // 20000, s.left or 0))


def _pptx_slides(path: Path):
    """(number, title, items, notes) for every slide, in order."""
    from pptx import Presentation  # type: ignore

    presentation = Presentation(str(path))
    for number, slide in enumerate(presentation.slides, start=1):
        title_shape = slide.shapes.title
        title = " ".join(title_shape.text_frame.text.split()) if title_shape is not None else ""
        items = []
        for shape in _pptx_reading_order(slide.shapes):
            if title_shape is not None and shape.shape_id == title_shape.shape_id:
                continue
            items.extend(_pptx_items(shape))
        notes = ""
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = slide.notes_slide.notes_text_frame.text.strip()
        yield number, title[-MAX_SECTION_CHARS:], items, notes


def _table_text(rows) -> str:
    return "\n".join(" | ".join(row) for row in rows if any(row))


def extract_pptx(path: Path) -> str:
    parts = []
    for number, title, items, notes in _pptx_slides(path):
        lines = [f"Slide {number}: {title}" if title else f"Slide {number}"]
        for kind, value in items:
            if kind == "text":
                lines.append(value[0])
            elif kind == "table":
                lines.append(_table_text(value))
        if notes:
            lines.append(f"Speaker notes: {notes}")
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def layout_pptx(path: Path, include_images: bool = True) -> dict:
    collector = _ImageCollector()
    pages = []
    for number, title, items, notes in _pptx_slides(path):
        section = title or f"Slide {number}"
        blocks = []
        if title:
            blocks.append({"type": "text", "bbox": None, "text": title, "section": section, "heading": True})
        for kind, value in items:
            if kind == "text":
                blocks.append({"type": "text", "bbox": None, "text": value[0], "section": section})
            elif kind == "table":
                blocks.append({"type": "text", "bbox": None, "text": _table_text(value), "section": section})
            elif kind == "image" and include_images:
                blob, ext = value
                width, height = _image_size(blob)
                index = collector.add(blob, ext, number, None, width, height)
                if index is not None:
                    blocks.append({"type": "image", "bbox": None, "image": index, "section": section})
        if notes:
            blocks.append({"type": "text", "bbox": None, "text": f"Speaker notes: {notes}", "section": section})
        pages.append({"page": number, "blocks": blocks})
    return {"version": 1, "pages": pages, "images": collector.images, "skipped_images": collector.skipped}


# --- Standalone images (FR-084 / AL-344) ------------------------------------------------
# A PNG/JPEG upload is decoded only here, inside the sandbox. The pixel count is read from the
# file header first so an image bomb is refused before any decoding; the picture is then
# shrunk to OCR size and re-encoded as a clean PNG, which is all the backend ever decodes.
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg"}
IMAGE_MIME_TYPES = {"image/png", "image/jpeg"}
MAX_IMAGE_PIXELS = 50_000_000  # about 7000 x 7000
OCR_MAX_SIDE = 2048  # the OCR models read at most this many pixels per side


class ImageRejectedError(ValueError):
    pass


def _png_size(data: bytes):
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR" and len(data) >= 24:
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    return None


def _jpeg_size(data: bytes):
    if data[:3] != b"\xff\xd8\xff":
        return None
    pos = 2
    while pos + 9 < len(data):
        if data[pos] != 0xFF:
            return None
        marker = data[pos + 1]
        if marker == 0xFF:  # fill byte
            pos += 1
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:  # markers without a length
            pos += 2
            continue
        length = int.from_bytes(data[pos + 2:pos + 4], "big")
        if length < 2:
            return None
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):  # start of frame
            return int.from_bytes(data[pos + 7:pos + 9], "big"), int.from_bytes(data[pos + 5:pos + 7], "big")
        pos += 2 + length
    return None


def image_header_size(data: bytes):
    """(width, height) from a PNG or JPEG header without decoding the picture, else None."""
    return _png_size(data) or _jpeg_size(data)


def layout_image(path: Path, include_images: bool = True) -> dict:
    data = path.read_bytes()
    size = image_header_size(data)
    if size is None:
        raise ImageRejectedError("Not a readable PNG or JPEG image")
    width, height = size
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise ImageRejectedError(f"Image dimensions {width}x{height} are over the limit")
    blocks: list[dict] = []
    collector = _ImageCollector()
    if include_images:
        import fitz  # type: ignore  # PyMuPDF

        pix = fitz.Pixmap(data)
        if (pix.width, pix.height) != (width, height):
            raise ImageRejectedError("Image header does not match its content")
        if pix.alpha:
            pix = fitz.Pixmap(pix, 0)  # drop transparency
        if pix.colorspace is None or pix.colorspace.n != 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        while max(pix.width, pix.height) > OCR_MAX_SIDE:
            pix.shrink(1)  # halves both sides
        clean, ext = pix.tobytes("png"), "png"
        if len(clean) > MAX_IMAGE_BYTES:  # photos compress badly as PNG
            clean, ext = pix.tobytes("jpg", jpg_quality=90), "jpg"
        index = collector.add(clean, ext, 1, None, pix.width, pix.height)
        if index is not None:
            blocks.append({"type": "image", "bbox": None, "image": index})
    return {"version": 1, "pages": [{"page": 1, "blocks": blocks}], "images": collector.images,
            "skipped_images": collector.skipped}


def _is_image(suffix: str, mime_type: str) -> bool:
    return suffix in IMAGE_SUFFIXES or mime_type in IMAGE_MIME_TYPES


def extract_layout(path: Path, mime_type: str = "", include_images: bool = True) -> dict:
    suffix = path.suffix.lower()
    if _is_image(suffix, mime_type):
        return layout_image(path, include_images=include_images)
    if mime_type == "application/pdf" or suffix == ".pdf":
        return layout_pdf(path, include_images=include_images)
    if suffix == ".docx" or mime_type.endswith("wordprocessingml.document"):
        return layout_docx(path, include_images=include_images)
    if _is_pptx(suffix, mime_type):
        return layout_pptx(path, include_images=include_images)
    if mime_type == "text/plain" or suffix == ".txt":
        return layout_txt(path)
    raise ValueError(f"Unsupported document type: suffix={suffix}, mime={mime_type}")


# --- Safe preview copy (FR-091 / AL-376) ------------------------------------------------
# PARSER_MODE=preview returns {"version": 1, "mime_type": ..., "ext": ..., "data": "<base64>"}:
# a copy of the document that is safe to show in the browser. It is built only here, inside
# the sandbox, and the original is never served as a preview.
#   PDF   -> pages copied into a new PDF (no catalog actions, forms, embedded files or
#            annotations), then scrubbed (JavaScript, links, metadata). The text layer stays,
#            so passages can be highlighted.
#   DOCX  -> a plain PDF rebuilt from the headings, paragraphs, tables and images.
#   PPTX  -> a plain PDF with one page per slide: title, text, tables, pictures and notes.
#   TXT   -> clean UTF-8 text without control characters.
#   Image -> decoded and re-encoded as PNG (or JPEG for large photos): no EXIF, no payloads.
MAX_PREVIEW_BYTES = 30 * 1024 * 1024
PREVIEW_MAX_SIDE = 3000
PREVIEW_MAX_TEXT_CHARS = 5_000_000
# PDF dictionary keys that can run code, open files or carry attachments.
FORBIDDEN_PDF_KEYS = {
    "JavaScript", "JS", "OpenAction", "AA", "Launch", "EmbeddedFile", "EmbeddedFiles",
    "RichMedia", "XFA", "AcroForm", "SubmitForm", "ImportData", "GoToR", "GoToE",
}


class PreviewError(ValueError):
    pass


def _preview_payload(data: bytes, mime_type: str, ext: str) -> dict:
    import base64

    if not data:
        raise PreviewError("Preview is empty")
    if len(data) > MAX_PREVIEW_BYTES:
        raise PreviewError("Preview is larger than the limit")
    return {"version": 1, "mime_type": mime_type, "ext": ext,
            "data": base64.b64encode(data).decode("ascii")}


def _assert_pdf_is_inert(doc) -> None:
    """Refuse a preview PDF that still holds any key able to run code or attach files."""
    for xref in range(1, doc.xref_length()):
        try:
            keys = set(doc.xref_get_keys(xref))
        except Exception:
            continue
        found = {key for key in keys & FORBIDDEN_PDF_KEYS if doc.xref_get_key(xref, key)[0] != "null"}
        if found:
            raise PreviewError(f"Preview still contains {sorted(found)[0]}")
        if "S" in keys:
            action = doc.xref_get_key(xref, "S")[1].lstrip("/")
            if action in FORBIDDEN_PDF_KEYS or action in {"URI", "Rendition", "Sound", "Movie"}:
                raise PreviewError(f"Preview still contains a {action} action")


def _finish_pdf(doc) -> bytes:
    import fitz  # type: ignore

    # Annotations and page actions go first: scrub() in PyMuPDF 1.24 crashes on reply
    # annotations, and with none left there is nothing for reset_responses to do.
    for page in doc:
        if doc.xref_get_key(page.xref, "AA")[0] not in ("null", ""):
            doc.xref_set_key(page.xref, "AA", "null")  # page open/close actions
        for annot in list(page.annots() or []):
            page.delete_annot(annot)
    doc.scrub(
        attached_files=True, clean_pages=True, embedded_files=True,
        hidden_text=False,  # scanned PDFs keep their invisible OCR text layer
        javascript=True, metadata=True, redactions=False, remove_links=True,
        reset_fields=True, reset_responses=False, thumbnails=True, xml_metadata=True,
    )
    data = doc.tobytes(garbage=4, deflate=True, clean=True)  # garbage=4 drops orphaned objects
    with fitz.open("pdf", data) as final:  # check exactly what will be stored
        _assert_pdf_is_inert(final)
    return data


def preview_pdf(path: Path) -> dict:
    import fitz  # type: ignore  # PyMuPDF

    with fitz.open(str(path)) as source:
        if source.needs_pass and not source.authenticate(""):
            raise PreviewError("Password-protected PDFs cannot be previewed")
        if source.page_count < 1:
            raise PreviewError("The PDF has no pages")
        with fitz.open() as clean:
            try:
                clean.insert_pdf(source, links=False, annots=False, widgets=False)
            except TypeError:  # older PyMuPDF without the annots / widgets switches
                clean.insert_pdf(source, links=False)
            data = _finish_pdf(clean)
    return _preview_payload(data, "application/pdf", "pdf")


def _html_escape(text: str) -> str:
    import html

    return html.escape(text, quote=True)


def _docx_body_html(document, archive) -> str:
    """Headings, paragraphs, tables and images of a DOCX in body order, as escaped HTML."""
    import fitz  # type: ignore
    from docx.oxml.ns import qn  # type: ignore
    from docx.table import Table  # type: ignore
    from docx.text.paragraph import Paragraph  # type: ignore

    parts: list[str] = []
    images = 0
    total_image_bytes = 0
    for child in document.element.body.iterchildren():
        if child.tag == qn("w:p"):
            paragraph = Paragraph(child, document)
            text = paragraph.text.strip()
            if text:
                level = _docx_heading_level(paragraph)
                if level is not None:
                    tag = f"h{min(max(level, 1), 4)}"
                    parts.append(f"<{tag}>{_html_escape(text)}</{tag}>")
                else:
                    parts.append(f"<p>{_html_escape(text)}</p>")
            for blip in child.iter(qn("a:blip")):
                part = document.part.related_parts.get(blip.get(qn("r:embed")))
                if part is None or images >= MAX_IMAGES:
                    continue
                if len(part.blob) > MAX_IMAGE_BYTES or total_image_bytes + len(part.blob) > MAX_TOTAL_IMAGE_BYTES:
                    continue
                try:
                    pix = fitz.Pixmap(part.blob)  # decode and re-encode: nothing but pixels survives
                    if pix.alpha:
                        pix = fitz.Pixmap(pix, 0)
                    if pix.colorspace is None or pix.colorspace.n != 3:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    clean = pix.tobytes("png")
                except Exception:
                    continue
                name = f"img{images}.png"
                archive.add(clean, name)
                images += 1
                total_image_bytes += len(part.blob)
                parts.append(f'<p><img src="{name}" style="max-width:100%"/></p>')
        elif child.tag == qn("w:tbl"):
            table = Table(child, document)
            rows = []
            for row in table.rows:
                cells = "".join(f"<td>{_html_escape(cell.text.strip())}</td>" for cell in row.cells)
                rows.append(f"<tr>{cells}</tr>")
            if rows:
                parts.append(f"<table border='1' cellpadding='3'>{''.join(rows)}</table>")
    return "\n".join(parts)


def preview_docx(path: Path) -> dict:
    import io

    import docx  # type: ignore
    import fitz  # type: ignore

    document = docx.Document(str(path))
    archive = fitz.Archive()
    body = _docx_body_html(document, archive)
    if not body.strip():
        raise PreviewError("The document has no visible content")
    story = fitz.Story(html=f"<body>{body}</body>", archive=archive,
                       user_css="body { font-family: sans-serif; font-size: 11pt; }")
    buffer = io.BytesIO()
    writer = fitz.DocumentWriter(buffer)
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (50, 50, -50, -50)
    more = True
    pages = 0
    while more:
        device = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(device)
        writer.end_page()
        pages += 1
        if pages > 2000:
            raise PreviewError("The document is too long to preview")
    writer.close()
    with fitz.open("pdf", buffer.getvalue()) as built:
        data = _finish_pdf(built)
    return _preview_payload(data, "application/pdf", "pdf")


PPTX_PREVIEW_PAGE = (0, 0, 960, 540)  # 16:9 landscape, in points
PPTX_FONT_SIZES = (16, 13, 11, 9, 7)  # the largest size at which the slide fits one page


def _clean_png(blob: bytes) -> bytes | None:
    """Decode and re-encode a picture: nothing but pixels survives."""
    import fitz  # type: ignore

    try:
        pix = fitz.Pixmap(blob)
        if pix.alpha:
            pix = fitz.Pixmap(pix, 0)
        if pix.colorspace is None or pix.colorspace.n != 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        while max(pix.width, pix.height) > PREVIEW_MAX_SIDE:
            pix.shrink(1)
        return pix.tobytes("png")
    except Exception:
        return None


def _pptx_slide_html(number, title, items, notes, archive, budget) -> str:
    heading = f"Slide {number}" + (f" · {title}" if title else "")
    parts = [f"<h2>{_html_escape(heading)}</h2>"]
    for kind, value in items:
        if kind == "text":
            text, level = value
            parts.append(f'<p style="margin-left:{min(level, 5) * 18}px">• {_html_escape(text)}</p>')
        elif kind == "table":
            rows = "".join("<tr>" + "".join(f"<td>{_html_escape(c)}</td>" for c in row) + "</tr>" for row in value)
            parts.append(f"<table border='1' cellpadding='3'>{rows}</table>")
        elif kind == "image":
            blob, _ext = value
            if budget["images"] >= MAX_IMAGES or budget["bytes"] + len(blob) > MAX_TOTAL_IMAGE_BYTES:
                continue
            clean = _clean_png(blob) if len(blob) <= MAX_IMAGE_BYTES else None
            if clean is None:
                continue
            name = f"s{number}i{budget['images']}.png"
            archive.add(clean, name)
            budget["images"] += 1
            budget["bytes"] += len(blob)
            parts.append(f'<p><img src="{name}" style="max-width:100%;max-height:220px"/></p>')
    if notes:
        parts.append(f'<p style="color:#555"><i>Speaker notes: {_html_escape(notes)}</i></p>')
    return "\n".join(parts)


def preview_pptx(path: Path) -> dict:
    """A plain PDF with one page per slide (text, tables, pictures, notes), so slide N is page N."""
    import io

    import fitz  # type: ignore

    archive = fitz.Archive()
    budget = {"images": 0, "bytes": 0}
    slides = [(n, _pptx_slide_html(n, t, i, notes, archive, budget)) for n, t, i, notes in _pptx_slides(path)]
    if not slides:
        raise PreviewError("The presentation has no slides")
    if len(slides) > 2000:
        raise PreviewError("The presentation is too long to preview")
    mediabox = fitz.Rect(*PPTX_PREVIEW_PAGE)
    where = mediabox + (36, 30, -36, -30)
    buffer = io.BytesIO()
    writer = fitz.DocumentWriter(buffer)
    for _number, body in slides:
        def story(size: int):
            return fitz.Story(html=f"<body>{body}</body>", archive=archive,
                              user_css=f"body {{ font-family: sans-serif; font-size: {size}pt; }}")
        size = None
        for candidate in PPTX_FONT_SIZES:  # shrink the text until the slide fits one page
            if not story(candidate).place(where)[0]:
                size = candidate
                break
        page = mediabox
        if size is None:  # still too full: a taller page, so slide N stays page N
            size = PPTX_FONT_SIZES[-1]
            for factor in range(2, 21):
                page = fitz.Rect(0, 0, mediabox.width, mediabox.height * factor)
                if not story(size).place(page + (36, 30, -36, -30))[0]:
                    break
        final = story(size)
        device = writer.begin_page(page)
        final.place(page + (36, 30, -36, -30))  # beyond 20 pages tall the rest is cut off
        final.draw(device)
        writer.end_page()
    writer.close()
    with fitz.open("pdf", buffer.getvalue()) as built:
        data = _finish_pdf(built)
    return _preview_payload(data, "application/pdf", "pdf")


_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f​-‏‪-‮⁦-⁩]")


def preview_txt(path: Path) -> dict:
    text = extract_txt(path)
    if len(text) > PREVIEW_MAX_TEXT_CHARS:
        raise PreviewError("The text is too long to preview")
    text = _CONTROL_CHARS.sub("", text.replace("\r\n", "\n").replace("\r", "\n"))
    return _preview_payload(text.encode("utf-8"), "text/plain; charset=utf-8", "txt")


def preview_image(path: Path) -> dict:
    import fitz  # type: ignore

    data = path.read_bytes()
    size = image_header_size(data)
    if size is None:
        raise ImageRejectedError("Not a readable PNG or JPEG image")
    width, height = size
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise ImageRejectedError(f"Image dimensions {width}x{height} are over the limit")
    pix = fitz.Pixmap(data)
    if (pix.width, pix.height) != (width, height):
        raise ImageRejectedError("Image header does not match its content")
    if pix.alpha:
        pix = fitz.Pixmap(pix, 0)
    if pix.colorspace is None or pix.colorspace.n != 3:
        pix = fitz.Pixmap(fitz.csRGB, pix)
    while max(pix.width, pix.height) > PREVIEW_MAX_SIDE:
        pix.shrink(1)
    clean, mime, ext = pix.tobytes("png"), "image/png", "png"
    if len(clean) > MAX_IMAGE_BYTES:  # photos compress badly as PNG
        clean, mime, ext = pix.tobytes("jpg", jpg_quality=90), "image/jpeg", "jpg"
    return _preview_payload(clean, mime, ext)


def build_preview(path: Path, mime_type: str = "") -> dict:
    suffix = path.suffix.lower()
    if _is_image(suffix, mime_type):
        return preview_image(path)
    if mime_type == "application/pdf" or suffix == ".pdf":
        return preview_pdf(path)
    if suffix == ".docx" or mime_type.endswith("wordprocessingml.document"):
        return preview_docx(path)
    if _is_pptx(suffix, mime_type):
        return preview_pptx(path)
    if mime_type == "text/plain" or suffix == ".txt":
        return preview_txt(path)
    raise ValueError(f"Unsupported document type: suffix={suffix}, mime={mime_type}")


# FR-085 / AL-352: above the 1 GB upload limit. The backend can lower it per run with
# -e PARSER_MAX_INPUT_BYTES; the tmpfs size set by the backend is the hard cap either way.
MAX_STDIN_BYTES = int(os.environ.get("PARSER_MAX_INPUT_BYTES", str(1100 * 1024 * 1024)))
STDIN_CHUNK_BYTES = 1024 * 1024
STDIN_SUFFIXES = {".txt", ".pdf", ".docx", ".pptx", ".png", ".jpg", ".jpeg"}


def _read_stdin_to_tmp(suffix: str) -> Path | None:
    """Stdin mode: copy the streamed document into the tmpfs scratch area.

    Copies 1 MB at a time, so a large file is never held in memory twice (once in Python
    and once in tmpfs), and stops as soon as the input is larger than MAX_STDIN_BYTES.
    """
    if suffix not in STDIN_SUFFIXES:
        sys.stderr.write(f"Unsupported document type: suffix={suffix}\n")
        return None
    target = Path("/tmp") / f"input{suffix}"
    written = 0
    with target.open("wb") as out:
        while True:
            chunk = sys.stdin.buffer.read(STDIN_CHUNK_BYTES)
            if not chunk:
                break
            written += len(chunk)
            if written > MAX_STDIN_BYTES:
                out.close()
                target.unlink(missing_ok=True)
                sys.stderr.write("Input exceeds maximum size\n")
                return None
            out.write(chunk)
    return target


def _run_sandbox_ocr(layout: dict) -> dict:
    """Run the shared adaptive OCR pipeline inside the sandbox for every extracted image.

    Attaches item["ocr"] = {"text", "confidence", "engine", "error"} in place so both
    direct PNG/JPG uploads and images embedded in PDFs/DOCX share the exact same path.
    Per-image errors are captured in `error` (FR-063) and never fail the document.
    """
    import base64
    import binascii
    import time

    os.environ.setdefault("OMP_THREAD_LIMIT", "1")
    os.environ.setdefault("OCR_WORKERS", "1")

    import ocr_pipeline  # type: ignore  # copied from backend/app/services/ocr_pipeline

    lang = os.environ.get("OCR_ADAPTIVE_LANG", "eng")
    fmt = os.environ.get("OCR_ADAPTIVE_FORMAT", "lines")
    # "auto": Tesseract, with RapidOCR for weak regions or pictures Tesseract cannot read.
    # "tesseract": Tesseract only, the light retry after an out-of-memory or timed-out pass.
    engine = os.environ.get("OCR_ADAPTIVE_ENGINE", "auto").strip().lower()
    if engine not in ("auto", "tesseract"):
        engine = "auto"
    try:
        budget = float(os.environ.get("OCR_DOCUMENT_BUDGET_SECONDS", "30"))
    except ValueError:
        budget = 30.0
    deadline = time.monotonic() + max(0.0, budget)

    for item in layout.get("images", []):
        if time.monotonic() >= deadline:
            item["ocr"] = {
                "text": "",
                "confidence": 0.0,
                "engine": "",
                "error": "OCR time budget for the document was used up",
            }
            continue
        try:
            raw = base64.b64decode(item["data"], validate=True)
        except (binascii.Error, KeyError, ValueError):
            item["ocr"] = {
                "text": "",
                "confidence": 0.0,
                "engine": "",
                "error": "Image data is missing or corrupt",
            }
            continue
        try:
            result = ocr_pipeline.run(raw, lang=lang, engine=engine)
            text = ocr_pipeline.render(result, fmt)
            item["ocr"] = {
                "text": text,
                "confidence": round(result.quality, 4),
                "engine": result.primary_engine,
                "error": None,
            }
        except ValueError as exc:
            item["ocr"] = {
                "text": "",
                "confidence": 0.0,
                "engine": "",
                "error": str(exc),
            }
        except Exception as exc:
            item["ocr"] = {
                "text": "",
                "confidence": 0.0,
                "engine": "",
                "error": f"OCR failed: {type(exc).__name__}",
            }
    return layout


def _sandbox_ocr_enabled() -> bool:
    enabled = os.environ.get("OCR_ENABLED", "false").strip().lower() in ("true", "1")
    pipeline_mode = os.environ.get("OCR_PIPELINE", "legacy").strip().lower()
    return enabled and pipeline_mode == "adaptive"


def main() -> int:
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: runner.py <file_path|-> [mime_type] [suffix]\n")
        return 1

    mime_type = sys.argv[2] if len(sys.argv) > 2 else ""
    if sys.argv[1] == "-":
        suffix = (sys.argv[3] if len(sys.argv) > 3 else "").lower()
        streamed = _read_stdin_to_tmp(suffix)
        if streamed is None:
            return 2 if suffix not in STDIN_SUFFIXES else 1
        file_path = streamed
    else:
        file_path = Path(sys.argv[1])

    if not file_path.exists() or not file_path.is_file():
        sys.stderr.write(f"File not found: {file_path}\n")
        return 1

    suffix = file_path.suffix.lower()

    parser_mode = os.environ.get("PARSER_MODE", "text")
    if parser_mode == "preview":
        try:
            if suffix not in STDIN_SUFFIXES:
                sys.stderr.write(f"Unsupported document type: suffix={suffix}, mime={mime_type}\n")
                return 2
            json.dump(build_preview(file_path, mime_type), sys.stdout)
            sys.stdout.flush()
            return 0
        except Exception as exc:
            sys.stderr.write(f"Preview failed: {type(exc).__name__}: {exc}\n")
            return 1
    if parser_mode in ("layout", "structure"):
        try:
            if suffix not in STDIN_SUFFIXES:
                sys.stderr.write(f"Unsupported document type: suffix={suffix}, mime={mime_type}\n")
                return 2
            layout = extract_layout(file_path, mime_type, include_images=parser_mode == "layout")
            json.dump(layout, sys.stdout)
            sys.stdout.flush()
            return 0
        except Exception as exc:
            sys.stderr.write(f"Extraction failed: {type(exc).__name__}: {exc}\n")
            return 1

    try:
        if _is_image(suffix, mime_type):
            text = ""  # images have no text layer; their text comes from OCR in layout mode
        elif mime_type == "text/plain" or suffix == ".txt":
            text = extract_txt(file_path)
        elif mime_type == "application/pdf" or suffix == ".pdf":
            text = extract_pdf(file_path)
        elif (
            mime_type
            == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            or suffix == ".docx"
        ):
            text = extract_docx(file_path)
        elif _is_pptx(suffix, mime_type):
            text = extract_pptx(file_path)
        else:
            sys.stderr.write(f"Unsupported document type: suffix={suffix}, mime={mime_type}\n")
            return 2

        # Emit extracted text cleanly to stdout
        sys.stdout.write(text)
        sys.stdout.flush()
        return 0
    except Exception as exc:
        sys.stderr.write(f"Extraction failed: {type(exc).__name__}: {exc}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
