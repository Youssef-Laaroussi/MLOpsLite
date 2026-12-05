"""API-key permissions are enforced at both route and permission dependencies."""

from fastapi import HTTPException


def required_scope(path, method):
    path = path.removeprefix("/api/v1").strip("/")
    pieces = path.split("/")
    group, operation = pieces[0], pieces[-1]
    read = method in ("GET", "HEAD", "OPTIONS")
    if path == "auth/me" and read:
        return None
    if group in ("health", "ready", "live") and read:
        return None
    if group == "audit":
        return "audit:view" if read else "__not_allowed__"
    if group == "users":
        return "user:view" if read else "user:manage"
    if group == "rollback":
        return "rollback_policy:view" if read else "rollback_policy:manage"
    families = {
        "projects": "project",
        "datasets": "dataset",
        "models": "model",
        "deployments": "deployment",
        "experiments": "experiment",
        "monitoring": "monitoring",
        "alerts": "alert",
    }
    if group not in families:
        return "__not_allowed__"
    family = families[group]
    if read:
        return f"{family}:view"
    if family == "deployment":
        action = (
            "predict"
            if operation == "predict"
            else "view"
            if operation in ("health", "readiness")
            else "stop"
            if operation == "stop"
            else "rollback"
            if operation == "rollback"
            else "create"
        )
        if operation == "feedback":
            return "monitoring:configure"
    elif family == "model":
        action = (
            "delete" if method == "DELETE" else "promote" if operation == "promote" else "register"
        )
    elif family == "experiment":
        action = "run"
    elif family in ("monitoring", "alert"):
        action = "acknowledge" if family == "alert" and operation == "acknowledge" else "configure"
    else:
        action = (
            "delete"
            if method == "DELETE"
            else "update"
            if method in ("PUT", "PATCH") and family == "project"
            else "create"
        )
    return f"{family}:{action}"


def enforce_key_scope(request, scopes):
    path = request.url.path
    if (
        path.startswith("/api/v1/auth/security")
        or path in ("/api/v1/auth/password", "/api/v1/auth/logout")
        or (path.startswith("/api/v1/settings/") and request.method not in ("GET", "HEAD"))
        or (path.startswith("/api/v1/auth/api-keys") and request.method != "GET")
    ):
        raise HTTPException(
            403, "API keys cannot manage account credentials or sessions. Use your browser session."
        )
    if scopes is None:
        return
    allowed = scopes.get("permissions", [])
    needed = required_scope(path, request.method)
    if needed is not None and needed not in allowed:
        raise HTTPException(
            403, "This API key does not grant the permission required by this operation."
        )
