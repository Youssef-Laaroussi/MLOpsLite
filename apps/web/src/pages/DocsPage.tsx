import { PublicSurface, PublicThemeToggle } from "../context/PublicTheme";
import React from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ArrowRight, BookOpen, Boxes, Check, CheckCircle2, Copy, Database, FileCode2, FlaskConical, Info, Layers, LayoutDashboard, Rocket, Search, Sparkles, Star, Terminal, X } from "lucide-react";

type GuideSection = {
  title: string;
  text: string;
  code?: string;
  concepts?: [string, string][];
  steps?: string[];
  expected?: string;
  note?: string;
};
const guides: Record<string, { title: string; intro: string; sections: GuideSection[] }> = {
  installation: { title: "Installation", intro: "Run MLOpsLite on your own machine with Docker Compose.", sections: [
    { title: "Prerequisites", text: "Install Docker Engine with Compose v2, Git and Python 3.12 or newer." },
    { title: "Start the platform", text: "Clone the repository, configure the installation and start the services.", code: "git clone https://github.com/Youssef-Laaroussi/MLOpsLite.git\ncd MLOpsLite\npython3 scripts/configure_local.py\ndocker compose build mlite-serving\ndocker compose up -d --build" },
    { title: "Open the dashboard", text: "Visit http://localhost:3000 and create an account. Check service status with the command below.", code: "docker compose ps" }
  ] },
  "quick-start": { title: "Quick Start", intro: "Explore your first ML workspace.", sections: [
    { title: "Start MLOpsLite", text: "Follow the installation guide and open the dashboard at http://localhost:3000." },
    { title: "Create a project", text: "Sign in, open Projects and create a project. Upload a dataset from Datasets and follow its versions." },
    { title: "Explore the lifecycle", text: "Track a training run with MLflow, register its model in Model Registry, then create a deployment and inspect monitoring." }
  ] },
  cli: { title: "CLI Reference", intro: "Use the mlite command line interface to work with your installation.", sections: [
    { title: "Install the CLI", text: "From the repository root, install the Python package in your virtual environment.", code: "python3 -m pip install -e ." },
    { title: "Explore available commands", text: "Display the CLI command groups and available options.", code: "mlite --help" },
    { title: "Sign in", text: "Connect to your running MLOpsLite installation using your account.", code: "mlite login" },
    { title: "Check platform status", text: "Inspect the status of the platform services before working with resources.", code: "mlite status" },
    { title: "List datasets", text: "Show the datasets registered in your workspace.", code: "mlite data list" },
    { title: "List experiments", text: "Browse the experiments tracked in your workspace.", code: "mlite experiment list" },
    { title: "List models", text: "Inspect registered models and their lifecycle stages.", code: "mlite model list" },
    { title: "List deployments", text: "View recorded model deployments and their status.", code: "mlite deployment list" },
    { title: "Command help", text: "Use --help to see the options supported by each command.", code: "mlite model --help" }
  ] },
  api: { title: "REST API", intro: "Integrate applications with the MLOpsLite API.", sections: [
    { title: "Explore the API", text: "In a local development installation, open http://localhost:8000/docs for the interactive API reference." },
    { title: "Health", text: "Check whether the API is responding.", code: "curl http://localhost:8000/health" },
    { title: "Resources", text: "The API provides routes for projects, datasets, experiments, models, deployments and monitoring. Workspace operations require an authenticated account." }
  ] },
  architecture: { title: "Architecture", intro: "Understand the components of MLOpsLite.", sections: [
    { title: "Web and API", text: "React provides the dashboard. FastAPI exposes the REST API and coordinates platform services." },
    { title: "Storage and tracking", text: "PostgreSQL stores metadata, MinIO stores artifacts and datasets, and MLflow tracks experiments." },
    { title: "Serving and monitoring", text: "Docker runs model inference containers. Evidently helps compare datasets and identify drift." }
  ] },
  tutorials: { title: "Tutorials", intro: "Follow a practical ML lifecycle example.", sections: [
    { title: "Iris classification", text: "The repository includes an Iris training example in examples/iris. Start the platform, follow the example README and explore its tracked run in the dashboard." },
    { title: "Other examples", text: "Examples for fraud detection and demand forecasting are available in examples/fraud-detection and examples/demand-forecasting." }
  ] },
  projects: { title: "Project Dashboard", intro: "Explore the portfolio and the resources connected to each ML project.", sections: [
    { title: "Browse the portfolio", text: "Open Projects to view the portfolio. Search by name or filter by workspace and status. Switch between grid and list views to change the layout." },
    { title: "Open a project", text: "Select Open Project on a project card. The detail view shows its description, status, repository and default branch when available." },
    { title: "Explore project resources", text: "Use the Datasets, Runs, Models and Deployments tabs to inspect resources associated with the project. Expand a run to see recorded metrics and parameters." },
    { title: "Inspect model lineage", text: "Select a model to view available training provenance, including the MLflow run, Git commit, dataset fingerprint and recorded metrics." },
    { title: "Manage projects", text: "Use New Project to create a workspace entry or Import Git Repo to associate a repository. The project view also provides edit and archive actions." }
  ] },
  datasets: { title: "Dataset Versioning", intro: "Upload, inspect and compare the data versions used in your ML projects.", sections: [
    { title: "Upload a dataset", text: "Open Datasets and choose Upload Dataset. Select a CSV, Parquet or JSON file, enter a dataset name and associate it with the relevant project." },
    { title: "Inspect the data", text: "Open a dataset to view Data preview and inspect its columns and rows. From the project dashboard, the Datasets tab shows linked datasets and their latest version." },
    { title: "Follow version lineage", text: "Use Version Lineage to inspect recorded versions. Keep the version used for training identifiable so you can compare it with later data." },
    { title: "Work with DVC snapshots", text: "The DVC Version Control tab provides access to snapshot operations. Use it when you need to preserve or restore a dataset version." }
  ] },
  experiments: { title: "Experiment Tracking", intro: "Inspect training runs, parameters, metrics and artifacts recorded with MLflow.", sections: [
    { title: "Browse experiments", text: "Open Experiments and select the experiment associated with your project. Its runs provide the recorded results of individual training attempts." },
    { title: "Inspect a run", text: "Select a run to examine its status, parameters, metrics and artifacts. Compare recorded values across runs when choosing a candidate model." },
    { title: "Review runs from a project", text: "Open a project and select Runs. Expand a run to see its identifier, metrics and parameters without leaving the project view." },
    { title: "Register a model", text: "For a finished run with a model artifact, use Register model from this run in the experiment view. Continue in Model Registry to inspect the registered version." }
  ] },
  models: { title: "Model Registry", intro: "Review model versions, lifecycle stages and training provenance.", sections: [
    { title: "Find a registered model", text: "Open Model Registry to browse registered models and their versions. Use the project context to identify models belonging to a particular workload." },
    { title: "Inspect a version", text: "Open the model details to review its stage, metrics and available metadata. Promotion checks evaluate whether a version is ready for Production." },
    { title: "Trace training provenance", text: "In the project dashboard, open Models and select a version. View lineage to inspect the recorded MLflow run, Git commit and matching dataset versions when available." },
    { title: "Continue to deployment", text: "Once the intended version is registered and ready, open Deployments to create a serving endpoint." }
  ] },
  deployments: { title: "Deployments", intro: "Launch and inspect serving endpoints for registered model versions.", sections: [
    { title: "Prepare a version", text: "Choose a registered model and version. The serving image must be available in Docker before launching a container." },
    { title: "Launch a container", text: "In Deployments, enter the model name and version. Optionally specify a host port, environment and description. Select Launch Container to start serving." },
    { title: "Inspect the endpoint", text: "Review the deployment status and endpoint in the dashboard. The project’s Deployments tab lists endpoints for its models. Use the deployment view to inspect logs and submit sample predictions." },
    { title: "Roll back a deployment", text: "Select an earlier registered version in the rollback dialog. Review the target checks before confirming the rollback." }
  ] },
  monitoring: { title: "Monitoring & Alerts", intro: "Review model traffic, drift reports, performance trends and alert incidents.", sections: [
    { title: "Observe service traffic", text: "Open Monitoring and inspect Traffic, Latency & Error Rate. Switch between request volume, p95 latency and error rate to explore recorded observations." },
    { title: "Review model performance", text: "Use Model Performance Trends to inspect available metrics. Predictive quality measurements depend on recorded ground truth labels." },
    { title: "Inspect drift reports", text: "Compare reference and current datasets or review configured monitoring windows. Open a Drift Report to examine feature decisions and available dataset context." },
    { title: "Follow alerts", text: "Open Alerts to review incidents and their status. Configure rules for the signals you want to follow and acknowledge or resolve incidents as appropriate." }
  ] },
  copilot: { title: "MLOps Copilot", intro: "Explore workspace evidence, draft configurations and prepare supported operations with the MLOps assistant.", sections: [
    { title: "Connect a model", text: "Open Settings and select MLOps Copilot to configure a supported provider. Return to Copilot after connecting a model." },
    { title: "Choose your context", text: "Select a project or All projects in the Context menu. Start a new chat to work with a different context. Conversations are saved in the current browser tab." },
    { title: "Ask about your workspace", text: "Ask Copilot to explain an alert, review drift or suggest next checks. Its answers can include findings and source references drawn from recorded workspace data." },
    { title: "Inspect the evidence", text: "Select a source reference to inspect the recorded facts used in an answer. Check the capture time and evidence limits before acting on a finding." },
    { title: "Review drafts", text: "Request a pipeline, Dockerfile or configuration draft. Copy or download the draft for review. Generated drafts are marked as untested." },
    { title: "Confirm supported operations", text: "Copilot can prepare an alert rule, deployment, stop or rollback operation. Review the proposed parameters before selecting Confirm execution. The result appears in the conversation." }
  ] },
  releases: { title: "Releases", intro: "Project release information.", sections: [{ title: "Community Preview", text: "MLOpsLite v0.1.0 is the Community Preview. See the changelog for changes recorded in your checkout." }] },
  changelog: { title: "Changelog", intro: "Changes in MLOpsLite.", sections: [{ title: "v0.1.0", text: "Initial community preview of the self-hosted MLOps platform, including tracking, model registry, deployments and monitoring." }] },
  contributing: { title: "Contributing", intro: "Help improve MLOpsLite.", sections: [{ title: "Contribute", text: "Fork the repository, create a branch, make your changes and open a pull request. The repository's CONTRIBUTING.md contains the full contribution guide." }] },
  faq: { title: "FAQ", intro: "Common questions about MLOpsLite.", sections: [{ title: "Is it self-hosted?", text: "Yes. The platform runs on your infrastructure using Docker Compose." }, { title: "Can I use a CLI?", text: "Yes. Install the mlite Python package and use its commands to interact with the platform." }] }
};

