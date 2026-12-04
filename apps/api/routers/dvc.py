"""Owner-scoped dataset snapshots using the real Git and DVC executables."""

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.dependencies import get_db
from apps.api.errors import NotFoundError
from packages.core.models.dataset import DatasetDvcSnapshot, DatasetVersion
from packages.core.security.dependencies import require_permission
from packages.core.security.rbac import Permission
from packages.core.storage.client import get_storage_client
from packages.core.storage.layout import resource_prefix
from packages.data.dvc_snapshots import create_snapshot, tools, verify_snapshot
from packages.data.service import DatasetService

router = APIRouter(prefix="/api/v1/datasets", tags=["Dataset DVC"])
logger = logging.getLogger(__name__)


async def owned_version(db, dataset_id, version_id, lock=False):
    dataset = await DatasetService(db).get_dataset(dataset_id)
    if dataset is None:
        raise NotFoundError("Dataset", dataset_id)
    query = select(DatasetVersion).where(DatasetVersion.dataset_id == dataset_id, DatasetVersion.id == version_id)
    if lock:
        query = query.with_for_update()
    version = await db.scalar(query)
    if version is None:
        raise NotFoundError("Dataset version", version_id)
    return dataset, version


@router.get("/{dataset_id}/versions/{version_id}/dvc")
async def snapshot_status(dataset_id: str, version_id: str, db: AsyncSession = Depends(get_db)):
    await owned_version(db, dataset_id, version_id)
    record = await db.get(DatasetDvcSnapshot, version_id)
    return {**tools(), "snapshot": record.metadata_json if record else None}


@router.post("/{dataset_id}/versions/{version_id}/dvc", dependencies=[Depends(require_permission(Permission.DATASET_CREATE))])
async def push_snapshot(dataset_id: str, version_id: str, db: AsyncSession = Depends(get_db)):
    dataset, version = await owned_version(db, dataset_id, version_id, lock=True)
    record = await db.get(DatasetDvcSnapshot, version_id)
    if record:
        return record.metadata_json
    if not version.s3_key:
        raise HTTPException(409, "Upload the dataset file before tracking it with DVC.")
    if not all(tools().values()):
        raise HTTPException(503, "DVC and Git are required. Rebuild the API image with the project's dependencies.")
    prefix = await resource_prefix(db, dataset, "datasets")
    try:
        metadata, bundle = await asyncio.to_thread(create_snapshot, get_storage_client(), version.s3_key,
                                                  version.hash_sha256, prefix, version.version_num)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.warning("DVC snapshot failed (%s)", type(exc).__name__)
        raise HTTPException(502, "DVC push failed. Check MinIO connectivity and API logs; no successful snapshot was recorded.") from exc
    record = DatasetDvcSnapshot(dataset_version_id=version.id, metadata_json=metadata, bundle_key=bundle)
    db.add(record)
    await db.flush()
    return metadata


@router.post("/{dataset_id}/versions/{version_id}/dvc/verify", dependencies=[Depends(require_permission(Permission.DATASET_CREATE))])
async def restore_snapshot(dataset_id: str, version_id: str, db: AsyncSession = Depends(get_db)):
    await owned_version(db, dataset_id, version_id, lock=True)
    record = await db.get(DatasetDvcSnapshot, version_id)
    if record is None:
        raise HTTPException(409, "Track and push this version with DVC before verifying restoration.")
    try:
        record.metadata_json = await asyncio.to_thread(verify_snapshot, get_storage_client(), record.bundle_key, record.metadata_json)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.warning("DVC restore failed (%s)", type(exc).__name__)
        raise HTTPException(502, "DVC restore failed. No new checksum verification was recorded.") from exc
    await db.flush()
    return record.metadata_json


@router.get("/{dataset_id}/versions/{version_id}/dvc/bundle")
async def download_snapshot(dataset_id: str, version_id: str, db: AsyncSession = Depends(get_db)):
    await owned_version(db, dataset_id, version_id)
    record = await db.get(DatasetDvcSnapshot, version_id)
    if record is None:
        raise NotFoundError("DVC snapshot", version_id)
    bucket, _, key = record.bundle_key[5:].partition("/")

    def read():
        body = get_storage_client()._s3.get_object(Bucket=bucket, Key=key)["Body"]
        try:
            return body.read()
        finally:
            body.close()

    return Response(await asyncio.to_thread(read), media_type="application/octet-stream",
                    headers={"Content-Disposition": 'attachment; filename="dataset-snapshot.bundle"'})
