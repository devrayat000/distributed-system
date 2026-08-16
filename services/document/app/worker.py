"""BullMQ worker for pdf:generate and report:build.

Uses the official `bullmq` PyPI client, so this process drains exactly the
queues the Node producers write to -- the whole point of the change. The
previous worker used arq while finance enqueued with Go's asynq, two formats
that could never meet, so no job was ever delivered.

The default "bull" key prefix is left alone on both sides; a mismatch there
would silently leave each half waiting on a queue the other never fills.
"""

import asyncio
import logging
import signal
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from bullmq import Job, Worker
from sqlmodel import select

from .config import settings
from .models import DocumentTemplate, RenderedDoc, init_db, session, utcnow
from .render import render_document, render_report
from .storage import delete_object, ensure_bucket, put_pdf

log = logging.getLogger("document.worker")


def _template(org_id: str, document_type: str) -> DocumentTemplate | None:
    with session() as db:
        return db.exec(
            select(DocumentTemplate).where(
                DocumentTemplate.organization_id == org_id,
                DocumentTemplate.document_type == document_type,
            )
        ).first()


async def handle_pdf_generate(job: Job, job_token: str | None = None) -> dict[str, Any]:
    data = job.data or {}
    org_id = data.get("organizationId")
    if not org_id:
        raise ValueError("pdf:generate job is missing organizationId")

    document_type = data.get("documentType", "invoice")
    entity_id = data.get("entityId", "")
    entity_number = data.get("entityNumber") or entity_id

    doc_id = f"doc_{uuid.uuid4().hex[:20]}"

    # Recorded as pending first, so a crash mid-render leaves a visible row to
    # explain the gap rather than nothing at all.
    with session() as db:
        db.add(
            RenderedDoc(
                id=doc_id,
                organization_id=org_id,
                document_type=document_type,
                entity_id=entity_id,
                entity_number=entity_number,
                status="pending",
            )
        )
        db.commit()

    try:
        await job.updateProgress(25)

        pdf = render_document(
            document_type=document_type,
            entity_number=entity_number,
            organization_id=org_id,
            amount=float(data.get("amount") or 0),
            currency=data.get("currency") or "USD",
            lines=data.get("lines"),
            template=_template(org_id, document_type),
            meta=data.get("meta"),
        )

        await job.updateProgress(70)

        key = f"documents/{org_id}/{document_type}/{doc_id}.pdf"
        put_pdf(key, pdf)

        with session() as db:
            doc = db.get(RenderedDoc, doc_id)
            if doc:
                doc.object_key = key
                doc.size_bytes = len(pdf)
                doc.status = "completed"
                db.add(doc)
                db.commit()

        await job.updateProgress(100)
        log.info("rendered %s %s -> %s (%d bytes)", document_type, entity_number, key, len(pdf))
        return {"documentId": doc_id, "objectKey": key, "sizeBytes": len(pdf)}

    except Exception as err:
        with session() as db:
            doc = db.get(RenderedDoc, doc_id)
            if doc:
                doc.status = "failed"
                doc.error_message = str(err)[:500]
                db.add(doc)
                db.commit()
        # Re-raised so BullMQ applies its backoff and retries rather than
        # treating a failed render as a success.
        raise


async def handle_report_build(job: Job, job_token: str | None = None) -> dict[str, Any]:
    data = job.data or {}
    org_id = data.get("organizationId")
    if not org_id:
        raise ValueError("report:build job is missing organizationId")

    report_type = data.get("reportType", "ar_aging")
    doc_id = f"rpt_{uuid.uuid4().hex[:20]}"

    pdf = render_report(
        report_type=report_type,
        organization_id=org_id,
        payload=data.get("params") or {},
    )

    key = f"reports/{org_id}/{report_type}/{doc_id}.pdf"
    put_pdf(key, pdf)

    with session() as db:
        db.add(
            RenderedDoc(
                id=doc_id,
                organization_id=org_id,
                document_type=f"report:{report_type}",
                entity_id=report_type,
                entity_number=report_type,
                object_key=key,
                size_bytes=len(pdf),
                status="completed",
            )
        )
        db.commit()

    log.info("built report %s for %s -> %s", report_type, org_id, key)
    return {"documentId": doc_id, "objectKey": key}


async def handle_document_gc(job: Job, job_token: str | None = None) -> dict[str, Any]:
    """Drops documents past the retention window, object first so a failure
    cannot leave a row pointing at nothing."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.retention_days)
    removed = 0

    with session() as db:
        stale = db.exec(select(RenderedDoc).where(RenderedDoc.created_at < cutoff)).all()
        for doc in stale:
            if doc.object_key:
                try:
                    delete_object(doc.object_key)
                except Exception as err:
                    log.warning("could not delete %s: %s", doc.object_key, err)
                    continue
            db.delete(doc)
            removed += 1
        db.commit()

    return {"removed": removed}


def start_workers() -> list[Worker]:
    """Attach to the three queues.

    A bullmq Worker starts consuming the moment it is constructed, so this both
    builds and starts them. Callable either from this module's own `main` (one
    container per role, as compose runs it) or from the API's lifespan (one
    container total, as Render's free tier requires).
    """
    opts = {
        "connection": settings.redis_url,
        "concurrency": settings.worker_concurrency,
    }

    workers = [
        Worker("pdf-generate", handle_pdf_generate, opts),
        Worker("report-build", handle_report_build, opts),
        Worker("document-gc", handle_document_gc, {**opts, "concurrency": 1}),
    ]

    log.info(
        "listening on pdf-generate, report-build, document-gc (concurrency %d)",
        settings.worker_concurrency,
    )
    return workers


async def close_workers(workers: list[Worker]) -> None:
    """close() waits for in-flight jobs, so a deploy does not turn a
    half-rendered PDF into a failed job."""
    if not workers:
        return
    log.info("draining workers")
    for worker in workers:
        await worker.close()


async def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [document-worker] %(levelname)s %(message)s",
    )

    init_db()
    ensure_bucket()
    workers = start_workers()

    stopping = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stopping.set)
        except NotImplementedError:
            # Windows has no add_signal_handler; local runs exit on Ctrl-C.
            pass

    await stopping.wait()
    await close_workers(workers)


if __name__ == "__main__":
    asyncio.run(main())
