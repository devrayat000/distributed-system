"""PDF rendering.

Kept deliberately plain: ReportLab primitives, no HTML engine, no headless
browser. A document is a header block, a table of lines and a totals block.
"""

from datetime import datetime, timezone
from io import BytesIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from .models import DocumentTemplate

TITLES = {
    "invoice": "INVOICE",
    "quote": "QUOTE",
    "sales_order": "SALES ORDER",
}


def _styles(accent: str):
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "title",
            parent=base["Title"],
            fontSize=22,
            alignment=0,
            textColor=colors.HexColor(accent),
            spaceAfter=2 * mm,
        ),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontSize=11, spaceAfter=1 * mm),
        "body": ParagraphStyle("body", parent=base["BodyText"], fontSize=9.5, leading=13),
        "muted": ParagraphStyle(
            "muted", parent=base["BodyText"], fontSize=8.5, textColor=colors.HexColor("#6b7280")
        ),
    }


def render_document(
    *,
    document_type: str,
    entity_number: str,
    organization_id: str,
    amount: float,
    currency: str = "USD",
    lines: list[dict[str, Any]] | None = None,
    template: DocumentTemplate | None = None,
    meta: dict[str, Any] | None = None,
) -> bytes:
    accent = template.accent_color if template else "#1f2937"
    company = template.company_name if template else "Your Company"
    st = _styles(accent)

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"{TITLES.get(document_type, 'DOCUMENT')} {entity_number}",
    )

    story: list[Any] = []
    story.append(Paragraph(TITLES.get(document_type, "DOCUMENT"), st["title"]))
    story.append(Paragraph(f"<b>{entity_number}</b>", st["h2"]))
    story.append(Spacer(1, 4 * mm))

    issued = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    header = [
        ["From", company],
        ["Issued", issued],
        ["Organization", organization_id],
    ]
    for key, value in (meta or {}).items():
        header.append([key.replace("_", " ").title(), str(value)])

    header_table = Table(header, colWidths=[35 * mm, None])
    header_table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#6b7280")),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(header_table)
    story.append(Spacer(1, 8 * mm))

    # A document with no line detail still needs one row, or the reader has
    # nothing but a total to go on.
    rows = lines or [{"description": "Services rendered", "quantity": 1, "unit_price": amount}]

    data = [["Description", "Qty", "Unit price", "Amount"]]
    computed_total = 0.0
    for line in rows:
        qty = float(line.get("quantity", 1) or 1)
        unit = float(line.get("unit_price", 0) or 0)
        total = float(line.get("line_total") or qty * unit)
        computed_total += total
        data.append(
            [
                str(line.get("description", "")),
                f"{qty:g}",
                f"{unit:,.2f}",
                f"{total:,.2f}",
            ]
        )

    line_table = Table(data, colWidths=[None, 18 * mm, 28 * mm, 30 * mm], repeatRows=1)
    line_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(accent)),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f9fafb")]),
                ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#e5e7eb")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(line_table)
    story.append(Spacer(1, 6 * mm))

    # Trust the caller's total when it gave one; the source service is the
    # authority on money, not this renderer.
    grand_total = amount if amount else computed_total
    totals = Table(
        [["Total", f"{currency} {grand_total:,.2f}"]],
        colWidths=[None, 58 * mm],
    )
    totals.setStyle(
        TableStyle(
            [
                ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
                ("FONTNAME", (0, 0), (-1, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 11),
                ("TEXTCOLOR", (1, 0), (1, 0), colors.HexColor(accent)),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(totals)

    footer = (template.footer_note if template and template.footer_note else None) or (
        "Generated by the B2B Lead-to-Cash ERP & CRM platform."
    )
    story.append(Spacer(1, 12 * mm))
    story.append(Paragraph(footer, st["muted"]))

    doc.build(story)
    return buffer.getvalue()


def render_report(
    *,
    report_type: str,
    organization_id: str,
    payload: dict[str, Any],
) -> bytes:
    """Renders an analytics report as a titled table of whatever rows the
    caller supplies, so a new report needs no change here."""
    st = _styles("#1f2937")
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, title=report_type)

    story: list[Any] = [
        Paragraph(report_type.replace("_", " ").title(), st["title"]),
        Paragraph(
            f"Organization {organization_id} &mdash; "
            f"{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
            st["muted"],
        ),
        Spacer(1, 8 * mm),
    ]

    rows = payload.get("rows") or []
    if rows:
        columns = list(rows[0].keys())
        data = [[c.replace("_", " ").title() for c in columns]]
        data += [[str(r.get(c, "")) for c in columns] for r in rows]

        table = Table(data, repeatRows=1)
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f9fafb")]),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#e5e7eb")),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        story.append(table)
    else:
        story.append(Paragraph("No data for this period.", st["body"]))

    doc.build(story)
    return buffer.getvalue()
