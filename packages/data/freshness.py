"""Freshness computed from persisted upload times and explicit owner-defined rules."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.errors import NotFoundError
from packages.core.models.dataset import Dataset, DatasetFreshnessPolicy, DatasetVersion
from packages.core.models.monitoring import DataQualityReport


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def freshness_summary(session: AsyncSession, dataset_ids: list[str] | None = None) -> dict:
    statement = select(Dataset)
    if dataset_ids:
        statement = statement.where(Dataset.id.in_(dataset_ids))
    datasets = list((await session.scalars(statement)).all())
    if dataset_ids and len(datasets) != len(set(dataset_ids)):
        raise NotFoundError("Dataset", "selected datasets")
    ids = [item.id for item in datasets]
    versions = {}
    policies = {}
    reports = {}
    if ids:
        for identifier, created, number in (await session.execute(select(
            DatasetVersion.dataset_id, DatasetVersion.created_at, DatasetVersion.version_num,
        ).where(DatasetVersion.dataset_id.in_(ids)).order_by(DatasetVersion.version_num.desc()))).all():
            versions.setdefault(identifier, (utc(created), number))
        policies = {item.dataset_id: item for item in (await session.scalars(select(
            DatasetFreshnessPolicy,
        ).where(DatasetFreshnessPolicy.dataset_id.in_(ids)))).all()}
        for identifier, status, created in (await session.execute(select(
            DataQualityReport.dataset_id, DataQualityReport.status, DataQualityReport.created_at,
        ).where(DataQualityReport.dataset_id.in_(ids)).order_by(DataQualityReport.created_at.desc()))).all():
            reports.setdefault(identifier, (status.value, utc(created)))
    now = datetime.now(UTC)
    counts = {key: 0 for key in ("on_time", "late", "no_rule", "no_data")}
    validation = {key: 0 for key in ("healthy", "warning", "failed", "not_validated")}
    rows, ages, deadlines = [], [], []
    validation_states = {"PASS": "healthy", "WARN": "warning", "FAIL": "failed"}
    for dataset in datasets:
        latest = versions.get(dataset.id)
        uploaded = latest[0] if latest else None
        policy = policies.get(dataset.id)
        interval = policy.expected_interval_seconds if policy else None
        due = uploaded + timedelta(seconds=interval) if uploaded and interval else None
        age = max(0.0, (now - uploaded).total_seconds()) if uploaded else None
        status = "no_data" if uploaded is None else "no_rule" if due is None else "late" if now > due else "on_time"
        counts[status] += 1
        if age is not None:
            ages.append(age)
        if due is not None:
            deadlines.append(due)
        report = reports.get(dataset.id)
        validation_status = validation_states.get(report[0], "not_validated") if uploaded and report and report[1] >= uploaded else "not_validated"
        validation[validation_status] += 1
        rows.append({"dataset_id": dataset.id, "name": dataset.name, "status": status,
                     "last_refresh_at": uploaded, "age_seconds": age,
                     "expected_interval_seconds": interval, "next_due_at": due,
                     "validation_status": validation_status})
    return {"generated_at": now, "total": len(datasets), **counts, "validation": validation,
            "average_age_seconds": sum(ages) / len(ages) if ages else None,
            "next_due_at": min(deadlines) if deadlines else None, "datasets": rows}


async def update_freshness_policy(session: AsyncSession, dataset_id: str, interval: int | None) -> dict:
    # Dataset lookup uses the authenticated workspace's scope. Lock serializes edits.
    dataset = await session.scalar(select(Dataset).where(Dataset.id == dataset_id).with_for_update())
    if dataset is None:
        raise NotFoundError("Dataset", dataset_id)
    policy = await session.get(DatasetFreshnessPolicy, dataset_id)
    if interval is None:
        if policy:
            await session.delete(policy)
    elif policy:
        policy.expected_interval_seconds = interval
    else:
        session.add(DatasetFreshnessPolicy(dataset_id=dataset_id, expected_interval_seconds=interval))
    await session.flush()
    return {"dataset_id": dataset_id, "expected_interval_seconds": interval}
