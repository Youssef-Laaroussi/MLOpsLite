"""Authenticated encryption for account credentials, separated from JWT signing."""

import base64
import hashlib
import hmac
import json

from cryptography.fernet import Fernet


def cipher():
    from apps.api.config import get_settings

    secret = get_settings().jwt_secret_key.encode()
    key = hmac.new(secret, b"mlite/account-credentials/v1", hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(value: dict) -> str:
    return cipher().encrypt(json.dumps(value).encode()).decode()


def unseal(value: str | None) -> dict:
    return json.loads(cipher().decrypt(value.encode())) if value else {}
