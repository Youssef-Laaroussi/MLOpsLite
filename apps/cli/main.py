"""MLOpsLite CLI — main entry point.

Command hierarchy:
  mlite init <project-name>
  mlite config [view|set|get]
  mlite status
  mlite experiment [run|list]
  mlite model [list|register|promote|compare]
  mlite deploy <model> --version <v> [--port <p>]
  mlite deployment [list|stop|status]
  mlite data [add|list|info|validate|dvc-init|push|pull|checkout]
  mlite monitor [drift|performance]
  mlite alert [list|ack|resolve]
"""

import typer
from rich.console import Console

from apps.cli.commands import (
    alert_cmd,
    audit_cmd,
    auth_cmd,
    config_cmd,
    data_cmd,
    deploy_cmd,
    experiment_cmd,
    init_cmd,
    instance_cmd,
    model_cmd,
    monitor_cmd,
    rollback_cmd,
    status_cmd,
)

console = Console()

app = typer.Typer(
    name="mlite",
    help="🚀 MLOpsLite — Lightweight Self-Hosted MLOps Platform CLI",
    no_args_is_help=True,
    rich_markup_mode="rich",
)

# ── Register sub-commands ───────────────────────────────────
app.command("init")(init_cmd.init)
app.add_typer(instance_cmd.app, name="instance", help="Initialize or migrate this local MLOpsLite installation")
app.command("status")(status_cmd.status)
app.command("login", help="Log in to MLOpsLite and store credentials locally")(auth_cmd.login)
app.command("logout", help="Log out and clear stored credentials")(auth_cmd.logout)
app.command("whoami", help="Display authenticated user profile and permissions")(auth_cmd.whoami)
app.command("deploy", help="Deploy a registered model version to Docker container")(
    deploy_cmd.deploy_model_action
)
app.add_typer(config_cmd.app, name="config", help="View and manage CLI configuration")
app.add_typer(experiment_cmd.app, name="experiment", help="Manage experiments and training runs")
app.add_typer(model_cmd.app, name="model", help="Manage model registry and promotions")
app.add_typer(deploy_cmd.app, name="deployment", help="Manage active model deployments")
app.add_typer(data_cmd.app, name="data", help="Manage datasets, schemas, and DVC sync")
app.add_typer(monitor_cmd.app, name="monitor", help="Monitor feature drift and model performance")
app.add_typer(alert_cmd.app, name="alert", help="Manage alerts and incident notifications")
app.command("rollback", help="Roll back a model to a previous version")(rollback_cmd.rollback)
app.add_typer(rollback_cmd.app, name="rollback-policy", help="Manage auto-rollback policies")
app.add_typer(auth_cmd.api_key_app, name="api-key", help="Manage API keys for CI/CD and automation")
app.add_typer(auth_cmd.user_app, name="user", help="Manage user accounts (Admin only)")
app.add_typer(
    audit_cmd.app, name="audit", help="Inspect immutable compliance and operational audit logs"
)


if __name__ == "__main__":
    app()
