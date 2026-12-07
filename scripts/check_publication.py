"""Check tracked/new public text files without printing matched secret values.

This guards the current checkout, not historical commits or hosted artifacts.
"""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATTERNS = {
    "access token": re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{15,}"),
    "provider API key": re.compile(r"\b(?:sk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,})"),
    "GitHub token": re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})"),
    "AWS access key": re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    "private key": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    "personal filesystem path": re.compile(r"(?:/home/(?!runner/|app/|mlite/)[A-Za-z0-9_.-]+/|/Users/[A-Za-z0-9_.-]+/)"),
}


def scan_text(text: str) -> list[tuple[int, str]]:
    return [(number, category) for number, line in enumerate(text.splitlines(), 1)
            for category, pattern in PATTERNS.items() if pattern.search(line)]


def main() -> int:
    output = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=ROOT,
    )
    failures = []
    scanned = 0
    for name in sorted(set(output.decode().split("\0")) - {""}):
        path = ROOT / name
        if not path.is_file() or path.is_symlink():
            continue
        parts = Path(name).parts
        private_environment = path.name == ".env" or (path.name.startswith(".env.") and path.name != ".env.example")
        if (set(parts) & {"secrets", ".aws", ".ssh", ".mlite"} or private_environment
                or path.name in {"admin.local.json", "credentials.json", "credentials.local.json"}):
            failures.append((name, 1, "private configuration file"))
            continue
        if path.stat().st_size > 2_000_000:
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        scanned += 1
        failures.extend((name, line, category) for line, category in scan_text(data.decode("utf-8", errors="replace")))
    for name, line, category in failures:
        print(f"{name}:{line}: {category} (value redacted)")
    print(f"Publication check: {scanned} text files, {len(failures)} finding(s). History is not scanned.")
    return bool(failures)


if __name__ == "__main__":
    raise SystemExit(main())