const platformContext: Record<string, { why: string; concepts: [string, string][] }> = {
  projects: {
    why: "A project brings related ML resources together. Use the portfolio to find a workload and its detail view to follow the data, runs, models and deployments associated with it.",
    concepts: [["Project portfolio", "The searchable collection of projects in your workspace."], ["Project resources", "Datasets, runs, models and deployments shown in the project detail view."], ["Lineage", "Recorded links between a model version and its training inputs."]]
  },
  datasets: {
    why: "Training data changes over time. Tracking versions lets you identify the data used for an experiment and compare it with later uploads.",
    concepts: [["Dataset", "A named collection of tabular data associated with a project."], ["Version lineage", "The recorded history of uploaded versions."], ["DVC snapshot", "A Git and DVC snapshot that can be pushed to storage and checked by restoring its data."]]
  },
  experiments: {
    why: "Training runs are easier to compare when parameters, metrics and artifacts are recorded together. The experiment view helps you identify a candidate for registration.",
    concepts: [["Experiment", "A group of related training runs."], ["Run", "One execution with its recorded parameters and metrics."], ["Artifact", "A file produced by a run, such as a model or report."]]
  },
  models: {
    why: "The registry organizes trained models into named versions. It helps you inspect a candidate, trace its origin and manage its stage before deployment.",
    concepts: [["Registered model", "A named entry that groups versions of a model."], ["Model version", "A specific registered artifact with its stage and metadata."], ["Lineage", "Available training provenance, including run ID, Git commit and dataset fingerprint."]]
  },
  deployments: {
    why: "A registered model becomes callable through a serving endpoint. Deployment views show which version is running and help you inspect its health and predictions.",
    concepts: [["Deployment", "A model version served in a Docker container."], ["Endpoint", "The address used to submit prediction requests."], ["Canary", "A configured traffic split between a stable deployment and a candidate version."]]
  },
  monitoring: {
    why: "Production observations help you spot changes in inputs, service behavior and predictive quality. Monitoring reports and alerts make those changes easier to investigate.",
    concepts: [["Drift", "A change in the distribution of observed data compared with a reference."], ["Performance", "Recorded prediction quality metrics when ground truth is available."], ["Alert", "An incident raised when a configured rule detects a condition."]]
  },
  copilot: {
    why: "Copilot helps you interpret recorded workspace information and prepare next steps. Review its cited evidence and proposed operations before acting.",
    concepts: [["Context", "The selected project or all projects used for a conversation."], ["Evidence", "Recorded facts and source references included with an answer."], ["Draft or action", "A proposed configuration or supported operation for review."]]
  }
};

for (const [key, context] of Object.entries(platformContext)) {
  guides[key].sections.unshift(
    { title: `Why ${guides[key].title}?`, text: context.why },
    { title: "Core concepts", text: "The following terms are used throughout this guide.", concepts: context.concepts }
  );
}

guides.models.intro = "Register, evaluate and manage model versions from a training run through deployment.";
guides.models.sections = [
  {
    title: "Why use Model Registry?",
    text: "A training run produces an artifact. The registry gives that artifact a stable model name and a version you can inspect later. When a new experiment produces a better candidate, you can compare it with the current version before deciding what to serve.",
    note: "Registering or promoting a version does not start an inference container. Create a deployment separately when you need an endpoint."
  },
  {
    title: "Core concepts",
    text: "Follow a model from its training run to a registered version. Each concept answers a different question when reviewing a candidate.",
    concepts: [
      ["Run · Where did it start?", "A training execution records parameters, metrics and a model artifact. An Iris run might contain a logistic regression model and its accuracy score."],
      ["Registered model · What is it called?", "A stable name groups related versions. The iris-classifier entry can hold models produced by several training runs."],
      ["Version · Which artifact?", "Each registration creates a numbered version under the model name. Use the version number to identify the exact artifact you reviewed."],
      ["Stage · Where is it in the lifecycle?", "Candidate, Staging, Production and Archived describe a version's current stage. Deployment is a separate step."],
      ["Signature · What does it accept?", "The signature describes expected inputs and outputs. For Iris, the input schema identifies the four flower measurements."],
      ["Lineage · Can you trace it?", "Lineage shows available links to the training run, dataset fingerprint and source commit. Use it to investigate how a version was produced."]
    ]
  },
  {
    title: "How registration works",
    text: "Train a model and log its artifact to a run. Register that run's model artifact under a name. The registry creates a version that you can inspect, validate and promote. Deploy the selected version when it is ready to serve.",
    concepts: [
      ["1 · Train", "Record the run and model artifact in MLflow."],
      ["2 · Register", "Create a version under a model name in MLOpsLite."],
      ["3 · Review", "Inspect metrics, signature, lineage and validation results."],
      ["4 · Deploy", "Choose a registered version in Deployments to start serving."]
    ]
  },
  {
    title: "Before you begin",
    text: "Start the MLOpsLite stack and sign in to your workspace. For the Iris walkthrough, install the example dependencies and run the training script following the example's setup instructions. Keep the run ID printed by training.",
    steps: ["Complete the Installation guide.", "Prepare the Iris example environment and MLflow connection.", "Run training and confirm that the run contains a model artifact."]
  },
  {
    title: "Tutorial · Register an Iris model",
    text: "In the dashboard, open the completed experiment run and use Register model from this run. Enter iris-classifier as the model name and select the relevant project if applicable. Alternatively, use the CLI with the actual run ID.",
    code: "mlite model register iris-classifier --run-id YOUR_RUN_ID",
    expected: "The command reports the registered model name and version. Open Models and locate iris-classifier to inspect the new entry."
  },
  {
    title: "Inspect the registered version",
    text: "Search for the model in Models. Use the project and stage filters to narrow the list. Open the version details and review its metrics, signature and available provenance.",
    steps: ["Confirm the model name and version.", "Review the validation result and any missing metadata.", "Compare metrics with the training run before choosing a stage."],
    expected: "The version appears in the registry with its recorded stage and available validation information."
  },
  {
    title: "Compare versions",
    text: "When a second version exists, compare the two runs using the same evaluation metric and dataset. A higher score is only meaningful when the evaluation conditions are comparable.",
    code: "mlite model compare iris-classifier --v1 1 --v2 2",
    note: "This example requires versions 1 and 2 to exist. Replace the numbers with versions from your registry."
  },
  {
    title: "Promote a candidate",
    text: "Select the version you reviewed in Models and open the promotion action. Choose the target stage and review the validation checks. For a CLI workflow, promote an existing version to Staging first.",
    code: "mlite model promote iris-classifier --version 1 --stage STAGING",
    expected: "The version's stage changes to Staging if the operation succeeds. Check the result in the registry before continuing."
  },
  {
    title: "Promote to Production",
    text: "After reviewing the candidate and its validation results, promote the intended version to Production. A model has one Production version at a time; the previous Production version is archived when a new one is promoted.",
    code: "mlite model promote iris-classifier --version 1 --stage PRODUCTION",
    note: "Use the version number shown in your registry. Promotion changes the registry stage; use the Deployments guide to start or change serving traffic."
  },
  {
    title: "Troubleshooting",
    text: "If a model is missing, check the selected project and stage filters. If registration fails, confirm the run ID and that the run contains the expected model artifact. If promotion is blocked, inspect the validation result for the version.",
    concepts: [
      ["No model artifact", "Open the training run and check its recorded artifacts. Log a model before registering it."],
      ["Signature unavailable", "Inspect the logged model signature. The Iris example logs a signature with the model."],
      ["Validation unavailable", "Retry the check in the model view. Review the displayed result before promoting."]
    ]
  },
  {
    title: "Next steps",
    text: "Open Deployments, select the registered model name and version, and launch a container. Once it is ready, use the prediction tester with an input that matches the model signature. Review recorded observations in Monitoring."
  }
];

guides.installation.intro = "Set up a local MLOpsLite installation with Docker Compose and verify the running services.";
guides.installation.sections = [
  {
    title: "Choose a local installation",
    text: "Docker Compose runs the dashboard and supporting services together. Use this setup to explore the platform on your own machine.",
    concepts: [
      ["Web dashboard", "The browser interface for projects, datasets and model operations."],
      ["API", "The service used by the dashboard and CLI to manage workspace resources."],
      ["MLflow", "The tracking service for training runs and artifacts."],
      ["PostgreSQL and MinIO", "Services for platform metadata and stored objects."]
    ]
  },
  {
    title: "Before you begin",
    text: "Install Docker with Compose v2, Git and Python 3.12 or newer. Make sure Docker is running and that the local ports used by the stack are available.",
    code: "docker compose version",
    expected: "Compose prints its version. If the command is unavailable, check your Docker installation."
  },
  {
    title: "Get the project",
    text: "Clone the repository and open its root directory. If you already have a checkout, continue from that directory.",
    code: "git clone https://github.com/Youssef-Laaroussi/MLOpsLite.git\ncd MLOpsLite"
  },
  {
    title: "Prepare the local environment",
    text: "Run the configuration script from the repository root. It creates the local environment file when one does not already exist.",
    code: "python3 scripts/configure_local.py",
    expected: "The script reports that it created the local configuration or preserved the existing file."
  },
  {
    title: "Build the serving image",
    text: "Build the image used to serve registered models. This prepares the runtime for later deployment steps.",
    code: "docker compose build mlite-serving"
  },
  {
    title: "Start the services",
    text: "Build and start the Compose stack in the background. The first build may take several minutes.",
    code: "docker compose up -d --build"
  },
  {
    title: "Verify the installation",
    text: "Inspect service status from the repository root. Once the services are ready, open http://localhost:3000 in your browser and follow the account setup shown in the dashboard.",
    code: "docker compose ps",
    expected: "The dashboard loads and the required services are running."
  },
  {
    title: "Troubleshooting",
    text: "If the dashboard is unavailable, inspect the service status and logs before restarting anything.",
    code: "docker compose logs --tail=100",
    concepts: [
      ["Port already in use", "Identify the service occupying the required port and review the Compose configuration."],
      ["Service still starting", "Wait for initialization and check its status again."],
      ["Build failed", "Review the build output for the first reported error and confirm Docker is running."]
    ]
  },
  { title: "Next steps", text: "Continue to Quick Start to create a project and follow your first dataset and model through the dashboard." }
];

