"""Project dataset arrival freshness and measured current-version validation rates."""
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select

from packages.core.models.dataset import Dataset, DatasetVersion
from packages.core.models.monitoring import DataQualityReport
from packages.core.models.project import Project


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


async def data_health(db, days=14, timezone="UTC", project_id=None, now=None):
    try:
        zone = ZoneInfo(timezone)
    except (KeyError, ValueError) as exc:
        raise HTTPException(422, "Unknown IANA timezone.") from exc
    now = now or datetime.now(UTC)
    if project_id and await db.scalar(select(Project.id).where(Project.id == project_id)) is None:
        raise HTTPException(404, "Project not found.")
    query = select(Dataset).order_by(Dataset.name, Dataset.id)
    if project_id:
        query = query.where(Dataset.project_id == project_id)
    datasets = (await db.scalars(query)).all()
    identifiers = [item.id for item in datasets]
    versions = (await db.scalars(select(DatasetVersion).where(
        DatasetVersion.dataset_id.in_(identifiers), DatasetVersion.created_at <= now,
    ).order_by(DatasetVersion.created_at, DatasetVersion.version_num))).all()
    indexed = {identifier: [] for identifier in identifiers}
    for version in versions:
        indexed[version.dataset_id].append(version)
    start = (now.astimezone(zone) - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    reports = {}
    async for report in await db.stream_scalars(select(DataQualityReport).where(
        DataQualityReport.dataset_id.in_(identifiers), DataQualityReport.created_at >= start.astimezone(UTC),
        DataQualityReport.created_at <= now,
    ).order_by(DataQualityReport.created_at.desc(), DataQualityReport.id)):
        # The newest report must describe the current version, not a previous upload.
        if report.dataset_id not in reports:
            reports[report.dataset_id] = report
    series = []
    for index in range(days):
        day = start + timedelta(days=index)
        observed_at = min((day + timedelta(days=1)).astimezone(UTC) - timedelta(microseconds=1), now)
        ages = []
        available = [item for item in datasets if utc(item.created_at) <= observed_at]
        for dataset in available:
            latest = next((item for item in reversed(indexed[dataset.id]) if utc(item.created_at) <= observed_at), None)
            if latest is None:
                break
            ages.append((observed_at - utc(latest.created_at)).total_seconds() / 60)
        series.append({"date": day.date().isoformat(), "freshness_minutes": round(max(ages), 2) if ages and len(ages) == len(available) else None})
    rows = []
    for dataset in datasets:
        latest = indexed[dataset.id][-1] if indexed[dataset.id] else None
        report = reports.get(dataset.id)
        details = (report.report_json or {}) if report else {}
        validation = details.get("validation") or {}
        current = bool(latest and details.get("dataset_version_id") == latest.id)
        evaluated, passed = validation.get("evaluated_rows"), validation.get("passed_rows")
        valid = current and isinstance(evaluated, int) and isinstance(passed, int) and 0 <= passed <= evaluated and evaluated > 0
        rows.append({
            "dataset_id": dataset.id, "name": dataset.name, "version_id": latest.id if latest else None,
            "validation_pass_rate": round(passed / evaluated * 100, 4) if valid else None,
            "validated_at": report.created_at if valid else None,
            "validation_status": report.status.value if valid else None,
            "evaluated_rows": evaluated if current else None, "passed_rows": passed if current else None,
        })
    return {"series": series, "datasets": rows, "freshness_definition": "maximum_age_of_latest_dataset_version",
            "validation_definition": "passed_rows / evaluated_rows of the latest report for the current dataset version"}
