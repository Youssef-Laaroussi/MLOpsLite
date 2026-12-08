"""Offline worker: model code runs only inside an isolated Docker container."""

import json
import re
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

from packages.registry.validation_report import CHECKS, pending_report

CARD_SECTIONS = {
    "intended_use": ("intended use", "usage", "purpose", "use case"),
    "training_data": ("training data", "data", "dataset", "datasets"),
    "evaluation": ("evaluation", "metrics", "performance"),
    "limitations": ("limitations", "limits", "risks", "ethical considerations"),
}
CARD_NAMES = {"readme.md", "model_card.md", "model-card.md", "model_card.json"}


def card_missing(text: str, *, is_json: bool = False) -> list[str]:
    if is_json:
        try:
            sections = json.loads(text)
        except ValueError:
            return list(CARD_SECTIONS)
        return [
            key
            for key in CARD_SECTIONS
            if not isinstance(sections, dict)
            or not isinstance(sections.get(key), str)
            or len(sections[key].strip()) < 10
        ]
    parts = re.split(r"(?m)^#{1,6}\s+(.+?)\s*#*\s*$", text)
    sections = {
        parts[index].lower().strip(): parts[index + 1].strip()
        for index in range(1, len(parts) - 1, 2)
    }
    return [
        key
        for key, aliases in CARD_SECTIONS.items()
        if not any(
            any(alias == heading or heading.startswith(alias + " ") for alias in aliases)
            and len(body) >= 10
            for heading, body in sections.items()
        )
    ]


def _card_candidates(local: Path, run_id: str | None, workspace: str) -> list[Path]:
    return [
        path
        for root in (local, Path("/app/bundle/cards"))
        for path in root.rglob("*")
        if path.is_file() and path.name.lower() in CARD_NAMES
    ]


def validate(payload: dict) -> dict:
    import mlflow
    from mlflow.models import Model, validate_schema

    report = pending_report()
    report.update(
        status="completed",
        checked_at=datetime.now(UTC).isoformat(),
        checks=dict.fromkeys(CHECKS, False),
    )
    details = report["check_details"]
    if not payload.get("uri"):
        details.update(dict.fromkeys(CHECKS, "Register a model artifact before validation"))
        return report
    with tempfile.TemporaryDirectory(prefix="mlite-model-check-") as workspace:
        try:
            local = Path(payload["uri"])
            if local != Path("/app/bundle/model"):
                raise ValueError("Validation requires a local artifact snapshot")
            manifest = Model.load(str(local / "MLmodel"))
            report["signature"] = manifest.signature.to_dict() if manifest.signature else None
        except Exception as exc:
            details.update(
                dict.fromkeys(
                    CHECKS, f"Model manifest or files cannot be read ({type(exc).__name__})"
                )
            )
            return report

        model = None
        try:
            model = mlflow.pyfunc.load_model(str(local))
            report["checks"]["artifact_available"] = True
            report["artifact_available"] = True
            details["artifact_available"] = "Model files downloaded and model loaded successfully"
        except Exception as exc:
            details["artifact_available"] = (
                f"Model cannot be loaded ({type(exc).__name__}); check files and runtime dependencies"
            )

        example = None
        try:
            if not manifest.signature or not manifest.signature.inputs:
                raise ValueError("Log an input schema with the model")
            example = manifest.load_input_example(str(local))
            if example is None:
                raise ValueError("Log an input_example with the model to test its schema")
            validate_schema(example, manifest.signature.inputs)
            report["checks"]["schema_valid"] = True
            details["schema_valid"] = "Logged input example conforms to the declared input schema"
        except ValueError as exc:
            details["schema_valid"] = str(exc)[:350]
        except Exception as exc:
            details["schema_valid"] = f"Input example or schema is invalid ({type(exc).__name__})"

        try:
            if model is None or not report["checks"]["schema_valid"]:
                raise ValueError("A loadable model and valid input example are required")
            if not manifest.signature.outputs:
                raise ValueError("Log an output schema with the model")
            predictions = model.predict(example)
            validate_schema(predictions, manifest.signature.outputs)
            report["checks"]["signature_valid"] = True
            details["signature_valid"] = (
                "Trial prediction succeeded and output conforms to the declared output schema"
            )
        except ValueError as exc:
            details["signature_valid"] = str(exc)[:350]
        except Exception as exc:
            details["signature_valid"] = (
                f"Trial prediction or output validation failed ({type(exc).__name__})"
            )

        missing = ["Model-card document"]
        try:
            candidates = _card_candidates(local, payload.get("run_id"), workspace)
            if candidates:
                results = [
                    card_missing(
                        path.read_text(encoding="utf-8"), is_json=path.suffix.lower() == ".json"
                    )
                    for path in candidates
                    if path.stat().st_size <= 1_000_000
                ]
                if results:
                    missing = min(results, key=len)
            if not payload.get("metrics"):
                missing = [*missing, "Recorded evaluation metrics"]
            report["checks"]["model_card_complete"] = not missing
            details["model_card_complete"] = (
                "Documentation contains intended use, training data, evaluation and limitations"
                if not missing
                else "Missing documentation: " + ", ".join(missing)
            )
        except Exception as exc:
            details["model_card_complete"] = (
                f"Model-card document cannot be checked ({type(exc).__name__})"
            )
        report["model_card"] = {
            "complete": report["checks"]["model_card_complete"],
            "missing": missing,
        }
    return report


if __name__ == "__main__":
    report = validate(json.loads(Path(sys.argv[1]).read_text()))
    report["passed"] = sum(report["checks"].values())
    report["total"] = 4
    report["ready"] = all(report["checks"].values())
    Path(sys.argv[2]).write_text(json.dumps(report))