guides["quick-start"].intro = "Create a project, inspect training data and follow a model through the MLOpsLite dashboard.";
guides["quick-start"].sections = [
  {
    title: "Your first workspace",
    text: "This walkthrough follows an Iris classification project from data to a served model. Use the dashboard to inspect each resource as you progress.",
    concepts: [
      ["Project", "The workspace entry that groups related resources."],
      ["Dataset", "A named collection of data versions used in training."],
      ["Run", "A training execution with recorded parameters, metrics and artifacts."],
      ["Deployment", "A serving instance for a registered model version."]
    ]
  },
  {
    title: "Before you begin",
    text: "Complete Installation and open http://localhost:3000. Sign in to your workspace. To follow the training step, prepare the Iris example environment described in Tutorials.",
    steps: ["Confirm the dashboard is available.", "Locate the Iris dataset and training example.", "Check that your account can access the workspace."]
  },
  {
    title: "Create a project",
    text: "Open Projects and select New Project. Name the project Iris Classification and add a short description of the task. Open the project from the portfolio.",
    expected: "The project appears in the portfolio with its resource tabs."
  },
  {
    title: "Add training data",
    text: "Open Datasets and upload the Iris CSV from examples/iris/data/iris.csv. Associate it with your project. Open the preview to inspect the feature columns and target labels.",
    expected: "The dataset appears in the workspace with a recorded version."
  },
  {
    title: "Train and inspect a model",
    text: "Follow the Iris tutorial to run training with MLflow. Open Experiments and select the completed run. Review its metrics, parameters and model artifact before registering it.",
    expected: "A completed run is visible in the experiment view when tracking is configured."
  },
  {
    title: "Register a version",
    text: "From the completed run, choose Register model from this run and name the model iris-classifier. Open Model Registry to inspect its version and available lineage.",
    expected: "The model appears under its registered name with a version number."
  },
  {
    title: "Launch and observe",
    text: "Open Deployments, select the registered model and version, then launch a container. Once ready, submit a sample matching the model signature. Review recorded traffic in Monitoring.",
    note: "A prediction request goes to a running deployment. Check its readiness and input schema first."
  },
  {
    title: "Troubleshooting",
    text: "If a resource is missing, check the selected workspace and project association. If training is absent, confirm that the script recorded its run to the intended MLflow service."
  },
  { title: "Next steps", text: "Explore Platform guides for detailed workflows on dataset versions, experiment comparison, model registration and monitoring." }
];

guides.tutorials.intro = "Learn through practical ML workflows using the examples included in the repository.";
guides.tutorials.sections = [
  {
    title: "Choose a tutorial",
    text: "The examples cover different modeling tasks. Start with Iris for a compact classification workflow, then explore the other examples when you need a different scenario.",
    concepts: [
      ["Iris classification", "Train a classifier on flower measurements and inspect its recorded metrics."],
      ["Fraud detection", "Compare baseline and candidate models using generated transaction data."],
      ["Demand forecasting", "Train a regression model on generated daily sales data and explore delayed feedback."]
    ]
  },
  {
    title: "Prepare the Iris example",
    text: "Start MLOpsLite first. From the repository root, create a Python environment for the example.",
    code: "python3.12 -m venv examples/iris/.venv\nsource examples/iris/.venv/bin/activate\npython -m pip install -r examples/iris/requirements.txt"
  },
  {
    title: "Open the example directory",
    text: "Run the following steps from the Iris example directory. Follow the example README for the local MLflow and object storage configuration.",
    code: "cd examples/iris"
  },
  {
    title: "Train the classifier",
    text: "Run the training script to fit the model and log its parameters, metrics and artifact. Keep the run ID printed when training completes.",
    code: "python src/train.py",
    expected: "The script prints the run ID and evaluation metrics. Locate the run in Experiments."
  },
  {
    title: "Register the trained model",
    text: "Replace YOUR_RUN_ID with the ID printed by the training script. Register the model and inspect its version in Model Registry.",
    code: "mlite model register iris-classifier --run-id YOUR_RUN_ID",
    note: "Install the mlite CLI and sign in before using the CLI commands. The Model Registry guide also covers dashboard registration."
  },
  {
    title: "Serve the registered version",
    text: "Use the version number shown in the registry. This command starts a serving container for version 1 when that version exists.",
    code: "mlite deploy iris-classifier --version 1",
    expected: "The CLI reports a deployment ID and status. Open the deployment in the dashboard to review it."
  },
  {
    title: "Inspect the deployment",
    text: "List deployments and locate the Iris version. Use the dashboard prediction tester to submit an input matching its signature.",
    code: "mlite deployment list"
  },
  {
    title: "Explore other examples",
    text: "For fraud detection, open examples/fraud-detection to follow its data generation and training walkthrough. For forecasting, open examples/demand-forecasting to generate sales data and train a regression model. Each directory includes its own setup instructions."
  },
  {
    title: "Troubleshooting",
    text: "If training completes without a visible run, check the tracking service configured for the example. If registration fails, confirm the run ID and that the run contains a model artifact."
  },
  { title: "Next steps", text: "Continue to Experiment Tracking to compare runs or Monitoring & Alerts to review observations from your served model." }
];

guides.cli.intro = "Explore the mlite command groups and use them to inspect and manage ML resources from your terminal.";
guides.cli.sections = [
  {
    title: "Command structure",
    text: "The CLI organizes related commands into groups. Use the built-in help to discover the options available in your installed version.",
    concepts: [
      ["Root command", "mlite is the entry point for platform operations."],
      ["Group", "A resource family such as data, experiment or model."],
      ["Command", "An operation within a group, such as list or info."],
      ["Options", "Named values such as --version that refine an operation."]
    ]
  },
  {
    title: "Install the CLI",
    text: "From the repository root, activate your Python virtual environment and install the package in editable mode.",
    code: "python3 -m pip install -e .",
    expected: "The mlite command is available in the active environment."
  },
  { title: "Explore command groups", text: "Display the available top-level commands and resource groups.", code: "mlite --help" },
  { title: "Inspect command options", text: "Open help for a resource group, then for a specific operation. The output lists required arguments and optional flags.", code: "mlite model --help" },
  { title: "Check platform status", text: "With the local stack running, inspect its reported status before working with workspace resources.", code: "mlite status" },
  { title: "Browse datasets", text: "List registered datasets and their latest versions. Use data info with a local file path to inspect its schema.", code: "mlite data list" },
  { title: "Review experiments", text: "List recent experiments. Add --project with a project slug to narrow the results.", code: "mlite experiment list" },
  { title: "Inspect model versions", text: "Review registered models and their stages before selecting a version for deployment.", code: "mlite model list" },
  { title: "Review deployments", text: "List recorded deployments and use deployment status with an ID to inspect a specific instance.", code: "mlite deployment list" },
  { title: "Troubleshooting", text: "If mlite is unavailable, check that the environment used for installation is active. If a request fails, verify the platform is running and review the reported error." },
  { title: "Next steps", text: "Open the corresponding Platform guide for the complete dashboard and CLI workflow for each resource." }
];

guides.api.intro = "Explore the REST resources used by MLOpsLite and inspect request and response schemas in the running API reference.";
guides.api.sections = [
  {
    title: "How the API is organized",
    text: "The dashboard and CLI communicate with the FastAPI service. Resource routes are grouped under /api/v1 in a local installation.",
    concepts: [
      ["Resource", "A project, dataset, experiment, model or deployment represented by an API route."],
      ["GET", "Read a resource or list of resources."],
      ["POST", "Create a resource or submit an operation supported by the route."],
      ["Schema", "The documented structure of a request or response."]
    ]
  },
  {
    title: "Before you begin",
    text: "Start the platform using the Installation guide. The local API normally listens at http://localhost:8000. Use the address configured for your installation if it differs.",
    steps: ["Confirm the Compose services are running.", "Open the interactive API reference.", "Select a resource group to inspect its routes."]
  },
  { title: "Check API availability", text: "Request the local health endpoint to check whether the API responds.", code: "curl http://localhost:8000/health", expected: "The endpoint returns a JSON health response." },
  { title: "Explore the interactive reference", text: "Open http://localhost:8000/docs in your browser. Expand a route to review its parameters, response schema and documented status codes." },
  { title: "Explore project resources", text: "The projects collection is available at GET /api/v1/projects/. The list accepts pagination parameters such as page and page_size. Workspace resource routes require an authenticated account.", note: "Use the interactive reference to confirm the exact parameters and response fields for your running version." },
  { title: "Explore dataset versions", text: "In the Datasets group, inspect GET /api/v1/datasets/{dataset_id}/versions. Replace dataset_id with an existing dataset ID when using the route. The response describes its recorded versions." },
  { title: "Explore experiment runs", text: "In Experiments, inspect GET /api/v1/experiments/{experiment_id}/runs. Use the experiment ID to locate its runs, then review the metric history and artifact routes for an individual run." },
  { title: "Read responses", text: "Review the HTTP status and response body together. A successful list may be empty when no resources match the request. The interactive reference shows the documented response structure." },
  { title: "Troubleshooting", text: "If the API does not respond, inspect the local service status. If a resource is missing, verify its identifier and workspace in the dashboard. Review the response details before retrying an operation." },
  { title: "Next steps", text: "Use the Platform guides to understand each resource's lifecycle. Consult the running API reference for the precise request format when building an integration." }
];

