"""Known provider defaults; users supply model identifiers and their own credentials."""

HOSTED_ENDPOINTS = {"deepseek": "https://api.deepseek.com", "openai": "https://api.openai.com/v1"}
DEFAULT_OLLAMA_URL = "http://ollama:11434"


def effective_config(value):
    config = dict(value)
    provider = config.get("provider", "disabled")
    endpoint = str(config.get("base_url", "")).strip().rstrip("/")
    # Preserve credentials when migrating older custom configurations for known providers.
    if provider == "external":
        if endpoint in ("https://api.deepseek.com", "https://api.deepseek.com/v1"):
            provider = "deepseek"
        elif endpoint == HOSTED_ENDPOINTS["openai"]:
            provider = "openai"
    return {"provider": provider,
            "base_url": HOSTED_ENDPOINTS.get(provider, endpoint or (DEFAULT_OLLAMA_URL if provider == "ollama" else "")),
            "model": str(config.get("model", "")).strip()}
