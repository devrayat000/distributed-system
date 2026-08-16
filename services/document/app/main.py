"""Document service HTTP API.

Rendering itself happens in app/worker.py, off a BullMQ queue. This process
serves the catalogue and the downloads, and can enqueue a render on demand.

Where there is nowhere to run a second container -- Render's free tier has no
background-worker type -- RUN_WORKER_IN_PROCESS makes this process drain those
queues too, from the lifespan below.
"""

import logging
import uuid
from contextlib import asynccontextmanager
from typing import Annotated, Any, Optional

import redis.asyncio as aioredis
from bullmq import Queue
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import Response
from sqlmodel import Session, select

from .config import settings
from .models import DocumentTemplate, RenderedDoc, engine, init_db, utcnow
from .storage import ensure_bucket, get_object
from .storage import healthy as storage_healthy
from .worker import close_workers, start_workers

logging.basicConfig(level=logging.INFO, format="%(asctime)s [document-service] %(levelname)s %(message)s")
log = logging.getLogger("document.api")

pdf_queue: Optional[Queue] = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Replaces the deprecated @app.on_event("startup").
    global pdf_queue
    init_db()
    ensure_bucket()
    pdf_queue = Queue("pdf-generate", {"connection": settings.redis_url})

    # Tied to the app's own lifetime rather than backgrounded with `&`: if the
    # workers cannot start, this process does not come up either, so a failure
    # shows as a failed deploy instead of PDFs silently never rendering.
    workers = start_workers() if settings.run_worker_in_process else []

    log.info(
        "ready on :%d (workers %s)",
        settings.port,
        "in-process" if workers else "separate",
    )
    yield

    await close_workers(workers)
    if pdf_queue is not None:
        await pdf_queue.close()


app = FastAPI(title="Document Service", version="1.0.0", lifespan=lifespan)


def get_session():
    with Session(engine) as db:
        yield db


def tenant(x_organization_id: Annotated[str | None, Header()] = None) -> str:
    """In normal traffic the gateway has already verified a JWT and written
    this header from the org_id claim; strip-identity-headers blanks whatever
    the client sent, so an unauthenticated request cannot arrive with it."""
    if not x_organization_id:
        raise HTTPException(status_code=401, detail="missing X-Organization-Id")
    return x_organization_id


OrgId = Annotated[str, Depends(tenant)]
Db = Annotated[Session, Depends(get_session)]


@app.get("/healthz")
async def healthz() -> dict[str, Any]:
    try:
        redis = aioredis.from_url(settings.redis_url)
        redis_ok = await redis.ping()
        await redis.aclose()
    except Exception:
        redis_ok = False

    with Session(engine) as db:
        try:
            db.exec(select(RenderedDoc).limit(1)).first()
            db_ok = True
        except Exception:
            db_ok = False

    return {
        "service": "document-service",
        "database": db_ok,
        "redis": bool(redis_ok),
        "storage": storage_healthy(),
    }


@app.get("/api/v1/documents")
def list_documents(
    org_id: OrgId,
    db: Db,
    document_type: str | None = None,
    entity_id: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    statement = select(RenderedDoc).where(RenderedDoc.organization_id == org_id)
    if document_type:
        statement = statement.where(RenderedDoc.document_type == document_type)
    if entity_id:
        statement = statement.where(RenderedDoc.entity_id == entity_id)

    statement = statement.order_by(RenderedDoc.created_at.desc()).offset(offset).limit(limit)
    return {"documents": db.exec(statement).all()}


@app.get("/api/v1/documents/{doc_id}")
def get_document(doc_id: str, org_id: OrgId, db: Db) -> dict[str, Any]:
    doc = db.exec(
        select(RenderedDoc).where(
            RenderedDoc.id == doc_id,
            RenderedDoc.organization_id == org_id,
        )
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="document not found")
    return {"document": doc}


@app.get("/api/v1/documents/{doc_id}/download")
def download_document(doc_id: str, org_id: OrgId, db: Db) -> Response:
    """Streams the PDF back through the API rather than handing out a bucket
    URL, so the tenant check applies to the bytes and not just the metadata."""
    doc = db.exec(
        select(RenderedDoc).where(
            RenderedDoc.id == doc_id,
            RenderedDoc.organization_id == org_id,
        )
    ).first()

    if not doc:
        raise HTTPException(status_code=404, detail="document not found")
    if doc.status != "completed" or not doc.object_key:
        raise HTTPException(status_code=409, detail=f"document is {doc.status}, not ready")

    try:
        body = get_object(doc.object_key)
    except Exception as err:
        log.error("could not read %s: %s", doc.object_key, err)
        raise HTTPException(status_code=502, detail="object storage unavailable") from err

    filename = f"{doc.entity_number or doc.id}.pdf"
    return Response(
        content=body,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/v1/documents/render", status_code=202)
async def request_render(org_id: OrgId, body: dict[str, Any]) -> dict[str, Any]:
    """Queues a render instead of blocking on ReportLab, so a slow or failing
    render retries under BullMQ rather than timing out the caller."""
    if pdf_queue is None:
        raise HTTPException(status_code=503, detail="queue not ready")

    job = await pdf_queue.add(
        "pdf-generate",
        {
            "organizationId": org_id,
            "documentType": body.get("document_type", "invoice"),
            "entityId": body.get("entity_id", ""),
            "entityNumber": body.get("entity_number", ""),
            "amount": body.get("amount", 0),
            "currency": body.get("currency", "USD"),
            "lines": body.get("lines"),
            "meta": body.get("meta"),
        },
    )
    return {"queued": True, "jobId": job.id}


@app.get("/api/v1/documents/templates/list")
def list_templates(org_id: OrgId, db: Db) -> dict[str, Any]:
    return {
        "templates": db.exec(
            select(DocumentTemplate).where(DocumentTemplate.organization_id == org_id)
        ).all()
    }


@app.put("/api/v1/documents/templates")
def upsert_template(org_id: OrgId, db: Db, body: dict[str, Any]) -> dict[str, Any]:
    document_type = body.get("document_type", "invoice")

    template = db.exec(
        select(DocumentTemplate).where(
            DocumentTemplate.organization_id == org_id,
            DocumentTemplate.document_type == document_type,
        )
    ).first()

    if template is None:
        template = DocumentTemplate(
            id=f"tpl_{uuid.uuid4().hex[:20]}",
            organization_id=org_id,
            document_type=document_type,
            created_at=utcnow(),
        )

    template.company_name = body.get("company_name", template.company_name)
    template.address = body.get("address", template.address)
    template.footer_note = body.get("footer_note", template.footer_note)
    template.accent_color = body.get("accent_color", template.accent_color)

    db.add(template)
    db.commit()
    db.refresh(template)
    return {"template": template}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=settings.port)
