# MLOpsLite naming

The displayed product name is **MLOpsLite** in the dashboard, website, documentation,
notifications, reports, API title and CLI help. The command remains **`mlite`**.

Existing machine identifiers remain compatible: Docker service/image/volume names,
environment variables, HTTP headers, browser storage keys, package names and
MLflow metadata keys keep their existing `mlite`/`MLITE` identifiers. Custom user
workspace names are preserved; the former default workspace label is displayed
as **MLOpsLite Workspace**.

## Architecture image

Asset: `assets/architecture.png`.

Tool: built-in **imagegen** edit mode, using the existing diagram as the edit target.
The abstract logo files were preserved.

Exact edit prompt:

> Edit target: the existing architecture diagram in the provided local image. This is a strict text-only branding correction, NOT a redesign. Replace the product label 'MLite' beneath the logo in the upper-left with exactly 'MLOpsLite' (M L O p s L i t e), using the same black handwritten font and fitting beneath the same logo. In the Interfaces box, replace only 'MLite CLI' with lowercase 'mlite CLI', because the executable remains mlite; preserve '(Typer + Rich)'. Keep ALL other text, spelling, diagram boxes, arrows, node positions, colors, borders, hatch background, original logo, overall composition, aspect ratio, and white background unchanged. Do not add or remove any element. Preserve the original image dimensions if possible.
