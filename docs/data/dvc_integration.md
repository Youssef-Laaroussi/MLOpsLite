# Dataset version control with Git, DVC and MinIO

Open **Datasets → choose a dataset → DVC Version Control**. This tab is available
to every account for its own datasets. Dataset write permission is required to
create a snapshot or verify restoration; it is not an instance Admin-only feature.

## Dashboard workflow

1. Select an uploaded dataset version.
2. Choose **Track & push with DVC**. MLOpsLite checks the uploaded file's SHA-256,
   initializes an isolated Git/DVC repository, executes `dvc add` and `dvc push`,
   and commits the real `.dvc` pointer and public remote configuration to Git.
3. The panel displays the actual Git commit, DVC content hash/algorithm, DVC version
   and push completion time. An ordinary SHA-256 upload fingerprint is not counted
   as DVC tracking. A failed command never records a successful snapshot.
4. Choose **Verify restore from MinIO**. MLOpsLite clones the saved Git bundle into a
   fresh temporary directory without a dataset or DVC cache, executes `dvc pull`,
   and checks the restored bytes against the original SHA-256. The verification
   time is recorded only after the comparison succeeds.
5. Copy the pointer or download the Git snapshot bundle. Dataset metadata remains
   in PostgreSQL and the bundle plus real DVC objects remain in MinIO, so temporary
   workspaces can be removed without losing the snapshot.

The dashboard shows the latest uploaded version's DVC state. A new upload is not
automatically DVC-tracked; track it explicitly. Each uploaded version has its own
managed Git snapshot. These bundles do not push to your application's Git remote,
change its history or automatically link old training runs. To record training
lineage, log the dataset version ID, SHA-256, Git commit and DVC hash with the run.

## Installation and storage

The project dependencies include **DVC 3.67.1 with S3 support** and the API Dockerfile
includes Git. Rebuild an older API image after updating:

```bash
docker compose up -d --build mlite-api
```

The additive `dataset_dvc_snapshots` table is created by startup initialization or
Alembic migration `0003_dataset_dvc_snapshots`. Existing dataset versions are preserved.

DVC cache objects live under the owning dataset's storage prefix. S3 credentials
are passed to DVC via its subprocess environment and are never committed to Git or
returned in the panel. API routes check the owner of the dataset and exact version
before reading a snapshot, downloading a bundle or running commands. Clients
cannot supply arbitrary server filesystem paths or Git/DVC commands.

## Use a downloaded snapshot locally

Install the project requirements, activate your environment and configure your own
authorized S3 credentials. The bundle's MinIO endpoint may need a local override
when moving from Docker DNS names to a host or another network:

```bash
git clone dataset-v1.bundle dataset-snapshot
cd dataset-snapshot
dvc remote modify --local minio endpointurl http://YOUR_MINIO_HOST:9000
# Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY in your environment.
dvc pull
```

For your own existing Git project, the CLI wrapper remains available:

```bash
mlite data dvc-init
dvc add data/train.csv
git add data/train.csv.dvc data/.gitignore .dvc/config .dvc/.gitignore .dvcignore
git commit -m "Track training dataset"
mlite data push
# After checking out another Git version:
mlite data pull
mlite data checkout
```

`dvc init` and configuration failures stop the operation. Credentials belong in the
environment or `.dvc/config.local`, never in committed `.dvc/config`.
See the [official DVC S3/MinIO guide](https://doc.dvc.org/user-guide/data-management/remote-storage/amazon-s3).

## Reproducible integration test

Run against a real MinIO endpoint with matching operator credentials in the environment:

```bash
MINIO_ENDPOINT=http://localhost:9000 MLITE_RUN_DVC_INTEGRATION=1 \
  pytest tests/integration/test_dvc_roundtrip.py
```

The opt-in test uses real Git and DVC, pulls into an empty cache, verifies SHA-256,
and cleans only its own unpredictable temporary object prefix. Once opted in,
failed operations fail the test rather than being converted into skips.
