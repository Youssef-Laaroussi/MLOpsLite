"""Account integrations with encrypted credentials and approved destinations."""

import asyncio
import hashlib
import hmac
import json
import logging
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException

from packages.core.security.credential_vault import unseal

KINDS = {"github", "kubernetes", "email", "slack", "webhook"}


class IntegrationURLRedactor(logging.Filter):
    """HTTPX logs full URLs at INFO, including secret webhook paths and queries."""

    def filter(self, record):
        def redact(match):
            parsed = urlparse(match.group(0))
            return f"{parsed.scheme}://{parsed.hostname}/[redacted]"

        record.msg = re.sub(r"https?://[^\s\"']+", redact, record.getMessage())
        record.args = ()
        return True


logging.getLogger("httpx").addFilter(IntegrationURLRedactor())


def approved_destination(url, *, smtp=False):
    try:
        parsed = urlparse(url)
        port = parsed.port or (587 if smtp else 443)
    except ValueError as exc:
        raise HTTPException(422, "Use a valid integration URL and port.") from exc
    if not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        raise HTTPException(422, "Use a destination URL without embedded credentials or fragments.")
    defaults = {"api.github.com", "hooks.slack.com", "smtp.gmail.com", "smtp.office365.com"}
    approved = defaults | {
        value.strip().lower()
        for value in os.getenv("MLITE_INTEGRATION_ALLOWED_HOSTS", "").split(",")
        if value.strip()
    }
    hostname = parsed.hostname.lower()
    custom = f"{hostname}:{port}" in approved
    if hostname not in approved and not custom:
        raise HTTPException(
            422,
            "Destination is not approved by this installation. Ask the administrator to add its host:port to MLITE_INTEGRATION_ALLOWED_HOSTS.",
        )
    if parsed.scheme != "https" and not smtp and not custom:
        raise HTTPException(422, "Use HTTPS for integration destinations.")
    if not smtp and parsed.scheme not in ("http", "https"):
        raise HTTPException(422, "Integration destinations must use HTTP or HTTPS.")
    return parsed


def validate_connection(kind, config, credentials, *, installation_managed=False):
    if kind not in KINDS:
        raise HTTPException(404, "Unknown account integration.")
    config, credentials = dict(config), dict(credentials)
    allowed = {
        "github": ({"repository"}, {"token"}),
        "kubernetes": ({"url", "namespace"}, {"token", "ca_certificate"}),
        "email": ({"smtp_host", "smtp_port", "smtp_user", "from_email", "tls"}, {"password"}),
        "slack": (set(), {"url"}),
        "webhook": (set(), {"url", "secret"}),
    }
    fields, secrets = allowed[kind]
    if (
        set(config) - fields
        or set(credentials) - secrets
        or any(len(str(value)) > 65536 for value in [*config.values(), *credentials.values()])
    ):
        raise HTTPException(422, "Unknown integration field or oversized credential.")
    if kind == "github":
        repository = (
            str(config.get("repository", ""))
            .strip()
            .removeprefix("https://github.com/")
            .removesuffix(".git")
            .strip("/")
        )
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository) or any(
            part in (".", "..") for part in repository.split("/")
        ):
            raise HTTPException(
                422, "Enter a GitHub repository as owner/repository or its HTTPS URL."
            )
        config["repository"] = repository
    elif kind in ("slack", "webhook"):
        url = credentials.get("url", "")
        parsed = approved_destination(url)
        if kind == "slack" and (
            parsed.hostname != "hooks.slack.com" or not parsed.path.startswith("/services/")
        ):
            raise HTTPException(
                422, "Use a Slack incoming webhook URL from hooks.slack.com/services/."
            )
    elif kind == "kubernetes":
        approved_destination(str(config.get("url", "")))
        config["namespace"] = str(config.get("namespace", "default"))
        if not credentials.get("token") or not re.fullmatch(
            r"[a-z0-9][a-z0-9-]{0,62}", config["namespace"]
        ):
            raise HTTPException(422, "Provide a service-account token and a valid namespace.")
    elif kind == "email":
        host = str(config.get("smtp_host", ""))
        try:
            port = int(config.get("smtp_port", 587))
        except (ValueError, TypeError) as exc:
            raise HTTPException(422, "Invalid SMTP port.") from exc
        if not 1 <= port <= 65535:
            raise HTTPException(422, "Invalid SMTP port.")
        if not installation_managed:
            approved_destination(f"https://{host}:{port}", smtp=True)
        if config.get("tls", "starttls") not in ("starttls", "ssl"):
            raise HTTPException(422, "SMTP requires STARTTLS or implicit TLS.")
        if not re.fullmatch(r"[^\s@<>]+@[^\s@<>]+", str(config.get("from_email", ""))):
            raise HTTPException(422, "Enter a valid sender email address.")
        config["smtp_port"], config["tls"] = port, config.get("tls", "starttls")
    return config, credentials


