import os
import json
import asyncio
from sqlmodel import Session, create_engine
from main import RenderedDoc, engine
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
import redis.asyncio as aioredis

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

async def generate_pdf_task(ctx, invoice_id: str, organization_id: str, invoice_number: str, amount: float):
    doc_id = f"doc_{int(asyncio.get_event_loop().time() * 1000)}"
    os.makedirs("/tmp/docs", exist_ok=True)
    file_path = f"/tmp/docs/{doc_id}.pdf"

    c = canvas.Canvas(file_path, pagesize=letter)
    c.drawString(100, 750, f"INVOICE {invoice_number}")
    c.drawString(100, 730, f"Organization: {organization_id}")
    c.drawString(100, 710, f"Invoice ID: {invoice_id}")
    c.drawString(100, 690, f"Amount: ${amount:.2f}")
    c.save()

    with Session(engine) as session:
        doc = RenderedDoc(
            id=doc_id,
            organization_id=organization_id,
            invoice_id=invoice_id,
            document_type="invoice_pdf",
            file_path=file_path,
            status="completed"
        )
        session.add(doc)
        session.commit()
    print(f"[document-service-worker] Rendered PDF for invoice {invoice_id} at {file_path}")

class WorkerSettings:
    functions = [generate_pdf_task]
    redis_settings = aioredis.from_url(REDIS_URL)

if __name__ == "__main__":
    from arq import run_worker
    run_worker(WorkerSettings)