guides.architecture.intro = "Understand how the dashboard, API, tracking, storage and serving components work together.";
guides.architecture.sections = [
  {
    title: "Platform overview",
    text: "MLOpsLite brings the ML lifecycle into a self-hosted workspace. The web interface and CLI interact with the API, which coordinates platform resources and supporting services.",
    concepts: [
      ["Web dashboard", "The React interface for browsing projects, runs, models and deployments."],
      ["API", "The FastAPI application that exposes workspace operations."],
      ["Tracking", "MLflow records training runs, parameters, metrics and artifacts."],
      ["Storage", "PostgreSQL stores platform metadata and MinIO holds stored objects."],
      ["Serving", "Docker runs inference containers for deployed model versions."],
      ["Monitoring", "Recorded observations and dataset comparisons support operational review."]
    ]
  },
  {
    title: "Follow a training run",
    text: "Training code logs parameters, metrics and a model artifact to MLflow. The resulting run ID can be used to register a model version. Project and registry views expose the available links between these resources.",
    steps: ["Record a training run and its artifact.", "Register the artifact under a model name.", "Inspect the version and its available lineage in the dashboard."]
  },
  {
    title: "Follow dataset storage",
    text: "A dataset upload creates a workspace record and stores the file content. Version metadata identifies the recorded revision. DVC snapshot operations can preserve data and verify restoration from MinIO."
  },
  {
    title: "Follow a prediction",
    text: "A deployment starts a serving container for a registered version. Prediction requests reach the selected deployment, and recorded observations can be reviewed in Monitoring.",
    steps: ["Select a registered model version.", "Launch a deployment and confirm readiness.", "Submit a matching sample and inspect the response."]
  },
  {
    title: "Understand monitoring data",
    text: "Service observations describe traffic, latency and errors. Drift reports compare reference and current data. Predictive quality metrics require ground truth labels for the observations being evaluated."
  },
  {
    title: "Inspect the local stack",
    text: "From the repository root, list the Compose services to see which components are running.",
    code: "docker compose ps",
    expected: "Compose lists the services and their current status."
  },
  {
    title: "Map components to the repository",
    text: "Use the source directories to find the implementation of each component.",
    concepts: [
      ["apps/web", "React dashboard and public documentation pages."],
      ["apps/api", "FastAPI application and resource routes."],
      ["apps/cli", "The mlite command line application."],
      ["packages", "Shared services for tracking, registry, data, deployment and monitoring."],
      ["docker-compose.yml", "Local service definitions and their connections."]
    ]
  },
  { title: "Troubleshooting", text: "When a resource is unavailable, identify the component responsible for it. Check the dashboard and API status for workspace operations, MLflow for run records, and deployment status for serving issues." },
  { title: "Next steps", text: "Use Quick Start for an end-to-end walkthrough, then open the relevant Platform guide to inspect each resource in detail." }
];

guides.releases.intro = "Understand the current MLOpsLite release and the project’s plans for a stable version.";
guides.releases.sections = [
  {
    title: "Current release",
    text: "MLOpsLite v0.1.0 is the Community Preview. It introduces the self-hosted ML workspace and its core lifecycle tools. Review the release notes for the scope of this version.",
    concepts: [
      ["Version", "The project declares version 0.1.0 in pyproject.toml."],
      ["Community Preview", "An early release for exploring and evaluating the platform."],
      ["Stable release", "A future general availability release has not been announced."]
    ]
  },
  {
    title: "What the preview includes",
    text: "The preview covers dataset versioning, experiment tracking, the model registry, containerized serving and monitoring. The dashboard, CLI and API provide access to these workflows."
  },
  {
    title: "Identify your checkout",
    text: "From the repository root, inspect the version declared by the local Python package. Compare it with the release notes in docs/releases.",
    code: "python3 -c \"import tomllib; print(tomllib.load(open('pyproject.toml', 'rb'))['project']['version'])\"",
    expected: "The command prints the package version declared in the checkout."
  },
  {
    title: "Review a release before upgrading",
    text: "Read the release notes and changelog for changes relevant to your installation. Review the installation instructions for the target version and plan how to preserve your existing data.",
    steps: ["Identify the current and target versions.", "Review changes to services and data formats.", "Verify your data recovery plan before upgrading."]
  },
  {
    title: "Future stable release",
    text: "The plan in docs/releases/v1.0.0.md describes goals for a future stable release. Compatibility and operational readiness remain goals until a stable release is announced.",
    note: "A planning document does not indicate that the corresponding version has been published."
  },
  { title: "Next steps", text: "Open Changelog for the history of changes or Installation to prepare a local Community Preview environment." }
];

guides.changelog.intro = "Read the history of MLOpsLite changes and distinguish released features from work in progress.";
guides.changelog.sections = [
  {
    title: "Read the changelog",
    text: "The repository maintains a CHANGELOG.md organized by version. Start with the version you use, then review Unreleased for changes recorded after that release.",
    concepts: [
      ["Unreleased", "Changes recorded for future delivery."],
      ["Added", "New capabilities, examples or documentation."],
      ["Changed", "Updates to existing behavior or implementation."],
      ["Version heading", "The version and release date associated with a published entry."]
    ]
  },
  {
    title: "Community Preview · v0.1.0",
    text: "The initial preview introduced dataset registration, MLflow tracking, model version management, serving and monitoring. The release entry groups these capabilities by area.",
    concepts: [
      ["Data", "Dataset registration and content fingerprints."],
      ["Experiments", "Run parameters, metrics and artifacts."],
      ["Models", "Version records and lifecycle stages."],
      ["Serving", "Container-based model endpoints."],
      ["Monitoring", "Data quality, drift and observed model performance."]
    ]
  },
  {
    title: "Unreleased work",
    text: "The Unreleased entry records work on examples, documentation, release checks and API behavior. These entries describe the checkout's change history and may differ from a published release."
  },
  {
    title: "Read changes locally",
    text: "Open the changelog from the repository root to see the full entries and their context.",
    code: "cat CHANGELOG.md"
  },
  {
    title: "Use the history when updating",
    text: "Compare the entries between your current version and the intended target. Review changes to the resources and workflows your team uses, then consult the release notes.",
    steps: ["Find your installed version.", "Read the entries through the target version.", "Record changes that affect your setup."]
  },
  { title: "Next steps", text: "Open Releases for the current release scope and future plans. Contributors can use the Contributing guide to prepare a change." }
];

guides.contributing.intro = "Prepare a focused contribution to MLOpsLite, from choosing an issue to submitting a pull request.";
guides.contributing.sections = [
  {
    title: "Ways to contribute",
    text: "Contributions can improve documentation, examples, tests and platform features. Start with an issue that explains the problem or propose a clearly scoped improvement.",
    concepts: [
      ["Good first issue", "A starting point for contributors learning the repository."],
      ["Bug report", "A description of observed and expected behavior with reproducible steps."],
      ["Feature request", "A use case and proposed improvement for discussion."],
      ["Pull request", "A focused set of changes submitted for review."]
    ]
  },
  {
    title: "Prepare your environment",
    text: "Install Python 3.12 or newer, Git and Docker Compose v2. For web changes, use Node.js 20 or newer. Fork the repository and open your local checkout.",
    steps: ["Choose or discuss an issue.", "Clone your fork.", "Create a branch for the change."]
  },
  {
    title: "Create a topic branch",
    text: "Use a descriptive branch name with the prefix that matches your change, such as docs, fix, feat or test.",
    code: "git checkout -b docs/quickstart-guide"
  },
  {
    title: "Install development dependencies",
    text: "From the repository root, create a Python environment and install the development dependencies.",
    code: "python3 -m venv .venv\nsource .venv/bin/activate\npython -m pip install -e \".[dev]\""
  },
  {
    title: "Review your changes",
    text: "Run the checks relevant to your change. The contribution guide lists Ruff, MyPy and Pytest for Python development. For web changes, follow the scripts in apps/web/package.json.",
    code: "pytest tests/unit",
    expected: "The unit test runner reports the results for the local test suite."
  },
  {
    title: "Write a clear commit",
    text: "Follow Conventional Commits. Use a short summary that describes the change, with a prefix such as docs, fix or feat.",
    code: "git commit -m \"docs: clarify quick start steps\""
  },
  {
    title: "Submit a pull request",
    text: "Push your branch to your fork and open a pull request targeting the dev branch of MLOpsLite. Reference the related issue and complete the pull request template with verification details.",
    note: "The contribution guide also points to the project's Code of Conduct."
  },
  { title: "Next steps", text: "Review feedback and keep the pull request focused on the agreed change. See CONTRIBUTING.md for the full contribution workflow." }
];

guides.faq.intro = "Find concise answers about installing, using and contributing to MLOpsLite.";
guides.faq.sections = [
  { title: "What is MLOpsLite?", text: "MLOpsLite is a self-hosted platform for organizing datasets, tracking experiments, registering models, serving versions and reviewing monitoring observations." },
  { title: "How do I get started?", text: "Follow Installation to start the Docker Compose stack. Open the dashboard at http://localhost:3000, then follow Quick Start to create your first project." },
  { title: "Do I need a GPU?", text: "The Iris starter example runs on CPU. Other workloads depend on the model and libraries you choose." },
  { title: "Can I use the CLI?", text: "Yes. Install the Python package in your environment and explore the available command groups with the built-in help.", code: "mlite --help" },
  { title: "Where are my datasets and models?", text: "Open a project to inspect linked resources. Datasets and Model Registry also provide dedicated views for reviewing versions and their available metadata." },
  { title: "Why is my training run missing?", text: "Check that the training script recorded the run to the MLflow service used by your installation. Review the selected experiment and project association." },
  { title: "Does registering a model start serving it?", text: "Registration creates a model version. To start serving, select the version in Deployments and launch a container. Check readiness before submitting a prediction." },
  { title: "Why is a monitoring chart empty?", text: "The selected period may have no recorded observations. Check the deployment and time window. Predictive quality metrics also require ground truth labels." },
  { title: "Is MLOpsLite open source?", text: "The repository is distributed under the Apache License 2.0. See the LICENSE file for the terms." },
  { title: "How can I contribute?", text: "Read Contributing for the development workflow. Start with an existing issue or describe your proposal before preparing a pull request." }
];

