"""Copilot dashboard tools use real scoped SQL, including for administrator accounts."""
import pytest

from packages.core.services.copilot_dashboard import SECTIONS
from tests.unit.security.test_workspace_api import workspace_client  # noqa: F401
from tests.unit.security.test_workspace_isolation import database  # noqa: F401


@pytest.mark.asyncio
@pytest.mark.parametrize("account", ["a", "b", "admin"])
async def test_all_copilot_sections_respect_workspace_scope(workspace_client, account):
    client, _ = workspace_client
    headers = {"X-Test-Account": account}
    catalogue = await client.get("/api/v1/copilot/sections", headers=headers)
    assert catalogue.status_code == 200
    assert set(catalogue.json()["sections"]) == set(SECTIONS)
    for section in SECTIONS:
        response = await client.get(f"/api/v1/copilot/sections/{section}", headers=headers)
        assert response.status_code == 200, response.text
        page = response.json()
        for source in page["sources"]:
            for other in {"a", "b", "admin"} - {account}:
                assert source["title"] not in {f"data-{other}", f"model-{other}", f"private-{other}"}
        assert isinstance(page["has_more"], bool)
        assert len(page["sources"]) <= 8
    own = await client.get("/api/v1/copilot/sections/models", headers=headers)
    assert [item["title"] for item in own.json()["sources"]] == [f"model-{account}"]


@pytest.mark.asyncio
async def test_copilot_search_pagination_and_foreign_project(workspace_client):
    client, _ = workspace_client
    assert (await client.get("/api/v1/copilot/sections/models?project_id=p-b")).status_code == 404
    for query in ("query=missing", "page=2", "query=%25"):
        response = await client.get(f"/api/v1/copilot/sections/models?{query}")
        assert response.status_code == 200
        assert response.json()["sources"] == []
    for query in ("page=0", "page_size=1000", "days=31"):
        assert (await client.get(f"/api/v1/copilot/sections/models?{query}")).status_code == 422
    assert (await client.get("/api/v1/copilot/sections/credentials")).status_code == 422
