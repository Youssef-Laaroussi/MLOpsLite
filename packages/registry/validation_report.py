"""Validation report schema shared with the offline worker; no API imports."""

CHECKS = ("schema_valid", "signature_valid", "artifact_available", "model_card_complete")


def pending_report() -> dict:
    return {
        "status": "not_checked",
        "checked_at": None,
        "artifact_available": False,
        "signature": None,
        "model_card": {"complete": False, "missing": ["Run validation first"]},
        "checks": dict.fromkeys(CHECKS, None),
        "check_details": dict.fromkeys(CHECKS, "Run validation first"),
        "passed": 0,
        "total": 4,
        "ready": False,
    }