const platformWalkthroughs: Record<string, GuideSection[]> = {
  projects: [
    {
      title: "How the project workspace works",
      text: "Start in Projects to find a workload, then open its detail view. The resource tabs bring together the data, training runs, registered models and deployments associated with that project.",
      concepts: [
        ["Portfolio", "Search and filter projects by workspace or status. Switch between grid and list views for a compact overview."],
        ["Project details", "Review the description, status and repository information when available."],
        ["Resource tabs", "Follow linked datasets, runs, models and deployments from the same project."]
      ]
    },
    {
      title: "Before you begin",
      text: "Start the platform and sign in to your workspace. Choose an existing project or prepare a name and description for a new one.",
      steps: ["Open Projects from the dashboard.", "Check the workspace and status filters.", "Prepare the repository details if you plan to use Import Git Repo."]
    },
    {
      title: "Tutorial · Create an Iris project",
      text: "Select New Project and create a project for the Iris classification example. Give it a recognizable name and description so teammates can identify its purpose. Use Import Git Repo when you want to associate a repository.",
      expected: "The project appears in the portfolio. Select Open Project to inspect its details."
    },
    {
      title: "Inspect linked resources",
      text: "Open Datasets to review the project's data and latest versions. Select Runs and expand a run to inspect its identifier, parameters and metrics. Models and Deployments show the corresponding registered and served resources.",
      steps: ["Open the resource tab you need.", "Select a resource to review its available details.", "Return to the project to compare related resources."],
      expected: "Only resources associated with the project appear in its resource views."
    },
    {
      title: "Trace a model to training data",
      text: "In Models, select a version and open its lineage. Review the recorded run ID, source commit, dataset fingerprint and metrics when available. Follow the run details to understand how the model was produced.",
      note: "Missing lineage fields mean the source information was not recorded or could not be matched."
    },
    {
      title: "Troubleshooting",
      text: "If a project or resource is missing, check the selected workspace and filters before reviewing its association.",
      concepts: [
        ["Project not visible", "Clear the search and status filters and verify the workspace."],
        ["Empty resource tab", "Confirm that the dataset, run or deployment was associated with this project."],
        ["Incomplete lineage", "Check the metadata recorded with the training run and model version."]
      ]
    },
    {
      title: "Next steps",
      text: "Open Dataset Versioning to add training data, then use Experiment Tracking to review runs. Once a candidate is registered, return to the project to follow its deployment."
    }
  ],
  datasets: [
    {
      title: "How dataset versioning works",
      text: "Upload a dataset to a project, inspect its contents and follow its version history. DVC snapshot operations provide a separate way to preserve a version and verify that its data can be restored.",
      concepts: [
        ["Dataset", "A named collection of tabular data associated with a project."],
        ["Version", "A recorded revision of the dataset. Use its identifier when documenting training inputs."],
        ["Fingerprint", "A digest used to identify file contents and check restored data."],
        ["DVC snapshot", "A Git and DVC record of a data state that can be pushed to storage and restored for verification."]
      ]
    },
    {
      title: "Before you begin",
      text: "Sign in and select the project that owns the data. Prepare a CSV, Parquet or JSON file with consistent column names. For snapshot operations, make sure the local DVC and storage services are available.",
      steps: ["Choose a dataset and review its columns.", "Identify the destination project.", "Check that the platform is running."]
    },
    {
      title: "Tutorial · Upload an Iris dataset",
      text: "Open Datasets and select Upload Dataset. Choose the Iris data file, enter a recognizable dataset name and associate it with the project. Open the dataset after the upload completes.",
      expected: "The dataset appears in the list and its preview shows the recorded columns and rows."
    },
    {
      title: "Inspect a version",
      text: "Use Data preview to check values and column names. Open Version Lineage to review recorded revisions. Keep the version identifier or fingerprint with your training records so you can identify the exact input later.",
      steps: ["Check the preview for the expected columns.", "Review the version history.", "Compare the recorded version with the one used in training."]
    },
    {
      title: "Preserve and verify a snapshot",
      text: "Open DVC Version Control and select the uploaded version. Use Track & push with DVC to record and push the snapshot. Then select Verify restore from MinIO to check that the stored data can be recovered.",
      expected: "The snapshot shows its recorded commit information and the restore verification reports whether the restored data matches the expected fingerprint.",
      note: "An uploaded version and a verified DVC snapshot are separate records. Check the snapshot result before relying on a restore."
    },
    {
      title: "Troubleshooting",
      text: "Review the upload or snapshot result when an operation fails. Keep the version identifier handy while investigating.",
      concepts: [
        ["Preview is unexpected", "Check the file format and column names in the source file."],
        ["Snapshot unavailable", "Confirm the selected version and that the DVC and storage services are running."],
        ["Restore mismatch", "Review the verification result and confirm the snapshot corresponds to the intended version."]
      ]
    },
    {
      title: "Next steps",
      text: "Use the selected dataset version in your training workflow. Record its fingerprint with the run where supported, then review the run in Experiment Tracking."
    }
  ],
  experiments: [
    {
      title: "How experiment tracking works",
      text: "An experiment groups related runs. Each training execution can record parameters, metrics and artifacts in MLflow. Compare runs under similar evaluation conditions before choosing a model to register.",
      concepts: [
        ["Experiment", "A named group of related training executions."],
        ["Run", "One execution with its own identifier, status and recorded results."],
        ["Parameters", "Values used during training, such as a learning rate or a random seed."],
        ["Metrics", "Measurements such as accuracy or F1, recorded for a run."],
        ["Artifact", "A file produced by the run, such as a trained model or evaluation report."]
      ]
    },
    {
      title: "Before you begin",
      text: "Start MLOpsLite and sign in. Prepare a training environment connected to the MLflow tracking service. The Iris example in examples/iris includes a training workflow and setup instructions.",
      steps: ["Follow the Iris example's setup instructions.", "Run training with the tracking service available.", "Keep the run ID printed by the training script."]
    },
    {
      title: "Tutorial · Inspect an Iris run",
      text: "Open Experiments and select the experiment used by the Iris example. Select the completed run and review its status, parameters and metrics. Inspect the artifacts to confirm that the trained model was logged.",
      expected: "The run detail shows the recorded training results and available artifacts."
    },
    {
      title: "Compare training attempts",
      text: "Select another run from the same experiment. Compare the parameters that changed and the metrics recorded on the same evaluation data. For example, compare accuracy and F1 before choosing a candidate.",
      steps: ["Confirm both runs completed.", "Check that evaluation datasets and metrics are comparable.", "Review the model artifact for the preferred run."]
    },
    {
      title: "Review runs in a project",
      text: "Open the associated project and select Runs. Expand a run to inspect its ID, parameters and metrics alongside the other project resources.",
      note: "A run can exist in MLflow before it is linked to a MLOpsLite project. Check the experiment view if it is absent from the project."
    },
    {
      title: "Register a candidate",
      text: "In the experiment view, select a finished run containing a model artifact. Choose Register model from this run and enter the intended model name. Open Model Registry to inspect the resulting version.",
      expected: "A registered version is available under the model name when registration succeeds."
    },
    {
      title: "Troubleshooting",
      text: "Check the tracking connection and the run's recorded fields when results are missing.",
      concepts: [
        ["Run not found", "Confirm the selected experiment and tracking service used during training."],
        ["Missing metrics", "Check whether the training script logged the evaluation metrics."],
        ["Registration unavailable", "Verify that the run finished and contains a model artifact."]
      ]
    },
    {
      title: "Next steps",
      text: "Continue to Model Registry to inspect the registered version, its signature and available lineage. Choose a deployment only after reviewing the candidate."
    }
  ],
  deployments: [
    {
      title: "How serving works",
      text: "A deployment runs a registered model version in a serving container. The dashboard exposes its status and endpoint so you can submit predictions, inspect logs and review observations in Monitoring.",
      concepts: [
        ["Deployment", "A running serving instance tied to a model name and version."],
        ["Endpoint", "The address that accepts prediction requests for a deployment."],
        ["Readiness", "The observed availability of the serving instance."],
        ["Canary", "A configured traffic split between a stable deployment and a candidate."],
        ["Rollback", "A move back to an earlier registered version when the target checks pass."]
      ]
    },
    {
      title: "Before you begin",
      text: "Choose a registered model version and make sure the serving image is available in Docker. Review the model signature so you can prepare a valid prediction input.",
      steps: ["Start the platform and sign in.", "Confirm the model name and version in Model Registry.", "Check the serving image and prepare a sample input."]
    },
    {
      title: "Tutorial · Launch a model",
      text: "Open Deployments and enter the registered model name and version. Set the environment, description and host port if needed. Select Launch Container and wait for the deployment status to update.",
      expected: "The deployment appears with its status and endpoint. Confirm it is ready before sending a prediction."
    },
    {
      title: "Submit a sample prediction",
      text: "Open the deployment and use the prediction tester. Enter values matching the model signature in the available form or JSON view. Review the response and inspect logs if the request fails.",
      note: "The tester sends a real request to the selected deployment. These requests may appear in monitoring observations."
    },
    {
      title: "Review a canary rollout",
      text: "For a stable deployment and a compatible candidate, review the configured traffic split and rollout guardrails. Compare readiness, errors and latency over the observed windows before deciding whether to continue.",
      expected: "The rollout view shows the configured split and available guardrail results. Insufficient observations can leave the result inconclusive.",
      note: "Use the deployment controls to make rollout decisions. A canary does not automatically promote itself."
    },
    {
      title: "Roll back a version",
      text: "Select the deployment's rollback action and choose the earlier registered version. Review the target checks and confirm only when the intended version is ready. Inspect the resulting deployment status.",
      expected: "The dashboard reports the rollback result and the selected version can be inspected."
    },
    {
      title: "Troubleshooting",
      text: "Use deployment status and logs to narrow down serving issues.",
      concepts: [
        ["Container does not start", "Check that the serving image exists and review the container logs."],
        ["Prediction fails", "Compare the request fields and types with the model signature."],
        ["Canary is inconclusive", "Review the observation window and request count before interpreting guardrails."]
      ]
    },
    {
      title: "Next steps",
      text: "Open Monitoring to review request volume, latency and error rate for the served model. Configure relevant alerts and inspect drift when reference data is available."
    }
  ],
  monitoring: [
    {
      title: "How monitoring works",
      text: "Monitoring brings together service observations, model quality metrics, drift reports and alert incidents. Start with the signal that changed, then inspect its time window and the associated model or deployment.",
      concepts: [
        ["Traffic", "The volume of recorded prediction requests over time."],
        ["Latency and errors", "Service response time and failed requests. The p95 latency describes the value below which most observed requests fall."],
        ["Drift", "A change in a data distribution compared with a reference dataset or window."],
        ["Model performance", "Prediction quality measured against available ground truth labels."],
        ["Alert incident", "An event raised when a configured rule detects a condition."]
      ]
    },
    {
      title: "Before you begin",
      text: "Have a running deployment with recorded prediction requests. For drift analysis, prepare reference and current data or configure monitoring windows. Quality metrics require labels for the predictions being evaluated.",
      steps: ["Confirm the deployment is serving requests.", "Identify the model and time period to inspect.", "Check whether reference data and labels are available."]
    },
    {
      title: "Tutorial · Inspect service traffic",
      text: "Open Monitoring and locate Traffic, Latency & Error Rate. Switch between request volume, p95 latency and error rate. Review the same time period across signals to understand when a change began.",
      expected: "The charts show available observations for the selected view. An empty chart can indicate that no matching observations were recorded."
    },
    {
      title: "Investigate a drift report",
      text: "Compare reference and current datasets or open a report from a configured monitoring window. Review the overall result and the feature-level decisions. Check which data and period were used before drawing conclusions.",
      note: "Drift indicates a distribution change. Assess its impact using model quality metrics when labels are available."
    },
    {
      title: "Review model quality",
      text: "Open Model Performance Trends and inspect the available metrics. Compare like-for-like evaluation periods and check label coverage. If ground truth has not arrived, predictive quality may be unavailable."
    },
    {
      title: "Follow an alert",
      text: "Open Alerts and review the configured rules and incidents. Select a rule to inspect its condition. For an incident, review the affected signal and acknowledge or resolve it according to your team's workflow.",
      expected: "The incident status reflects the action taken. Continue reviewing the underlying signal to confirm recovery."
    },
    {
      title: "Troubleshooting",
      text: "Check the selected model, time window and available observations before interpreting missing or unexpected results.",
      concepts: [
        ["No traffic data", "Confirm that the deployment received requests during the period."],
        ["No quality metric", "Check whether ground truth labels have been recorded."],
        ["Drift report unavailable", "Confirm the reference and current data are available for comparison."]
      ]
    },
    {
      title: "Next steps",
      text: "Use Deployments to inspect the affected version and its logs. Review alert rules for the signals your team needs to follow, and use the project dashboard to trace the model's origin."
    }
  ],
  copilot: [
    {
      title: "How Copilot works",
      text: "MLOps Copilot helps you explore recorded workspace information, prepare configurations and review supported operations. Select a context, ask a focused question and inspect the evidence behind the response.",
      concepts: [
        ["Context", "The selected project or all projects used for a conversation."],
        ["Evidence", "Recorded facts and source references supporting a finding."],
        ["Draft", "A proposed pipeline or configuration that you can copy or download for review."],
        ["Proposed operation", "A supported action with parameters that requires your confirmation before execution."]
      ]
    },
    {
      title: "Before you begin",
      text: "Open Settings and select MLOps Copilot to configure a supported model provider. Return to Copilot and select the workspace context you want to explore.",
      steps: ["Start the platform and sign in.", "Configure a supported provider in Settings.", "Choose a project or All projects in the Context menu."]
    },
    {
      title: "Tutorial · Investigate a project",
      text: "Start a conversation in the Iris project context. Ask Copilot to summarize recent runs and identify the recorded metrics for a candidate model. Open the source references attached to its answer.",
      expected: "The response can include findings and references to available workspace records. Check the capture time and any evidence limits."
    },
    {
      title: "Review an alert or drift finding",
      text: "Ask Copilot to explain a specific alert or summarize a drift report. Include the model or project name and relevant time period. Follow the cited sources to verify the observations in Monitoring."
    },
    {
      title: "Prepare a configuration draft",
      text: "Request a pipeline, Dockerfile or configuration draft with the details of your workload. Review the generated content, then copy or download it for use in your own workflow.",
      note: "Generated drafts are marked as untested. Review and validate them in the intended environment before use."
    },
    {
      title: "Review a proposed operation",
      text: "Copilot can prepare supported alert rule, deployment, stop and rollback operations. Inspect the proposed target and parameters. Select Confirm execution only when they match your intent, then review the result in the conversation.",
      expected: "The conversation displays the operation result. If the outcome is unclear, check the relevant dashboard view before retrying."
    },
    {
      title: "Manage conversation context",
      text: "Start a new chat to work with a different project context. Conversations are saved in the current browser tab. Include identifiers in your questions when several models or runs have similar names."
    },
    {
      title: "Troubleshooting",
      text: "Review provider configuration and context when an answer is unavailable or lacks evidence.",
      concepts: [
        ["Provider unavailable", "Check the provider settings and its availability."],
        ["Missing evidence", "Confirm the selected project contains the relevant recorded resources."],
        ["Unclear operation result", "Inspect the resource in its dashboard view before attempting the operation again."]
      ]
    },
    {
      title: "Next steps",
      text: "Use Project Dashboard to inspect linked resources, Model Registry to review versions and Monitoring to verify operational findings."
    }
  ]
};