def smtp_client(config, credentials):
    context = ssl.create_default_context()
    constructor = smtplib.SMTP_SSL if config["tls"] == "ssl" else smtplib.SMTP
    kwargs = {"context": context} if config["tls"] == "ssl" else {}
    client = constructor(str(config["smtp_host"]), int(config["smtp_port"]), timeout=10, **kwargs)
    try:
        client.ehlo()
        if config["tls"] == "starttls":
            client.starttls(context=context)
            client.ehlo()
        if config.get("smtp_user"):
            client.login(str(config["smtp_user"]), credentials.get("password", ""))
        return client
    except Exception:
        client.close()
        raise


async def probe_connection(kind, config, credentials):
    if kind == "email":

        def probe():
            with smtp_client(config, credentials) as client:
                code, _ = client.noop()
                if code != 250:
                    raise ValueError("SMTP verification failed")

        await asyncio.to_thread(probe)
        return "verified", "SMTP connection verified; no email was sent."
    if kind in ("slack", "webhook"):
        return (
            "configured",
            "Credentials saved. Queue a test notification to verify actual delivery.",
        )
    if kind == "github":
        headers = {"Accept": "application/vnd.github+json"}
        if credentials.get("token"):
            headers["Authorization"] = "Bearer " + credentials["token"]
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
            response = await client.get(
                f"https://api.github.com/repos/{config['repository']}", headers=headers
            )
            response.raise_for_status()
            data = response.json()
            if data.get("full_name", "").lower() != config["repository"].lower():
                raise ValueError("Repository verification failed")
        return "verified", "Repository access verified."
    context = ssl.create_default_context()
    if credentials.get("ca_certificate"):
        context.load_verify_locations(cadata=credentials["ca_certificate"])
    async with httpx.AsyncClient(timeout=8, verify=context, follow_redirects=False) as client:
        response = await client.post(
            str(config["url"]).rstrip("/")
            + "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews",
            headers={"Authorization": "Bearer " + credentials["token"]},
            json={
                "apiVersion": "authorization.k8s.io/v1",
                "kind": "SelfSubjectAccessReview",
                "spec": {
                    "resourceAttributes": {
                        "namespace": config["namespace"],
                        "verb": "list",
                        "resource": "pods",
                    }
                },
            },
        )
        response.raise_for_status()
        if response.json().get("status", {}).get("allowed") is not True:
            raise ValueError("Token cannot list pods in this namespace")
    return "verified", "Cluster authorization verified for the selected namespace."


def connection_view(connection):
    return {
        "kind": connection.kind,
        "config": connection.config,
        "credentials_saved": bool(connection.encrypted_credentials),
        "status": connection.status,
        "verified_at": connection.verified_at,
        "last_error": connection.last_error,
    }


async def deliver(connection, user, payload, delivery_id):
    config, credentials = validate_connection(
        connection.kind,
        connection.config,
        unseal(connection.encrypted_credentials),
        installation_managed=getattr(connection, "installation_managed", False),
    )
    text = "\n\n".join(f"{event['title']}\n{event['message']}" for event in payload["events"])
    if connection.kind == "email":

        def send():
            message = EmailMessage()
            message["Subject"], message["From"], message["To"] = (
                "MLOpsLite notification",
                str(config["from_email"]),
                user.email,
            )
            message["Message-ID"] = f"<{delivery_id}@mlite.local>"
            message.set_content(text)
            with smtp_client(config, credentials) as client:
                client.send_message(message)

        await asyncio.to_thread(send)
        return
    body = json.dumps(
        {"text": text[:35000]}
        if connection.kind == "slack"
        else {"delivery_id": delivery_id, **payload},
        separators=(",", ":"),
    ).encode()
    headers = {"Content-Type": "application/json", "X-MLite-Delivery-ID": delivery_id}
    if connection.kind == "webhook" and credentials.get("secret"):
        headers["X-MLite-Signature"] = (
            "sha256=" + hmac.new(credentials["secret"].encode(), body, hashlib.sha256).hexdigest()
        )
    async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
        response = await client.post(credentials["url"], content=body, headers=headers)
        response.raise_for_status()
        if response.status_code >= 300 or (
            connection.kind == "slack" and response.text.strip() != "ok"
        ):
            raise ValueError("Delivery was not acknowledged")
