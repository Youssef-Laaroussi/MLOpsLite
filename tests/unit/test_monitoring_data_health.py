"""Dataset freshness uses arrival history; validation rates require measured current-version evidence."""
from datetime import UTC, datetime

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from packages.core.db.base import Base
from packages.core.models.dataset import Dataset, DatasetVersion
from packages.core.models.monitoring import DataQualityReport
from packages.core.security.workspace import SCOPE_KEY
from packages.monitoring.data_health import data_health


@pytest.mark.asyncio
async def test_current_version_scoping_history_and_no_quality_score_substitution(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'data-health.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime(2026, 12, 2, 12, tzinfo=UTC)
    async with factory.begin() as db:
        for identifier, owner in (("mine", "me"), ("other", "someone")):
            db.add(Dataset(id=identifier, owner_id=owner, name=identifier, format="CSV", created_at=datetime(2026, 11, 1, tzinfo=UTC)))
            db.add(DatasetVersion(id=identifier + "-v1", dataset_id=identifier, version_num=1, hash_sha256="a" * 64,
                                  created_at=datetime(2026, 12, 1, 11, tzinfo=UTC)))
            db.add(DataQualityReport(dataset_id=identifier, score=91.5, status="WARN", created_at=now,
                                     report_json={"dataset_version_id": identifier + "-v1", "validation": {"passed_rows": 9, "evaluated_rows": 10}}))
    async with factory() as db:
        db.info[SCOPE_KEY] = "me"
        result = await data_health(db, now=now)
        assert len(result["datasets"]) == 1
        assert result["datasets"][0]["validation_pass_rate"] == 90  # Not the quality score 91.5.
        assert result["series"][-1]["freshness_minutes"] == 1500
        assert result["series"][0]["freshness_minutes"] is None
        with pytest.raises(HTTPException):
            await data_health(db, timezone="invalid/zone", now=now)
        with pytest.raises(HTTPException) as error:
            await data_health(db, project_id="foreign-project", now=now)
        assert error.value.status_code == 404
    async with factory.begin() as db:
        db.add(DatasetVersion(id="mine-v2", dataset_id="mine", version_num=2, hash_sha256="b" * 64, created_at=now))
    async with factory() as db:
        db.info[SCOPE_KEY] = "me"
        result = await data_health(db, now=now)
        assert result["datasets"][0]["validation_pass_rate"] is None  # Old-version reports cannot validate a new upload.
        assert result["series"][-1]["freshness_minutes"] == 0
    await engine.dispose()
