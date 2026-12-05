# Account settings

Open **Settings** in the workspace sidebar. Configuration belongs to the signed-in
account and is stored in the database. A browser cache only improves initial
display; API writes are validated and durable. Switching accounts clears queries
and uses separate browser drafts and cache keys. No request accepts an arbitrary
account ID for these settings.

| Section | Working behavior |
| --- | --- |
| General | Save/discard workspace name, dataset creation format, regional formatting, experiment draft persistence and optional release checks. Workspace name appears in the sidebar. |
| Profile | Save display name, job title, organization, location, bio, real PNG/JPEG/WebP avatar, timezone, formatting language and theme. Email is the sign-in identity and is displayed as information. |
| Security | Change password with current-password verification, show actual authorized sessions, revoke another session or all others, enroll/confirm/disable authenticator 2FA, copy/download one-time recovery codes, and inspect security activity. |
| Integrations | Inspect real installation health and installed DVC/Evidently versions. Save/check/disconnect account GitHub, Kubernetes, Slack, SMTP or webhook connections. Secret values are encrypted and are never returned by the API. |
| Activity & Logs | Search/filter/refresh actual account audit entries. Select an owned deployment to read its actual Docker output, search/copy output or refresh. The server limits the tail to 1,000 lines; the UI requests 300. |
| Notifications | Configure channels, persist category switches and real-time/daily/weekly cadence, queue test deliveries, inspect actual delivery attempts and retry failed deliveries. No channel is enabled by default. |
| API Keys | Create account-inherited, read-only, prediction or custom permission keys; select expiration; copy the secret once; refresh and revoke. Scopes are intersected with the account role on the server. Usage counts valid-key HTTP requests, including scope-denied requests, across all time. No monthly quota is invented. |
| Preferences | Save/reset theme, date/number formatting, default dataset project, refresh interval, log level, editor palette/font size and log timestamps. Dashboard/monitoring refresh and the deployment log viewer consume these choices. |

**About** also shows the real build and runtime versions, copyable full commit,
project links, expandable technologies and an on-demand release-registry check.
Automatic release checks are opt-in in General. A release check never upgrades
the installation.

## Personal preferences and installation capabilities

Formatting language changes dates and numbers; interface text remains English.
General, Profile and Preferences use one canonical timezone/theme configuration.
The default project is used when creating datasets. Unfinished experiment form
drafts are optional browser-local data and are separated by account.

MLflow model serving, MinIO/S3, Docker/CPU, private workspace ownership and
mandatory model versioning describe the supported installation. The original controls and cards remain visible. Unsupported GPU/ONNX/Pickle
choices are disabled, and required installation settings remain read-only.
Instance storage and account administration remain in **Administration**.

## Security implementation

Each sign-in creates a database session with expiry and a hashed rotating refresh
token. Access tokens reference that session and are checked against revocation.
An existing token can be upgraded when opening the application. Password changes,
2FA enrollment confirmation and “sign out other sessions” revoke other sessions.
Logout revokes the current server session when the server is reachable; the local
session is removed immediately even if the installation is offline.

Authenticator enrollment uses **PyOTP TOTP** and an actual QR provisioning URI.
Enrollment expires after ten minutes and requires password verification. Codes
are checked over a one-step clock allowance and the last accepted counter is
stored to reject replay. Five invalid factor attempts lock verification for five
minutes. Recovery codes are random, hashed, displayed once and consumed once.
The UI never automatically enrolls or disables 2FA on a user's behalf.

Integration credentials and TOTP seeds use **cryptography Fernet**, with a
domain-separated key derived from the installation's `SECRET_KEY`. Preserve this
key and database backups together. Changing it without migrating encrypted
credentials requires reconnecting integrations and recovering enrolled accounts.
Webhook URLs are secrets, including their path/query; outbound HTTP logging
redacts URLs. API key secrets and recovery codes are never stored in plaintext.

## Connect external tools

GitHub verification calls the repository API using the optional token; **Open**
opens that configured repository. It does not install a GitHub App or create a
CI pipeline. Kubernetes verification performs a real SelfSubjectAccessReview for
listing pods in the chosen namespace; MLOpsLite model serving still uses Docker.

For custom SMTP, Kubernetes or webhook destinations, the installer supplies
approved `host:port` values in `MLITE_INTEGRATION_ALLOWED_HOSTS` and recreates the
API service. The Compose file passes this environment variable to the API.
Do not place tokens or webhook paths in the allowlist. For example:

```dotenv
MLITE_INTEGRATION_ALLOWED_HOSTS=smtp.example.org:587,events.example.org:443,kubernetes.example.org:6443
```

TLS certificates are verified; SMTP requires STARTTLS or implicit TLS. Known
GitHub/Slack/Gmail/Office365 hosts are recognized by default. A custom `host:port`
can explicitly allow HTTP for a local receiver; use HTTPS for production.

SMTP checks authentication/NOOP without sending mail. Notifications go to the
account's own email. Existing installation SMTP can be used when configured;
account-specific credentials are optional in that case. Slack/webhook saving
reports **configured**, and a successful test delivery changes it to **verified**.

## Events and actual deliveries

The API/background database sessions capture committed project/model/deployment
audit events and alert/drift events. Terminal MLflow runs belonging to the account
are polled through the real MLflow client after notifications are enabled. The
poll reads the latest 1,000 runs for that account's experiments; this is a bounded
poll, not an exhaustive historical replay. Event categories have independent
switches. Changes to notification preferences apply to future events.

A durable database outbox groups matching events by channel. A worker checks it
every 15 seconds. Real-time delivery uses that polling interval; daily digests
are scheduled at 09:00 in the saved timezone, weekly digests on Monday at 09:00.
Digests include up to 50 events plus the total/truncation indicator. Captured
events are retained for 30 days. Worker downtime beyond retention is not an
unlimited notification archive.

Delivery becomes **sent** after SMTP acceptance or a successful HTTP
acknowledgment; Slack must return `ok`. This confirms transport acceptance,
not that a person read the message. Failures retry three times with backoff;
the delivery history shows status, attempts and sanitized errors. Disabling a
channel cancels its pending non-test deliveries. Explicit test delivery works
without subscribing to event categories and is rate-limited to five per five
minutes. Webhooks include a stable delivery ID and an optional HMAC-SHA256
signature (`X-MLite-Signature`); receivers should deduplicate that ID because
network failures can produce at-least-once delivery.

Legacy alert-channel delivery is preserved until personal notification
preferences are explicitly saved. Afterward the personal outbox owns category
selection, cadence and delivery, preventing duplicate legacy broadcasts.

## Verification

Targeted HTTP/SQLite journeys verify persistence, account boundaries, image
validation, scoped key enforcement/metering/revocation, rotating refresh tokens,
session revocation, password change, actual PyOTP enrollment/replay/recovery,
encrypted connections, outbox filtering/retries/digests, log access ownership
and an idempotent migration. External transports are replaced in tests; no
email or Slack message is sent during automated validation.

Frontend tests cover saving and failed-write recovery for the eight screens,
actual delivery states, connection forms, shared formatting/theme/editor/refresh
preferences, draft isolation and the deployment log view. Existing auth/workspace
checks verify compatibility. The implementation follows the
[PyOTP guidance](https://pyauth.github.io/pyotp/),
[Fernet API](https://cryptography.io/en/stable/fernet/) and
[OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
