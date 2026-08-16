import os


class Settings:
    """Process configuration, read once at import."""

    port: int = int(os.getenv("PORT", "3004"))

    database_url: str = os.getenv(
        "DATABASE_URL",
        "postgresql://document_service:document_dev_password@localhost:5432/erp_crm_db",
    )

    redis_url: str = os.getenv("REDIS_URL", "redis://localhost:6379")

    # Object storage. Replaces the previous /tmp/docs directory, which was
    # lost on every container restart and unreachable from any other service.
    s3_endpoint: str = os.getenv("S3_ENDPOINT", "http://localhost:9000")
    s3_access_key: str = os.getenv("S3_ACCESS_KEY", "minioadmin")
    s3_secret_key: str = os.getenv("S3_SECRET_KEY", "minioadmin")
    s3_bucket: str = os.getenv("S3_BUCKET", "erp-documents")

    worker_concurrency: int = int(os.getenv("WORKER_CONCURRENCY", "4"))

    # Render's free tier has no background-worker type, so on that deployment
    # the API process drains the BullMQ queues itself. compose.yaml leaves this
    # unset and runs app.worker as its own container instead.
    run_worker_in_process: bool = os.getenv("RUN_WORKER_IN_PROCESS", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )

    # Keep rendered documents for a year; the weekly GC drops the rest.
    retention_days: int = int(os.getenv("DOCUMENT_RETENTION_DAYS", "365"))


settings = Settings()


def sqlalchemy_url() -> str:
    """SQLModel needs the psycopg v3 driver spelled out in the URL."""
    url = settings.database_url
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    return url