for (const [key, sections] of Object.entries(platformWalkthroughs)) {
  guides[key].sections = [...guides[key].sections.slice(0, 2), ...sections];
}

const platformCliExamples: Record<string, GuideSection[]> = {
  projects: [
    { title: "CLI · Check platform status", text: "Check the local platform before opening the project portfolio. Project browsing and resource tabs are available in the dashboard.", code: "mlite status" },
    { title: "CLI · Review project experiments", text: "Filter the experiment list by project slug. Replace iris-project with your project's slug.", code: "mlite experiment list --project iris-project" }
  ],
  datasets: [
    { title: "CLI · Inspect a local dataset", text: "Review the schema and columns of a local file before uploading. Replace data/iris.csv with your file path.", code: "mlite data info data/iris.csv" },
    { title: "CLI · Upload a dataset", text: "Register a dataset or upload a new version under the same name. Replace YOUR_PROJECT_ID with the project ID.", code: "mlite data add data/iris.csv --name iris --project YOUR_PROJECT_ID" },
    { title: "CLI · List datasets", text: "View registered datasets and their latest versions.", code: "mlite data list" }
  ],
  experiments: [
    { title: "CLI · Run a training script", text: "Run your training script with the tracking environment configured by MLOpsLite. Replace the script path and project slug with your own.", code: "mlite experiment run src/train.py --project iris-project --name iris-training" },
    { title: "CLI · List experiments", text: "Review recent experiments for a project. Use the project slug shown in the dashboard.", code: "mlite experiment list --project iris-project --limit 20" }
  ],
  deployments: [
    { title: "CLI · Launch a registered version", text: "Start serving an existing model version. Replace the model name and version with values from Model Registry. This creates a running container.", code: "mlite deploy iris-classifier --version 1" },
    { title: "CLI · List deployments", text: "Find the deployment ID and status in the deployment list.", code: "mlite deployment list" },
    { title: "CLI · Inspect deployment status", text: "Replace YOUR_DEPLOYMENT_ID with an ID from the list to review the container's health and resource metrics.", code: "mlite deployment status YOUR_DEPLOYMENT_ID" }
  ],
  monitoring: [
    { title: "CLI · Compare datasets for drift", text: "Use the registered model name and two dataset IDs to compare reference and current data. Replace the placeholders with IDs from your workspace.", code: "mlite monitor drift iris-classifier --reference YOUR_REFERENCE_ID --current YOUR_CURRENT_ID" },
    { title: "CLI · Inspect model performance", text: "Review available production performance metrics for a registered model.", code: "mlite monitor performance iris-classifier" },
    { title: "CLI · List open alerts", text: "Filter recent incidents to those that are still open.", code: "mlite alert list --status OPEN" }
  ],
  copilot: [
    { title: "CLI · Review workspace evidence", text: "Copilot conversations are available in the dashboard. You can use the CLI to inspect related records before asking Copilot to interpret them.", code: "mlite experiment list" },
    { title: "CLI · Review model alerts", text: "List open alerts to identify an incident to discuss with Copilot. Include its model and time window in your question.", code: "mlite alert list --status OPEN" }
  ]
};

for (const [key, examples] of Object.entries(platformCliExamples)) {
  const sections = guides[key].sections;
  const troubleshootingIndex = sections.findIndex(section => section.title === "Troubleshooting");
  sections.splice(troubleshootingIndex, 0, ...examples);
}

const platformGuideDetails: Record<string, { icon: typeof BookOpen; description: string }> = {
  projects: { icon: LayoutDashboard, description: "Explore projects and linked resources." },
  datasets: { icon: Database, description: "Track data versions and snapshots." },
  experiments: { icon: FlaskConical, description: "Compare training runs and metrics." },
  models: { icon: Boxes, description: "Review model versions and stages." },
  deployments: { icon: Rocket, description: "Launch and inspect serving endpoints." },
  monitoring: { icon: Activity, description: "Investigate traffic, drift and alerts." },
  copilot: { icon: Sparkles, description: "Explore evidence and prepare actions." }
};

