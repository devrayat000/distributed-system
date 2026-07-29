from datetime import datetime, timezone
from typing import Optional

from sqlmodel import Field, Session, SQLModel, create_engine

from .config import sqlalchemy_url

engine = create_engine(sqlalchemy_url(), echo=False, pool_pre_ping=True)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class RenderedDoc(SQLModel, table=True):
    """A PDF this service produced, and where it now lives."""

    __tablename__ = "rendered_docs"
    __table_args__ = {"schema": "document_domain"}

    id: str = Field(primary_key=True)
    # Every business table carries this, indexed (PROJECT_SPEC.md 4.3).
    organization_id: str = Field(index=True)
    document_type: str = Field(default="invoice")
    # The invoice/quote/order this renders. Deliberately not a foreign key:
    # the source rows live in schemas this service's role cannot reach.
    entity_id: str = Field(index=True)
    entity_number: Optional[str] = None
    # Object key in the S3 bucket, not a local path.
    object_key: Optional[str] = None
    size_bytes: Optional[int] = None
    status: str = Field(default="pending")
    error_message: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)


class DocumentTemplate(SQLModel, table=True):
    """Per-organization branding applied at render time."""

    __tablename__ = "document_templates"
    __table_args__ = {"schema": "document_domain"}

    id: str = Field(primary_key=True)
    organization_id: str = Field(index=True)
    document_type: str = Field(default="invoice")
    company_name: str = Field(default="Your Company")
    address: Optional[str] = None
    footer_note: Optional[str] = None
    accent_color: str = Field(default="#1f2937")
    created_at: datetime = Field(default_factory=utcnow)


def init_db() -> None:
    """Create this service's tables. The schema itself is owned by
    scripts/init-schemas.sql, which runs on the first boot of the database."""
    SQLModel.metadata.create_all(engine)


def session() -> Session:
    return Session(engine)
