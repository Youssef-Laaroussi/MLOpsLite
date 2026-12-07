"""Create a private local Compose configuration without replacing existing secrets."""

import os
import secrets
from pathlib import Path


def configure(directory: Path) -> bool:
    destination = directory / ".env"
    if destination.exists() or destination.is_symlink():
        return False
    template = (directory / ".env.example").read_text(encoding="utf-8")
    database_password, storage_password, signing_key = (secrets.token_hex(32) for _ in range(3))
    replacements = {
        "POSTGRES_PASSWORD": database_password,
        "MINIO_ROOT_PASSWORD": storage_password,
        "AWS_SECRET_ACCESS_KEY": storage_password,
        "SECRET_KEY": signing_key,
        "DATABASE_URL": f"postgresql+asyncpg://mlite_user:{database_password}@mlite-db:5432/mlite_db",
        "MLFLOW_DATABASE_URL": f"postgresql://mlite_user:{database_password}@mlite-db:5432/mlflow_db",
    }
    lines = template.splitlines()
    found = set()
    for index, line in enumerate(lines):
        key = line.partition("=")[0]
        if key in replacements:
            lines[index] = f"{key}={replacements[key]}"
            found.add(key)
    if found != replacements.keys():
        raise ValueError("The environment template is missing required configuration fields.")
    try:
        descriptor = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        return False
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            stream.write("\n".join(lines) + "\n")
            stream.flush()
            os.fsync(stream.fileno())
    except OSError:
        destination.unlink(missing_ok=True)
        raise
    return True


if __name__ == "__main__":
    created = configure(Path(__file__).resolve().parents[1])
    print("Created private .env with unique installation secrets." if created else
          "Existing .env preserved. No secrets or service credentials changed.")
