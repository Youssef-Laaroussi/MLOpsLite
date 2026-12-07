"""A concurrent MLflow import must preserve the outer transaction and ownership."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from apps.api.errors import NotFoundError
from packages.tracking.workspace import authorize_experiment


@pytest.mark.asyncio
@pytest.mark.parametrize("winner_owner", ["owner", "someone-else", None])
async def test_import_collision_reuses_only_the_same_owner(winner_owner):
    session = AsyncMock()
    session.add = MagicMock()
    session.begin_nested = MagicMock()
    savepoint = session.begin_nested.return_value
    savepoint.__aenter__ = AsyncMock()
    savepoint.__aexit__ = AsyncMock(return_value=False)
    winner = SimpleNamespace(owner_id=winner_owner, experiment_id="exp") if winner_owner else None
    session.scalar.side_effect = [None, SimpleNamespace(id="project"), winner]
    session.flush.side_effect = IntegrityError("insert", {}, Exception("duplicate"))
    experiment = SimpleNamespace(name="QA", tags={"mlite.project": "owned-project"})
    if winner_owner == "owner":
        assert await authorize_experiment(None, session, "owner", "exp", experiment) is winner
    else:
        with pytest.raises(NotFoundError if winner_owner else IntegrityError):
            await authorize_experiment(None, session, "owner", "exp", experiment)
    session.rollback.assert_not_called()

