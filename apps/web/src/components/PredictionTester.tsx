import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { deploymentPredictionUrl, fetchDeploymentTestInput, runDeploymentPrediction } from "../api/client";
import type { Deployment, DeploymentInputContract, PredictionPayload } from "../api/types";
import { parsePredictionPayload, predictionError, predictionExamples } from "../utils/prediction";
import { CopyButton } from "./CopyButton";

const scalarTypes = ["double", "float", "integer", "long", "boolean", "string", "datetime"];

export function PredictionTester({ deployment }: { deployment: Deployment }) {
  useUiLanguage();
  const [contract, setContract] = useState<DeploymentInputContract>();
  const [loading, setLoading] = useState(true);
  const [contractError, setContractError] = useState("");
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState<"json" | "form">("json");
  const [text, setText] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof runDeploymentPrediction>>>();
  const [submitted, setSubmitted] = useState("");
  const request = useRef<AbortController>();
  const heading = useRef<HTMLHeadingElement>(null);
  const edited = useRef(false);

  useEffect(() => {
    heading.current?.focus();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setContractError("");
    fetchDeploymentTestInput(deployment.id, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setContract(data);
      if (data.input_example && !edited.current) setText(JSON.stringify(data.input_example, null, 2));
    }).catch(reason => {
      if (!controller.signal.aborted) setContractError(predictionError(reason));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [deployment.id, revision]);

  const fields = contract?.features ?? [];
  const formAvailable = fields.length > 0 && fields.length === contract?.input_schema.length &&
    fields.every(field => scalarTypes.includes(field.dtype));

  function formPayload(): PredictionPayload {
    const row: Record<string, unknown> = {};
    for (const field of fields) {
      const value = values[field.name] ?? "";
      if (!value && !field.required) continue;
      if (!value) throw new Error(`Enter a value for ${field.name}.`);
      if (["double", "float", "integer", "long"].includes(field.dtype)) {
        const number = Number(value);
        if (!value.trim() || !Number.isFinite(number) || (["integer", "long"].includes(field.dtype) && !Number.isSafeInteger(number))) {
          throw new Error(`Enter a valid ${field.dtype} value for ${field.name}. Use JSON for integers outside the safe numeric range.`);
        }
        row[field.name] = number;
      } else row[field.name] = field.dtype === "boolean" ? value === "true" : value;
    }
    return { dataframe_records: [row] };
  }

  function changeMode(next: "json" | "form") {
    setError("");
    if (next === "json" && mode === "form") {
      try { setText(JSON.stringify(formPayload(), null, 2)); } catch { /* Keep the existing JSON until the form is complete. */ }
    }
    if (next === "form") {
      try {
        const payload = parsePredictionPayload(text);
        const row = "dataframe_records" in payload ? payload.dataframe_records[0]
          : "dataframe_split" in payload ? Object.fromEntries(payload.dataframe_split.columns.map((name, index) => [name, payload.dataframe_split.data[0][index]])) : null;
        if (row) setValues(Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null).map(([key, value]) => [key, String(value)])));
      } catch { /* A blank form can be completed from the declared schema. */ }
    }
    setMode(next);
  }

  let payload: PredictionPayload | undefined;
  let validationError = "";
  try { payload = parsePredictionPayload(mode === "json" ? text : JSON.stringify(formPayload())); }
  catch (reason) { validationError = predictionError(reason); }
  const snippets = payload ? predictionExamples(deploymentPredictionUrl(deployment.id), payload) : null;

  async function run() {
    if (!payload || running || deployment.status !== "RUNNING") return;
    const controller = new AbortController();
    request.current = controller;
    setRunning(true);
    setError("");
    setResult(undefined);
    setSubmitted(JSON.stringify(payload, null, 2));
    try {
      const response = await runDeploymentPrediction(deployment.id, payload, controller.signal);
      if (!controller.signal.aborted) setResult(response);
    } catch (reason) {
      if (!controller.signal.aborted) setError(predictionError(reason));
    } finally { if (!controller.signal.aborted) setRunning(false); }
  }

  return <section className="deployment-detail-card prediction-tester" aria-labelledby="prediction-test-title">
    <h3 id="prediction-test-title" tabIndex={-1} ref={heading}>{uiText("Test prediction")}</h3>
    <p>{uiText("Send data to this deployed version using your current session. No token needs to be pasted here.")}</p>
    <p className="prediction-notice">{uiText("This sends real inference requests and updates Monitoring counters. It tests this version directly, outside shared Canary routing.")}</p>
    {loading && <p role="status">{uiText("Loading the model schema and logged example…")}</p>}
    {contractError && <div className="prediction-notice"><p>{contractError}</p><button type="button" className="secondary-action" disabled={loading || running} onClick={() => setRevision(value => value + 1)}><RefreshCw size={14} />{uiText("Retry schema")}</button><p>{uiText("You can still enter JSON data below.")}</p></div>}
    {contract && <>
      <p>{contract.example_message}</p>
      {contract.input_example && <button type="button" className="secondary-action" disabled={running} onClick={() => {
        edited.current = true; setText(JSON.stringify(contract.input_example, null, 2)); setMode("json"); setError("");
      }}>{uiText("Load model example")}</button>}
      <details className="prediction-schema"><summary>{uiText("Expected model schema")}</summary>
        <p>{contract.framework}{contract.task ? ` · ${contract.task}` : uiText(" · Task not declared")}</p>
        <pre>{contract.input_schema.length ? JSON.stringify(contract.input_schema, null, 2) : uiText("No input signature was logged. Enter data accepted by your model.")}</pre>
      </details>
    </>}
    <form onSubmit={event => { event.preventDefault(); void run(); }}>
      <fieldset disabled={running}>
        {formAvailable && <div className="prediction-modes" role="group" aria-label={uiText("Input mode")}>
          <button type="button" className="secondary-action" aria-pressed={mode === "form"} onClick={() => changeMode("form")}>{uiText("Form (one row)")}</button>
          <button type="button" className="secondary-action" aria-pressed={mode === "json"} onClick={() => changeMode("json")}>{uiText("JSON / batch")}</button>
        </div>}
        {mode === "form" && formAvailable ? <div className="prediction-fields">{fields.map(field => <label key={field.name}>
          {field.name} <small>{field.dtype} · {field.required ? uiText("required") : uiText("optional")}</small>
          {field.dtype === "boolean" ? <select aria-label={uiText(field.name)} value={values[field.name] ?? ""} onChange={event => { edited.current = true; setValues(current => ({ ...current, [field.name]: event.target.value })); }}><option value="">{uiText("Choose a value")}</option><option value="true">{uiText("true")}</option><option value="false">{uiText("false")}</option></select>
            : <input aria-label={uiText(field.name)} type="text" inputMode={["double", "float", "long", "integer"].includes(field.dtype) ? "decimal" : "text"} value={values[field.name] ?? ""} onChange={event => { edited.current = true; setValues(current => ({ ...current, [field.name]: event.target.value })); }} />}
        </label>)}</div> : <label className="prediction-json">{uiText("Request JSON")}<textarea spellCheck={false} rows={10} value={text} placeholder={uiText("Paste your model's JSON payload or load its logged example.")} onChange={event => { edited.current = true; setText(event.target.value); setError(""); }} aria-describedby="prediction-format-help" />
        </label>}
        <p id="prediction-format-help">{uiText("Supported formats: inputs, dataframe_records, dataframe_split. Interactive limit: 100 rows and 64 KB.")}</p>
        {validationError && text && <p className="prediction-validation">{validationError}</p>}
        <button type="submit" className="primary-action" disabled={!payload || deployment.status !== "RUNNING"}><Play size={14} />{running ? uiText("Running prediction…") : uiText("Run prediction")}</button>
      </fieldset>
    </form>
    {deployment.status !== "RUNNING" && <p role="alert">{uiText("This deployment is stopped. Start a deployment to run predictions.")}</p>}
    {running && <p role="status">{uiText("Waiting for this model's response…")}</p>}
    {error && <p className="deployment-detail-error" role="alert">{error}</p>}
    {result && <div className="prediction-result">
      <p role="status">{uiText("Prediction completed · HTTP ")}{uiText(result.status)}</p>
      <dl><div><dt>{uiText("Model")}</dt><dd>{result.data.model} · v{result.data.version}</dd></div><div><dt>{uiText("Model computation")}</dt><dd>{result.data.latency_ms}{uiText(" ms")}</dd></div><div><dt>{uiText("Total round-trip")}</dt><dd>{result.roundTripMs}{uiText(" ms")}</dd></div></dl>
      <CopyButton text={JSON.stringify(result.data, null, 2)} label={uiText("Copy prediction result")} />
      <pre aria-label={uiText("Prediction response")}>{JSON.stringify(result.data, null, 2)}</pre>
      <details><summary>{uiText("Submitted request")}</summary><pre>{submitted}</pre></details>
    </div>}
    {snippets && <details className="prediction-integration"><summary>{uiText("Use from an application · cURL / Python")}</summary>
      <p>{uiText("Set MLITE_API_KEY to an API key from your account's Settings. These examples contain no session token. A Bearer token is also supported.")}</p>
      <h4>{uiText("cURL")}</h4><CopyButton text={snippets.curl} label={uiText("Copy cURL example")} /><pre>{snippets.curl}</pre>
      <h4>{uiText("Python · requests")}</h4><CopyButton text={snippets.python} label={uiText("Copy Python example")} /><pre>{snippets.python}</pre>
    </details>}
  </section>;
}
