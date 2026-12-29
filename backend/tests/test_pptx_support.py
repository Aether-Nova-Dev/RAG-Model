"""PowerPoint (.pptx) support: upload check, slide-by-slide extraction and the slide preview.

Lecture slides come as .pptx. The parser sandbox reads one page per slide (the slide number
is the page number), the slide title becomes the section, and the safe preview is a PDF with
one page per slide, so a citation of slide N opens page N.
"""
import io
import zipfile

import pytest
from fastapi import HTTPException, UploadFile

pptx = pytest.importorskip("pptx")
fitz = pytest.importorskip("fitz")

from pptx.util import Inches  # noqa: E402

from backend.app.api.v1 import documents as documents_api  # noqa: E402
from backend.app.services import document_parser  # noqa: E402

runner = document_parser._load_runner_module()
PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def _make_deck(path, slides=3):
    deck = pptx.Presentation()
    for number in range(1, slides + 1):
        slide = deck.slides.add_slide(deck.slide_layouts[1])  # title and content
        slide.shapes.title.text = f"Topic {number}"
        body = slide.placeholders[1].text_frame
        body.text = f"Main point of slide {number}"
        sub = body.add_paragraph()
        sub.text = f"Detail {number}"
        sub.level = 1
        slide.notes_slide.notes_text_frame.text = f"Say this on slide {number}"
    table = deck.slides[0].shapes.add_table(2, 2, Inches(1), Inches(5), Inches(4), Inches(1)).table
    table.cell(0, 0).text, table.cell(0, 1).text = "Model", "Accuracy"
    table.cell(1, 0).text, table.cell(1, 1).text = "Baseline", "81%"
    deck.save(str(path))
    return path


def test_layout_has_one_page_per_slide_with_title_as_section(tmp_path):
    layout = runner.extract_layout(_make_deck(tmp_path / "lecture.pptx"), PPTX_MIME)

    assert [page["page"] for page in layout["pages"]] == [1, 2, 3]
    first = layout["pages"][0]["blocks"]
    assert first[0] == {"type": "text", "bbox": None, "text": "Topic 1", "section": "Topic 1", "heading": True}
    texts = [block["text"] for block in first]
    assert "Main point of slide 1" in texts and "Detail 1" in texts
    assert "Model | Accuracy\nBaseline | 81%" in texts
    assert "Speaker notes: Say this on slide 1" in texts
    assert all(block["section"] == "Topic 1" for block in first)


def test_text_mode_reads_every_slide(tmp_path):
    text = runner.extract_pptx(_make_deck(tmp_path / "lecture.pptx"))

    assert "Slide 2: Topic 2" in text and "Detail 3" in text and "Say this on slide 3" in text


def test_preview_is_an_inert_pdf_with_one_page_per_slide(tmp_path):
    payload = runner.build_preview(_make_deck(tmp_path / "lecture.pptx", slides=4), PPTX_MIME)
    preview = document_parser._parse_preview_payload(payload)

    assert (preview.mime_type, preview.ext) == ("application/pdf", "pdf")
    with fitz.open("pdf", preview.data) as pdf:
        assert pdf.page_count == 4
        assert "Topic 3" in pdf[2].get_text()


def test_an_overfull_slide_still_takes_exactly_one_preview_page(tmp_path):
    deck = pptx.Presentation()
    for number in range(1, 4):
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = f"Topic {number}"
        body = slide.placeholders[1].text_frame
        body.text = "start"
        for line in range(400 if number == 2 else 2):  # slide 2 cannot fit even at 7 pt
            body.add_paragraph().text = f"Line {line} of a very long slide with many words on it"
    path = tmp_path / "full.pptx"
    deck.save(str(path))

    preview = document_parser._parse_preview_payload(runner.build_preview(path, PPTX_MIME))
    with fitz.open("pdf", preview.data) as pdf:
        assert pdf.page_count == 3
        assert "Topic 3" in pdf[2].get_text()


def test_in_process_text_extraction_supports_pptx(tmp_path):
    path = _make_deck(tmp_path / "lecture.pptx")
    assert "Topic 1" in document_parser.extract_text_in_process(path, PPTX_MIME, "lecture.pptx")


def _upload(data: bytes, filename: str) -> UploadFile:
    return UploadFile(file=io.BytesIO(data), filename=filename)


async def test_real_pptx_passes_the_upload_check(tmp_path):
    data = _make_deck(tmp_path / "lecture.pptx").read_bytes()
    await documents_api._validate_file_magic_bytes(_upload(data, "lecture.pptx"), ".pptx")


async def test_pptx_whose_zip_starts_with_folder_entries_is_accepted():
    """libmagic calls such a file octet-stream; the ZIP parts decide (AetherLink_Data_Flow.pptx)."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for folder in ("_rels/", "docProps/", "ppt/"):
            archive.writestr(folder, b"")
        archive.writestr("[Content_Types].xml", b"<Types/>")
        archive.writestr("ppt/presentation.xml", b"<p:presentation/>")
    await documents_api._validate_file_magic_bytes(_upload(buffer.getvalue(), "deck.pptx"), ".pptx")


async def test_exe_renamed_to_pptx_is_refused():
    exe = b"MZ\x90\x00" + b"\x00" * 200
    with pytest.raises(HTTPException) as info:
        await documents_api._validate_file_magic_bytes(_upload(exe, "slides.pptx"), ".pptx")
    assert info.value.status_code == 400


@pytest.mark.parametrize("entries", [
    {"payload.bin": b"\x00\x01"},
    {"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<w:document/>"},  # a DOCX
], ids=["plain-zip", "docx-renamed"])
async def test_zip_without_a_presentation_is_refused_as_pptx(entries):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    with pytest.raises(HTTPException) as info:
        await documents_api._validate_file_magic_bytes(_upload(buffer.getvalue(), "fake.pptx"), ".pptx")
    assert info.value.status_code == 400


def test_pptx_is_an_allowed_upload_type():
    assert documents_api.ALLOWED_MIME_TYPES[".pptx"] == PPTX_MIME
    assert ".pptx" in document_parser.SUPPORTED_EXTENSIONS
