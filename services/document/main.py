import os
import time
from typing import Optional, List
from datetime import datetime
from fastapi import FastAPI, Header, HTTPException, Depends
from sqlmodel import SQLModel, Field, create_engine, Session, select, text
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgrespassword@localhost:5432/erp_crm_db")

engine = create_engine(DATABASE_URL, echo=False)

class RenderedDoc(SQLModel, table=True):
    __tablename__ = "rendered_docs"
    __table_args__ = {"schema": "document_domain"}

    id: str = Field(default=None, primary_key=True)
    organization_id: str = Field(index=True)
    invoice_id: str
    document_type: str = Field(default="invoice_pdf")
    file_path: Optional[str] = None
    status: str = Field(default="pending")
    error_message: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

def init_db():
    with engine.connect() as conn:
        conn.execute(text("CREATE SCHEMA IF NOT EXISTS document_domain;"))
        conn.commit()
    SQLModel.metadata.create_all(engine)

app = FastAPI(title="Document Service", version="1.0.0")

@app.on_event("startup")
def on_startup():
    init_db()

def get_session():
    with Session(engine) as session:
        yield session

def verify_tenant(x_organization_id: Optional[str] = Header(None)):
    if not x_organization_id:
        raise HTTPException(status_code=401, detail="Missing required header: X-Organization-Id")
    return x_organization_id

@app.get("/api/v1/documents")
def list_documents(
    org_id: str = Depends(verify_tenant),
    session: Session = Depends(get_session)
):
    statement = select(RenderedDoc).where(RenderedDoc.organization_id == org_id)
    results = session.exec(statement).all()
    return {"documents": results}

@app.get("/api/v1/documents/{doc_id}")
def get_document(
    doc_id: str,
    org_id: str = Depends(verify_tenant),
    session: Session = Depends(get_session)
):
    statement = select(RenderedDoc).where(RenderedDoc.id == doc_id, RenderedDoc.organization_id == org_id)
    doc = session.exec(statement).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return {"document": doc}

@app.post("/api/v1/documents/render")
def render_invoice_pdf(
    invoice_id: str,
    invoice_number: str,
    amount: float,
    org_id: str = Depends(verify_tenant),
    session: Session = Depends(get_session)
):
    doc_id = f"doc_{int(time.time() * 1000)}"
    os.makedirs("/tmp/docs", exist_ok=True)
    file_path = f"/tmp/docs/{doc_id}.pdf"

    # Generate PDF with ReportLab
    c = canvas.Canvas(file_path, pagesize=letter)
    c.drawString(100, 750, f"INVOICE {invoice_number}")
    c.drawString(100, 730, f"Organization ID: {org_id}")
    c.drawString(100, 710, f"Invoice ID: {invoice_id}")
    c.drawString(100, 690, f"Total Amount: ${amount:.2f}")
    c.drawString(100, 670, f"Generated At: {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S')} UTC")
    c.showPage()
    c.save()

    doc = RenderedDoc(
        id=doc_id,
        organization_id=org_id,
        invoice_id=invoice_id,
        document_type="invoice_pdf",
        file_path=file_path,
        status="completed"
    )
    session.add(doc)
    session.commit()
    session.refresh(doc)
    return {"document": doc}

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 3004))
    uvicorn.run(app, host="0.0.0.0", port=port)
