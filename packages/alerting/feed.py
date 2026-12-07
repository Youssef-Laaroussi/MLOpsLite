"""Account-scoped pagination for the existing alerts table."""
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, func, or_, select

from packages.core.models.alert import Alert
from packages.core.models.project import Project
from packages.core.schemas.alert import AlertResponse


async def alert_feed(db, user, *, page, page_size, days, search, project_id, source, severity):
    conditions = [Alert.owner_id == user.id, Alert.created_at >= datetime.now(UTC) - timedelta(days=days)]
    if project_id:
        conditions.append(Alert.project_id == project_id)
    if severity:
        conditions.append(Alert.severity == severity)
    if source:
        category = case(
            (or_(Alert.deployment_id.is_not(None), Alert.event_type.ilike("%DEPLOYMENT%"), Alert.event_type.ilike("%LATENCY%")), "Deployment"),
            (or_(*(Alert.event_type.ilike(f"%{word}%") for word in ("DATASET", "QUALITY", "FRESHNESS", "SCHEMA"))), "Dataset"),
            (or_(Alert.model_name.is_not(None), Alert.event_type.ilike("%DRIFT%")), "Model"), else_="Service")
        conditions.append(category == source)
    if search.strip():
        pattern = "%" + search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        conditions.append(or_(*(field.ilike(pattern, escape="\\") for field in (Alert.title, Alert.message, Alert.model_name, Alert.deployment_id)),
            Alert.project_id.in_(select(Project.id).where(Project.owner_id == user.id, Project.name.ilike(pattern, escape="\\")))))
    total = await db.scalar(select(func.count(Alert.id)).where(*conditions)) or 0
    page = min(page, max(1, (total + page_size - 1) // page_size))
    rows = (await db.scalars(select(Alert).where(*conditions).order_by(Alert.created_at.desc(), Alert.id.desc())
                            .offset((page - 1) * page_size).limit(page_size))).all()
    return {"items": [AlertResponse.model_validate(row).model_dump(mode="json") for row in rows],
            "total": total, "page": page, "page_size": page_size}
