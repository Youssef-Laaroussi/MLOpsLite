"""MLOpsLite Model Registry package."""

__all__ = ["ModelRegistryService"]


def __getattr__(name: str):
    # Offline workers must not initialize API database connections or settings.
    if name == "ModelRegistryService":
        from packages.registry.service import ModelRegistryService

        return ModelRegistryService
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
