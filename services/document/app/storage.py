import logging

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from .config import settings

log = logging.getLogger("document.storage")

_client = boto3.client(
    "s3",
    endpoint_url=settings.s3_endpoint,
    aws_access_key_id=settings.s3_access_key,
    aws_secret_access_key=settings.s3_secret_key,
    config=Config(signature_version="s3v4"),
    region_name="us-east-1",
)


def ensure_bucket() -> None:
    """Idempotent: both the API and the worker call this on boot, and MinIO
    races cleanly."""
    try:
        _client.head_bucket(Bucket=settings.s3_bucket)
    except ClientError:
        try:
            _client.create_bucket(Bucket=settings.s3_bucket)
            log.info("created bucket %s", settings.s3_bucket)
        except ClientError as err:
            # Another process won the race, which is fine.
            if "BucketAlreadyOwnedByYou" not in str(err):
                raise


def put_pdf(key: str, data: bytes) -> None:
    _client.put_object(
        Bucket=settings.s3_bucket,
        Key=key,
        Body=data,
        ContentType="application/pdf",
    )


def get_object(key: str) -> bytes:
    response = _client.get_object(Bucket=settings.s3_bucket, Key=key)
    return response["Body"].read()


def delete_object(key: str) -> None:
    _client.delete_object(Bucket=settings.s3_bucket, Key=key)


def healthy() -> bool:
    try:
        _client.head_bucket(Bucket=settings.s3_bucket)
        return True
    except ClientError:
        return False
