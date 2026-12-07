"""Window measurements from actual proxied HTTP requests; no percentile averaging."""
import logging
from statistics import quantiles
import time
from datetime import UTC, datetime, timedelta
from sqlalchemy import case, delete, func, or_, select
from packages.core.models.deployment import Deployment, InferenceRequestMetric
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.monitoring import DriftEvaluation

_last_cleanup = 0.0

async def record_request(deployment_id, latency_ms, status):
    from packages.core.db.session import async_session_factory
    global _last_cleanup
    try:
        async with async_session_factory.begin() as db:
            db.add(InferenceRequestMetric(deployment_id=deployment_id, latency_ms=latency_ms, failed=status >= 400))
            if time.monotonic() - _last_cleanup > 3600:
                await db.execute(delete(InferenceRequestMetric).where(InferenceRequestMetric.timestamp < datetime.now(UTC)-timedelta(days=30)))
                _last_cleanup = time.monotonic()
    except Exception:
        logging.getLogger(__name__).warning('Could not persist endpoint timing')

async def observe_window(db, metric, seconds, *, owner_id, model_name=None, deployment_id=None, minimum=20):
    now = datetime.now(UTC)
    cutoff = now-timedelta(seconds=seconds)
    model_scope = select(RegisteredModel.name).where(RegisteredModel.owner_id == owner_id)
    if metric == 'drift_share':
        query = select(DriftEvaluation.model_name, DriftEvaluation.drift_share).where(
            DriftEvaluation.model_name.in_(model_scope), DriftEvaluation.created_at >= cutoff, DriftEvaluation.created_at <= now,
            or_(DriftEvaluation.deployment_id.is_(None), DriftEvaluation.deployment_id.in_(select(Deployment.id).where(Deployment.owner_id == owner_id))))
        if model_name: query = query.where(DriftEvaluation.model_name == model_name)
        if deployment_id: query = query.where(DriftEvaluation.deployment_id == deployment_id)
        result = {}
        for model, value in (await db.execute(query.order_by(DriftEvaluation.created_at.desc(), DriftEvaluation.id.desc()))).all():
            if value is not None: result.setdefault(model,float(value))
        return result
    conditions = [Deployment.owner_id == owner_id, InferenceRequestMetric.timestamp >= cutoff, InferenceRequestMetric.timestamp <= now]
    if model_name: conditions.append(Deployment.model_name == model_name)
    if deployment_id: conditions.append(Deployment.id == deployment_id)
    if metric == 'error_rate':
        query = select(Deployment.model_name,func.sum(case((InferenceRequestMetric.failed.is_(True),1),else_=0))*1.0/func.count()).join(Deployment,Deployment.id==InferenceRequestMetric.deployment_id).where(*conditions).group_by(Deployment.model_name).having(func.count() >= minimum)
        return {name:float(value) for name,value in (await db.execute(query)).all()}
    if db.get_bind().dialect.name == 'postgresql':
        query = select(Deployment.model_name,func.percentile_cont(.95).within_group(InferenceRequestMetric.latency_ms)).join(Deployment,Deployment.id==InferenceRequestMetric.deployment_id).where(*conditions).group_by(Deployment.model_name).having(func.count() >= minimum)
        return {name:float(value) for name,value in (await db.execute(query)).all()}
    samples = {}
    query = select(Deployment.model_name,InferenceRequestMetric.latency_ms).join(Deployment,Deployment.id==InferenceRequestMetric.deployment_id).where(*conditions)
    async for name,value in await db.stream(query): samples.setdefault(name,[]).append(value)
    return {name:quantiles(values,n=100,method='inclusive')[94] if len(values)>1 else values[0] for name,values in samples.items() if len(values) >= minimum}

async def preview_windows(db, owner, payload):
    now = datetime.now(UTC)
    cutoff = now-timedelta(hours=payload.hours)
    conditions = [Deployment.owner_id == owner, InferenceRequestMetric.timestamp >= cutoff, InferenceRequestMetric.timestamp <= now]
    if payload.model_name: conditions.append(Deployment.model_name == payload.model_name)
    if payload.deployment_id: conditions.append(Deployment.id == payload.deployment_id)
    query = select(Deployment.model_name, InferenceRequestMetric.timestamp, InferenceRequestMetric.latency_ms, InferenceRequestMetric.failed).join(Deployment,Deployment.id==InferenceRequestMetric.deployment_id).where(*conditions).order_by(InferenceRequestMetric.timestamp.desc(),InferenceRequestMetric.id.desc()).limit(10001)
    rows = (await db.execute(query)).all()
    truncated = len(rows)>10000
    groups = {}
    for name,stamp,latency,failed in rows[:10000]:
        stamp = stamp.replace(tzinfo=UTC) if stamp.tzinfo is None else stamp
        start = int(stamp.timestamp()//payload.window_seconds)*payload.window_seconds
        groups.setdefault((name,start),[]).append((latency,failed))
    oldest = min((start for _,start in groups),default=0)
    points = []
    for (name,start),samples in groups.items():
        end = start+payload.window_seconds
        if len(samples)<payload.min_requests or end>now.timestamp() or start<cutoff.timestamp() or (truncated and start==oldest): continue
        values = sorted(value for value,_ in samples)
        value = sum(failed for _,failed in samples)/len(samples) if payload.metric=='error_rate' else (quantiles(values,n=100,method='inclusive')[94] if len(values)>1 else values[0])
        points.append({'model_name':name,'timestamp':datetime.fromtimestamp(end,UTC),'value':value})
    return sorted(points,key=lambda point:point['timestamp'])[-500:], truncated or len(points)>500