const categories = [
  { title: "Getting started", icon: BookOpen, keys: ["quick-start", "installation", "tutorials"] },
  { title: "Platform guides", icon: Layers, keys: ["projects", "datasets", "experiments", "models", "deployments", "monitoring", "copilot"] },
  { title: "Reference", icon: FileCode2, keys: ["cli", "api", "architecture"] },
  { title: "Project", icon: Terminal, keys: ["releases", "changelog", "contributing", "faq"] },
];

const details: Record<string, string[]> = {
  cli: [
    "Use a virtual environment. Editable installation makes mlite available from your local source.",
    "View command groups and available options.",
    "Create your account in the dashboard first, then sign in to access workspace resources.",
    "Check service availability when connecting or troubleshooting a failed request.",
    "Find registered datasets before starting a new training workflow.",
    "Locate tracked experiments and compare runs in the dashboard.",
    "Find registered models and review their lifecycle stages.",
    "Review deployment status and locate existing endpoints.",
    "Display model commands and their supported options."
  ],
  tutorials: ["The Iris example covers a small classification workflow. Use its training script to record a run, then inspect the model in the dashboard.", "Choose the example closest to your task. The forecasting example uses regression metrics, while the fraud example illustrates classification."],
  releases: ["Check the release notes for the version you plan to install. Keep a backup of persistent data before upgrading."],
  changelog: ["Review the repository changelog for the complete history of additions and fixes."],
  contributing: ["Describe the problem and the intended change in your pull request. Follow the repository's contribution guide for development conventions."],
  faq: ["Docker Compose starts the services on your own infrastructure.", "Run mlite --help to discover command groups and their options."],
  installation: [
    "Use a machine with enough memory to run PostgreSQL, MinIO, MLflow, the API and the web interface. Docker Compose starts the services together.",
    "The configuration script creates the local environment file. The serving image is built separately so it is available when you deploy a model.",
    "If a service is still starting, inspect its status and wait for the health checks to complete."
  ],
  "quick-start": [
    "Begin with the installation guide. The dashboard brings together projects, datasets, experiments and deployed models.",
    "A project groups related resources. Give it a recognizable name, then add a dataset and inspect its columns before training.",
    "Log parameters and metrics from your training code. After registering a model version, use Deployments to start serving and Monitoring to review observations."
  ],
  architecture: [
    "The browser communicates with FastAPI. The API coordinates project resources and returns data to the dashboard.",
    "Metadata and large artifacts have separate storage roles. MLflow records training runs and their associated artifacts.",
    "A deployed model runs in a Docker container. Monitoring compares observed data with a reference dataset and can evaluate quality when labels are available."
  ],
  api: [
    "The interactive reference lists request parameters and response schemas for the running API.",
    "A successful health response confirms that the endpoint is responding. Use the dashboard to inspect individual platform services.",
    "For an integration, start with the project and dataset resources. Consult the running API reference for the exact request format."
  ],
};

const guideOrder = ["installation", "quick-start", "tutorials", "projects", "datasets", "experiments", "models", "deployments", "monitoring", "copilot", "cli", "api", "architecture", "releases", "changelog", "contributing", "faq"];
const platformGuides = ["projects", "datasets", "experiments", "models", "deployments", "monitoring", "copilot"];

function GuideFeedback({ slug }: { slug: string }) {
  const [rating, setRating] = React.useState(0);
  const [hover, setHover] = React.useState(0);
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => {
    try { setRating(Number(localStorage.getItem(`mlite-guide-rating:${slug}`)) || 0); } catch { setRating(0); }
    setHover(0); setSaved(false);
  }, [slug]);
  const rate = (value: number) => {
    setRating(value);
    try { localStorage.setItem(`mlite-guide-rating:${slug}`, String(value)); setSaved(true); }
    catch { setSaved(false); }
  };
  return <section className="mt-10   pt-6">
    <h2 className="font-bold text-slate-800">Was this entry helpful?</h2>
    <div className="mt-2 flex gap-1" onMouseLeave={() => setHover(0)} aria-label="Rate this guide">
      {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`Rate ${value} out of 5 stars`} aria-pressed={rating === value} onMouseEnter={() => setHover(value)} onClick={() => rate(value)} className="rounded-md p-1 text-[#1A7456] hover:bg-[#e7f5e7] focus-visible:outline focus-visible:outline-[#1A7456]">
        <Star size={25} fill={(hover || rating) >= value ? "currentColor" : "none"} />
      </button>)}
    </div>
    {rating > 0 && <p role="status" className="mt-2 text-sm text-slate-600">{saved ? "Thanks! Your rating is saved on this device." : "Thanks for your feedback."}</p>}
  </section>;
}

