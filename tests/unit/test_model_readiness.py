"""Production gates must use fresh checks before changing any stages."""
from unittest.mock import AsyncMock
import pytest

from packages.core.models.model_registry import ModelStage, ModelVersion, RegisteredModel
from packages.registry.service import ModelRegistryService
from packages.registry.validation import PromotionBlocked
from packages.registry.validation_worker import card_missing


def test_model_card_requires_content_in_each_section():
    assert len(card_missing("# Model\nAn undocumented model")) == 4
    assert len(card_missing("## Intended use\n\n## Training data\n\n## Evaluation\n\n## Limitations\n")) == 4
    text = "\n".join(f"## {title}\nThis section contains a substantive description.\n" for title in ("Intended use", "Training data", "Evaluation", "Limitations"))
    assert card_missing(text) == []


@pytest.mark.asyncio
async def test_failed_gate_does_not_archive_or_promote(monkeypatch):
    session = AsyncMock()
    service = ModelRegistryService(session)
    model = RegisteredModel(id="m", name="example")
    version = ModelVersion(id="v", model_id="m", version=2, stage=ModelStage.STAGING)
    service.get_model_by_name = AsyncMock(return_value=model)
    service.get_version = AsyncMock(return_value=version)
    report = {"ready": False, "checks": {"signature_valid": True}, "passed": 3}
    checker = AsyncMock(return_value=report)
    monkeypatch.setattr("packages.registry.validation.ModelValidationService.check", checker)
    monkeypatch.setattr("packages.core.security.audit.AuditService.log", AsyncMock())
    with pytest.raises(PromotionBlocked):
        await service.promote("example", 2, ModelStage.PRODUCTION)
    checker.assert_awaited_once_with(version, force=True)
    session.execute.assert_not_awaited()
    assert version.stage == ModelStage.STAGING


@pytest.mark.asyncio
async def test_explicit_override_keeps_failed_checks_and_records_reason(monkeypatch):
    from unittest.mock import MagicMock
    session = AsyncMock()
    session.info = {"workspace_user_id": "owner"}
    service = ModelRegistryService(session)
    version = ModelVersion(id="v", model_id="m", version=2, stage=ModelStage.STAGING)
    service.get_model_by_name = AsyncMock(return_value=RegisteredModel(id="m", name="example"))
    service.get_version = AsyncMock(return_value=version)
    rows = MagicMock()
    rows.scalars.return_value.all.return_value = []
    session.execute.return_value = rows
    report = {"ready": False, "checks": {"signature_valid": True}, "passed": 3}
    checker = AsyncMock(return_value=report)
    audit = AsyncMock()
    monkeypatch.setattr("packages.registry.validation.ModelValidationService.check", checker)
    monkeypatch.setattr("packages.core.security.audit.AuditService.log", audit)
    with pytest.raises(ValueError):
        await service.promote("example", 2, ModelStage.PRODUCTION, force=True)
    assert version.stage == ModelStage.STAGING
    result = await service.promote("example", 2, ModelStage.PRODUCTION, force=True, force_reason="Approved exception for demonstration")
    assert result.stage == ModelStage.PRODUCTION
    checker.assert_awaited_once_with(version, force=True)
    metadata = audit.await_args.kwargs["changes"]
    assert metadata["override_requested"] is True
    assert metadata["override_reason"] == "Approved exception for demonstration"
    assert metadata["validation"]["passed"] == 3
