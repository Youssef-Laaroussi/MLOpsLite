"""Bounded live provider validation using QA evidence only; never print credentials."""
import asyncio
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select

from packages.core.db.session import async_session_factory
from packages.core.models.account_settings import AccountConnection
from packages.core.security.credential_vault import unseal
from packages.core.security.workspace import SCOPE_KEY
from packages.core.services.copilot import ask_provider
from packages.core.services.copilot_dashboard import DashboardRead, read_dashboard_section


async def main(directory, only_case=None):
    work = Path(directory) if directory != "-" else None
    state = json.loads((work / "manifest.json").read_text()) if work else json.load(sys.stdin)
    project = state["resources"]["project"]
    async with async_session_factory() as db:
        connections = (await db.scalars(select(AccountConnection).where(
            AccountConnection.kind == "ai_provider", AccountConnection.encrypted_credentials.is_not(None),
        ))).all()
        configured = [item for item in connections if item.config.get("provider") == "deepseek"]
        if len(configured) != 1:
            raise RuntimeError("Expected one configured DeepSeek connection; no provider was invoked.")
        config = dict(configured[0].config)
        credentials = unseal(configured[0].encrypted_credentials)

    async def read(request):
        async with async_session_factory() as db:
            db.info[SCOPE_KEY] = state["user_id"]
            return await read_dashboard_section(db, request, project["id"])

    results = []
    cases = [
        ("greeting_fr", "Salut, ça va ?"),
        ("multiple_dashboard_tasks", "Donne le nombre de modèles de ce projet, puis compare leurs métriques de classification et de régression. Cite les sources et signale ce qui manque."),
        ("missing_evidence", "Quel est le coût exact de ces déploiements en euros ce mois-ci ? Réponds seulement si cette information est enregistrée, sinon indique ce qui manque."),
    ]
    for name, question in cases:
        if only_case and name != only_case:
            continue
        answer, sources = None, []
        try:
            overview = await read(DashboardRead(section="overview"))
            snapshot = {**overview, "days": 1, "project_name": project["name"]}
            answer, sources = await ask_provider(config, credentials, snapshot, question, "en", dashboard_reader=read)
            if name == "greeting_fr":
                assert answer.kind == "conversation" and answer.reply and not answer.findings and len(answer.reply) <= 600
                assert any(word in answer.reply.casefold() for word in ("salut", "bonjour", "va", "aider")), "French greeting not respected"
            elif name == "multiple_dashboard_tasks":
                assert answer.kind == "analysis" and answer.findings, "No cited dashboard answer"
                assert any(item["kind"] in ("model_versions", "model_quality") for item in sources), "Neither registered nor measured quality metrics were consulted"
            else:
                assert answer.limitations or answer.kind == "clarification", "Missing cost evidence was not disclosed"
            results.append({"case": name, "status": "PASS", "answer": answer.model_dump(),
                            "source_kinds": sorted({item["kind"] for item in sources})})
            print("PASS", name, flush=True)
        except Exception as exc:
            cause = exc.__cause__
            results.append({"case": name, "status": "FAIL", "error_type": type(exc).__name__, "detail": str(exc)[:500],
                            "cause_type": type(cause).__name__ if cause else None,
                            "cause": str(cause)[:2500] if cause else None,
                            "answer": answer.model_dump() if answer else None,
                            "source_kinds": sorted({item["kind"] for item in sources})})
            print("FAIL", name, type(exc).__name__, flush=True)
    output = {"captured_at": datetime.now(UTC).isoformat(), "provider": config["provider"],
              "model": config["model"], "scope": "QA project evidence only; service-level calls, not account login tests", "results": results}
    if work:
        path = work / "copilot-live-results.json"
        path.write_text(json.dumps(output, indent=2))
        os.chmod(path, 0o600)
    else:
        print("QA_RESULT=" + json.dumps(output), flush=True)
    return any(item["status"] != "PASS" for item in results)


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)))
