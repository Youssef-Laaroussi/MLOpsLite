import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bot, Check, Cloud, KeyRound, LockKeyhole, Power, Save, Server } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { uiText, useUiLanguage } from "../i18n";
import { predictionError } from "../utils/prediction";
import "./AISettings.css";

type Provider = "disabled" | "ollama" | "deepseek" | "openai" | "external";
type AIConfiguration = { provider: Provider; base_url: string; model: string; api_key_saved: boolean;
  status: string; analysis_available: boolean };
const choices = [
  { id: "disabled", title: "Disabled", Icon: Power, description: "Use MLOpsLite without an AI provider." },
  { id: "ollama", title: "Local model · Ollama", Icon: Server, description: "Run a model on your infrastructure. Your hardware, no external API bill." },
  { id: "external", title: "External API", Icon: Cloud, description: "Choose your provider, model and API key. The address is automatic for supported providers." },
] as const;

export function AISettings() {
  useUiLanguage();
  const { user } = useAuth();
  const client = useQueryClient();
  const queryKey = ["ai-provider-settings", user?.id];
  const settings = useQuery({ queryKey, queryFn: async () => (await api.get<AIConfiguration>("/settings/ai")).data,
    enabled: Boolean(user?.id), retry: false, refetchOnWindowFocus: false });
  const [provider, setProvider] = useState<Provider>("disabled");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const cloudProvider = provider === "deepseek" || provider === "openai" || provider === "external";
  useEffect(() => {
    if (settings.data) {
      setProvider(settings.data.provider); setBaseUrl(settings.data.base_url); setModel(settings.data.model); setApiKey("");
    }
  }, [settings.data]);
  const sameDestination = settings.data?.provider === provider && settings.data.base_url === baseUrl.trim().replace(/\/+$/, "");
  const savedKey = Boolean(sameDestination && settings.data?.api_key_saved);
  const ready = Boolean(settings.data) && !settings.isError && !busy;
  const dirty = settings.data && (provider !== settings.data.provider || baseUrl !== settings.data.base_url || model !== settings.data.model || Boolean(apiKey));
  function changeProvider(next: Provider) {
    setProvider(next);
    setBaseUrl(next === "deepseek" ? "https://api.deepseek.com" : next === "openai" ? "https://api.openai.com/v1" : next === "ollama" ? "http://ollama:11434" : "");
    setModel(""); setApiKey(""); setSaved(false); setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSaved(false);
    try {
      const result = await api.put<AIConfiguration>("/settings/ai", {
        provider, base_url: provider === "disabled" ? "" : baseUrl,
        model: provider === "disabled" ? "" : model, api_key: apiKey || null,
      });
      setApiKey(""); client.setQueryData(queryKey, result.data); setSaved(true);
    } catch (failure) { setError(predictionError(failure)); }
    finally { setBusy(false); }
  }
  return <div className="ai-settings">
    <div className="settings-notifications">
      <section className="notifications-banner">
        <div className="notifications-banner-icon"><Bot size={38} aria-hidden="true" /></div>
        <div className="notifications-banner-copy"><h2>MLOps Copilot</h2><p>{uiText("Choose where your AI model runs and who pays for it.")}</p></div>
        <div className="notifications-banner-art" aria-hidden="true">
          <svg viewBox="0 0 500 120" preserveAspectRatio="none"><path fill="#d4ffdd" d="M0 120Q90 20 180 65T350 35T500 0V120Z" /><path fill="#38f66b" d="M100 120Q220 25 290 65T500 15V120Z" /></svg>
          <span><Bot size={30} /></span>
        </div>
      </section>
    </div>
    <section className="profile-card ai-settings-intro">
      <span className="profile-badge ai-settings-status" data-verified={settings.data?.status === "verified"}>{uiText(settings.data?.provider && settings.data.provider !== "disabled" ? settings.data.status === "verified" ? "Last request succeeded" : "Saved · not verified" : "Disabled")}</span>
      <p className="ai-settings-scope">{uiText("Save your provider here, then open Copilot Analysis to ask about your dashboard. Saving does not contact the provider; analysis runs only when you request it.")}</p>
      <Link className="ai-settings-analysis-link" to="/app/copilot">{uiText("Open Copilot Analysis")}</Link>
    </section>
    {settings.isPending && <p role="status">{uiText("Loading AI settings…")}</p>}
    {settings.isError && <p className="ai-settings-error" role="alert">{uiText("Could not load AI settings.")} <button type="button" onClick={() => void settings.refetch()}>{uiText("Retry")}</button></p>}
    <form onSubmit={event => void save(event)}>
      <fieldset disabled={!ready} className="ai-settings-provider-group"><legend>{uiText("AI provider")}</legend>
        <div className="ai-settings-providers">{choices.map(({ id, title, Icon, description }) => <label key={id} data-selected={id === "external" ? cloudProvider : provider === id}>
          <input type="radio" name="ai-provider" value={id} checked={id === "external" ? cloudProvider : provider === id} onChange={() => changeProvider(id === "external" ? "deepseek" : id)} />
          <Icon size={21} aria-hidden="true" /><strong>{uiText(title)}</strong><p>{uiText(description)}</p>
        </label>)}</div>
      </fieldset>
      {provider !== "disabled" && <section className="profile-card ai-settings-connection">
        <h3><Server size={18} />{uiText("Model connection")}</h3>
        <fieldset disabled={!ready}>
          {cloudProvider && <><label>{uiText("Provider")}<select value={provider} onChange={event => changeProvider(event.target.value as Provider)}>
            <option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option><option value="external">{uiText("Custom compatible API")}</option>
          </select></label><p className="ai-settings-hint">{uiText(provider === "external" ? "Custom providers require their own endpoint." : "The provider address is configured automatically. Enter only your model name and API key.")}</p></>}
          <label>{uiText("Model name")}<input required maxLength={200} value={model} spellCheck={false}
            placeholder={provider === "deepseek" ? "deepseek-flash" : uiText("Exact model identifier")}
            onChange={event => { setModel(event.target.value); setSaved(false); }} /></label>
          <p className="ai-settings-hint">{uiText(provider === "ollama" ? "The model must already be installed on your Ollama server." : "Use a model available to your provider account.")}</p>
          {cloudProvider && <><label><span><KeyRound size={15} />{uiText("Provider API key")}</span>
            <input type="password" autoComplete="new-password" required={!savedKey} maxLength={4096} value={apiKey}
              placeholder={savedKey ? uiText("Saved key · leave blank to keep") : uiText("Enter your own API key")}
              onChange={event => { setApiKey(event.target.value); setSaved(false); }} /></label>
            <p className="ai-settings-hint">{uiText("Encrypted on the server. The saved key is never returned to the browser. A different destination requires a new key.")}</p></>}
          {(provider === "ollama" || provider === "external") && <details className="ai-settings-advanced" open={provider === "external" || undefined}>
            <summary>{uiText("Advanced connection settings")}</summary>
            <label>{uiText(provider === "ollama" ? "Ollama server address" : "Base URL")}<input type="url" required={provider === "external"} maxLength={2000} value={baseUrl} spellCheck={false}
              placeholder={provider === "ollama" ? "http://ollama:11434" : "https://provider.example/v1"}
              onChange={event => { setBaseUrl(event.target.value); setApiKey(""); setSaved(false); }} /></label>
            <p className="ai-settings-hint">{uiText(provider === "ollama" ? "Use the address reachable from the MLOpsLite API server. Inside Docker, localhost refers to the API container." : "Enter your provider's HTTPS base URL for its OpenAI-compatible API.")}</p>
          </details>}
        </fieldset>
      </section>}
      <aside className="ai-settings-privacy"><LockKeyhole size={18} /><div><strong>{uiText("Your infrastructure. Your choice.")}</strong>
        <p>{uiText("This configuration belongs to your account. Local models use your machine resources; external API usage is charged by your provider. MLOpsLite does not include API credits.")}</p>
        {provider === "disabled" && settings.data?.api_key_saved && <p>{uiText("Saving Disabled removes the stored API key.")}</p>}
      </div></aside>
      {error && <p className="ai-settings-error" role="alert">{error}</p>}
      {saved && <p className="ai-settings-success" role="status"><Check size={16} />{uiText("AI settings saved. No provider request was sent.")}</p>}
      <footer><button className="profile-save" type="submit" disabled={!ready || !dirty}><Save size={16} />{uiText(busy ? "Saving…" : "Save settings")}</button></footer>
    </form>
  </div>;
}