function TerminalBlock({ code, copied, onCopy }: { code: string; copied: boolean; onCopy: () => void }) {
  return <div className="my-5 overflow-hidden rounded-2xl bg-[#0D1F2D] text-slate-100">
    <div className="flex items-center justify-between bg-black/15 px-5 py-3">
      <span className="flex items-center gap-2 text-xs font-medium tracking-wide text-slate-300"><Terminal size={16} className="text-[#3BB48C]" /> Terminal</span>
      <button type="button" onClick={onCopy} className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-[#3BB48C]">
        {copied ? <Check size={15} className="text-[#3BB48C]" /> : <Copy size={15} />}{copied ? "Copied" : "Copy"}
      </button>
    </div>
    <pre className="overflow-x-auto px-5 py-5 font-mono text-[13px] leading-7 sm:text-sm"><code>{code.split("\n").map((line, index) => {
      const split = line.indexOf(" ");
      const command = split < 0 ? line : line.slice(0, split);
      return <React.Fragment key={index}><span className="select-none text-[#3BB48C]" aria-hidden="true">$ </span><span className="font-semibold text-[#77D8B5]">{command}</span><span className="text-slate-100">{split < 0 ? "" : line.slice(split)}</span>{index < code.split("\n").length - 1 ? "\n" : ""}</React.Fragment>;
    })}</code></pre>
  </div>;
}

export const DocsPage: React.FC = () => {
  const { slug = "quick-start" } = useParams();
  const guide = guides[slug];
  const [copied, setCopied] = React.useState<string | null>(null);
  const [copyError, setCopyError] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeSection, setActiveSection] = React.useState(0);
  React.useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const sections = Array.from(document.querySelectorAll<HTMLElement>('article section[id^="section-"]'));
      let current = 0;
      sections.forEach((section, index) => { if (section.getBoundingClientRect().top <= 130) current = index; });
      setActiveSection(current);
    };
    const scroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", scroll);
    return () => { window.removeEventListener("scroll", scroll); window.removeEventListener("resize", scroll); if (frame) window.cancelAnimationFrame(frame); };
  }, [slug]);
  React.useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  const results = Object.entries(guides).filter(([, item]) =>
    [item.title, item.intro, ...item.sections.map(section => `${section.title} ${section.text}`)]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const category = categories.find(group => group.keys.includes(slug));
  const index = guideOrder.indexOf(slug);
  const previous = index > 0 ? guideOrder[index - 1] : undefined;
  const next = index >= 0 ? guideOrder[index + 1] : undefined;
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setCopyError(false);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { setCopyError(true); }
  };

  return <PublicSurface className="min-h-screen bg-white text-slate-900 antialiased" style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
    <header className="sticky top-0 z-20   bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-4">
        <Link to="/" className="flex items-center gap-3 text-xl font-black"><img src="/logo.png" alt="" className="h-9 w-9 rounded-xl   p-1" />MLOpsLite</Link>
        <Link to="/docs" className="text-sm font-bold text-[#1A7456]">Documentation</Link>
        <button type="button" onClick={() => { setQuery(""); setSearchOpen(true); }} className="ml-auto inline-flex items-center gap-2 rounded-xl   bg-[#F8FAFC] px-3 py-2 text-sm text-slate-600"><Search size={16} /> <span className="hidden sm:inline">Search docs</span><kbd className="hidden text-xs text-slate-400 sm:inline">⌘ / Ctrl K</kbd></button>
        <PublicThemeToggle />
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-[#1A7456]"><ArrowLeft size={16} /> Home</Link>
      </div>
    </header>
    {searchOpen && <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 px-4 pt-[12vh]" onClick={() => setSearchOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Search documentation" className="w-full max-w-xl overflow-hidden rounded-2xl   bg-white " onClick={event => event.stopPropagation()}>
        <div className="flex items-center gap-3   p-4"><Search size={20} className="text-[#1A7456]" /><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search guides and reference…" className="min-w-0 flex-1 outline-none" /><button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={18} /></button></div>
        <div className="max-h-[55vh] overflow-y-auto p-2">{results.length ? results.map(([key, item]) => <Link key={key} to={`/docs/${key}`} onClick={() => setSearchOpen(false)} className="block rounded-lg px-3 py-3 hover:bg-[#e7f5e7]"><strong className="block text-sm">{item.title}</strong><span className="text-xs text-slate-500">{item.intro}</span></Link>) : <p className="p-4 text-sm text-slate-600">No matching guides.</p>}</div>
      </div>
    </div>}
    <div className="relative overflow-hidden   bg-gradient-to-r from-white via-[#EFFBF6] to-[#F8FAFC]">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-24 h-72 w-96 rounded-full bg-[#3BB48C]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-full w-1/3 bg-tensor-dots opacity-40 [mask-image:linear-gradient(to_right,transparent,black)]" />
      <div className="relative mx-auto max-w-7xl px-6 py-9 sm:py-12">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full   bg-white/80 px-3 py-1 text-xs font-bold text-[#1A7456]"><BookOpen size={14} /> MLOpsLite Documentation</div>
        <h1 className="text-3xl font-bold tracking-[-0.035em] sm:text-4xl">{guide?.title ?? "Documentation"}</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">{guide?.intro ?? "Explore the MLOpsLite guides."}</p>
      </div>
    </div>
    <div className="mx-auto grid max-w-7xl gap-10 px-6 py-10 lg:grid-cols-[220px_minmax(0,1fr)_230px] lg:gap-12">
      <details className="lg:hidden">
        <summary className="cursor-pointer text-sm font-semibold text-[#1A7456]">Browse guides · {guide?.title ?? "Documentation"}</summary>
        <div className="mt-4 space-y-4">{categories.map((group, index) => <div key={group.title} className={index > 0 ? "border-t border-slate-200 pt-4" : undefined}>
          <h2 className="text-sm font-bold text-slate-700">{group.title}</h2>
          {group.keys.map(key => <Link key={key} to={`/docs/${key}`} className="block py-1 text-sm text-[#1A7456]">{guides[key].title}</Link>)}
        </div>)}</div>
      </details>
      <aside className="hidden self-start lg:sticky lg:top-24 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-2" style={{ scrollbarGutter: "stable" }}>
        <div className="space-y-6">
        {categories.map((group, index) => <nav key={group.title} aria-label={group.title} className={index > 0 ? "border-t border-slate-200 pt-5" : undefined}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-500" style={{ fontFamily: "inherit" }}><group.icon size={16} className="text-[#1A7456]" />{group.title}</h2>
          <div className="space-y-1">
            {group.keys.map(key => <div key={key}>
              <Link to={`/docs/${key}`} aria-current={key === slug ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${key === slug ? "bg-[#e7f5e7] text-[#096235]" : "text-slate-600 hover:bg-[#F8FAFC] hover:text-[#1A7456]"}`}>{guides[key].title}</Link>
              {key === slug && <div className="ml-3 mt-1 space-y-0.5 pl-3">{guides[key].sections.map((section, index) => <a key={section.title} href={`#section-${index}`} aria-current={activeSection === index ? "location" : undefined} className={`block rounded-md px-2 py-1.5 text-xs leading-5 transition-colors ${activeSection === index ? "font-semibold text-[#1A7456]" : "text-slate-500 hover:text-[#1A7456]"}`}>{section.title}</a>)}</div>}
            </div>)}
          </div>
        </nav>)}
        </div>
      </aside>
      <article className="min-w-0 max-w-3xl">
        <p className="mb-8 text-sm font-medium text-[#1A7456]">Documentation / {category?.title ?? "Guide"} / {guide?.title ?? "Unavailable"}</p>
        {guide ? <>
          <div className="space-y-10">{guide.sections.map((section, index) => <section id={`section-${index}`} key={section.title} className="scroll-mt-24 space-y-3">
            <h2 className="text-2xl font-semibold tracking-[-0.025em]">{section.title}</h2>
            <p className="text-base leading-7 text-slate-700">{section.text}</p>
            {section.concepts && <dl className="grid gap-x-7 gap-y-6 rounded-2xl bg-gradient-to-br from-[#F2F5FA] to-[#E7EDF6] p-6 sm:grid-cols-2">
              {section.concepts.map(([term, meaning]) => <div key={term}>
                <dt className="font-semibold text-[#294563]">{term}</dt>
                <dd className="mt-1.5 text-sm leading-6 text-slate-600">{meaning}</dd>
              </div>)}
            </dl>}
            {section.steps && <ol className="space-y-3 pl-1">{section.steps.map((step, stepIndex) => <li key={step} className="flex items-start gap-3 text-base leading-7 text-slate-700">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#e7f5e7] text-xs font-bold text-[#1A7456]">{stepIndex + 1}</span><span>{step}</span>
            </li>)}</ol>}
            {!["installation", "quick-start", "tutorials", "cli", "api", "architecture", "releases", "changelog", "contributing", "faq"].includes(slug) && details[slug]?.[index] && <p className="text-base leading-7 text-slate-600">{details[slug][index]}</p>}
            {section.code && <TerminalBlock code={section.code} copied={copied === section.code} onCopy={() => void copy(section.code!)} />}
            {section.note && <aside className="flex items-start gap-3 rounded-xl bg-[#F2F8F5] p-4 text-sm leading-6 text-slate-700"><Info size={19} className="mt-0.5 shrink-0 text-[#1A7456]" /><div><strong className="block text-[#1A7456]">Note</strong>{section.note}</div></aside>}
            {section.expected && <aside className="flex items-start gap-3 rounded-xl bg-[#e7f5e7] p-4 text-sm leading-6 text-slate-700"><CheckCircle2 size={19} className="mt-0.5 shrink-0 text-[#1A7456]" /><div><strong className="block text-[#1A7456]">Expected result</strong>{section.expected}</div></aside>}
          </section>)}</div>
          {copyError && <p role="status" className="mt-4 text-sm text-slate-600">Copy is unavailable. Select the command text to copy it.</p>}
          {slug === "quick-start" && <section className="mt-8">
            <h2 className="text-xl font-semibold tracking-tight">Explore the documentation</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">Choose a guide for your next step in the ML lifecycle.</p>
            <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">{categories.map(group => <div key={group.title}>
              <div className="flex items-center gap-2"><group.icon size={19} className="text-[#1A7456]" /><h3 className="text-lg font-semibold tracking-tight">{group.title}</h3></div>
              <div className="mt-2 grid gap-x-3 gap-y-0 sm:grid-cols-2">{group.keys.map(key => <Link key={key} to={`/docs/${key}`} className="group inline-flex items-center gap-1.5 rounded-md py-1 text-sm font-medium text-[#1A7456] hover:underline focus-visible:outline focus-visible:outline-[#1A7456]">
                {guides[key].title}<ArrowRight size={14} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>)}</div>
            </div>)}</div>
          </section>}
          {platformGuides.includes(slug) && <section className="mt-10">
            <h2 className="text-lg font-semibold">Related platform guides</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">{platformGuides.filter(key => key !== slug).map(key => {
              const { icon: Icon, description } = platformGuideDetails[key];
              return <Link key={key} to={`/docs/${key}`} className="group flex items-start gap-3 rounded-xl bg-[#F2F5F8] p-4 transition-colors hover:bg-[#E8F3EE] focus-visible:outline focus-visible:outline-[#1A7456]">
                <Icon size={19} className="mt-0.5 shrink-0 text-[#1A7456]" />
                <span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-800">{guides[key].title}</strong><span className="mt-1 block text-sm leading-5 text-slate-600">{description}</span></span>
                <ArrowRight size={15} className="mt-1 shrink-0 text-[#1A7456] transition-transform group-hover:translate-x-0.5" />
              </Link>;
            })}</div>
            <Link to="/app/projects" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#1A7456] hover:underline">Open Projects dashboard <ArrowRight size={15} /></Link>
          </section>}
          <GuideFeedback slug={slug} />
          <nav aria-label="Adjacent guides" className="mt-8 grid gap-3 sm:grid-cols-2">
            {previous && <Link to={`/docs/${previous}`} className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] p-4 text-[#1A7456] hover:bg-[#EFFBF6]"><ArrowLeft size={19} /><span><span className="block text-xs">Previous guide</span><strong>{guides[previous].title}</strong></span></Link>}
            {next && <Link to={`/docs/${next}`} className="flex items-center justify-end gap-3 rounded-xl   bg-[#EFFBF6] p-4 text-right text-[#1A7456] sm:col-start-2"><span><span className="block text-xs">Next guide</span><strong>{guides[next].title}</strong></span><ArrowRight size={19} /></Link>}
          </nav>
        </> : <Link to="/docs/quick-start" className="font-semibold text-[#1A7456]">Open Quick Start</Link>}
      </article>
      <aside className="hidden self-start lg:block">
        {guide && <nav aria-label="On this page" className="sticky top-24" style={{ fontFamily: "inherit" }}>
          <h2 className="mb-4 text-sm font-semibold tracking-tight text-slate-800" style={{ fontFamily: "inherit" }}>On this page</h2>
          <div>{guide.sections.map((section, index) => <a key={section.title} href={`#section-${index}`} title={section.title} aria-current={activeSection === index ? "location" : undefined} className={`relative block truncate whitespace-nowrap py-2 pl-4 text-sm leading-5 transition-colors before:absolute before:bottom-1 before:left-0 before:top-1 before:w-[2px] before:rounded-full ${activeSection === index ? "font-semibold text-[#1A7456] before:bg-[#3BB48C]" : "text-slate-500 hover:text-[#1A7456] before:bg-transparent"}`}>
            {section.title}
          </a>)}</div>
        </nav>}
      </aside>
    </div>
    <footer className="relative overflow-hidden bg-slate-900 text-slate-400 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-48 w-72 rounded-full bg-[#3BB48C]/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-7xl flex-col justify-between gap-10 px-6 md:flex-row">
        <div className="max-w-sm space-y-3">
          <Link to="/" className="inline-flex items-center gap-3 text-xl font-bold text-white"><img src="/logo.png" alt="" className="h-9 w-9 rounded-lg bg-white p-1" />MLOpsLite</Link>
          <p className="text-sm leading-6">The self-hosted MLOps platform for tracking, deploying and monitoring machine learning models.</p>
        </div>
        <div className="flex flex-wrap gap-10 text-sm sm:gap-16">
          <div className="space-y-2"><h2 className="font-semibold text-white">Documentation</h2>
            <Link to="/docs/installation" className="block hover:text-[#3BB48C]">Installation</Link>
            <Link to="/docs/quick-start" className="block hover:text-[#3BB48C]">Quick Start</Link>
            <Link to="/docs/cli" className="block hover:text-[#3BB48C]">CLI Reference</Link>
            <Link to="/docs/api" className="block hover:text-[#3BB48C]">REST API</Link>
          </div>
          <div className="space-y-2"><h2 className="font-semibold text-white">Project</h2>
            <Link to="/" className="block hover:text-[#3BB48C]">Home</Link>
            <Link to="/docs/contributing" className="block hover:text-[#3BB48C]">Contributing</Link>
            <Link to="/contact" className="block hover:text-[#3BB48C]">Contact</Link>
            <a href="https://github.com/Youssef-Laaroussi/MLOpsLite" className="block hover:text-[#3BB48C]">GitHub Repository</a>
          </div>
        </div>
        <p className="text-xs">© 2026 MLOpsLite Project · Apache 2.0 · v{__MLITE_BUILD__.version}</p>
      </div>
    </footer>
  </PublicSurface>;
};
