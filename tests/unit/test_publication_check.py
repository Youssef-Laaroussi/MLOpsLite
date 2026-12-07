"""The publication guard reports locations and categories, never matched values."""
import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_publication.py"
spec = importlib.util.spec_from_file_location("check_publication", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_detects_keys_tokens_and_personal_paths_without_returning_values():
    key = "sk-" + "x" * 48
    token = "eyJ" + "a" * 24 + "." + "b" * 24 + "." + "c" * 32
    personal_path = "/home/" + "example-person/project/file.csv"
    findings = module.scan_text("\n".join([key, token, personal_path]))
    assert findings == [(1, "provider API key"), (2, "access token"), (3, "personal filesystem path")]
    assert key not in str(findings) and token not in str(findings)


def test_allows_relative_paths_and_github_runner_directories():
    assert module.scan_text("../examples/iris\n/home/runner/work/project\nYOUR_API_KEY\n${SECRET_KEY}") == []
