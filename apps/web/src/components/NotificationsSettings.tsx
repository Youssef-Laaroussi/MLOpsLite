import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { Bell, CheckCircle2, Clock, Eye, Mail, Send, Settings, Webhook } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAccountSettings, useFormatters } from "../context/AccountSettings";
import { ConnectionEditor, useConnections, type ConnectionKind } from "./ConnectionEditor";
import { predictionError } from "../utils/prediction";

type Channel = "email" | "slack" | "webhook";
type EventKind = "experiments" | "deployments" | "monitoring" | "alerts" | "models" | "projects";
type Frequency = "realtime" | "daily" | "weekly";
type Preferences = { channels: Record<Channel,boolean>; events: Record<EventKind,boolean>; frequency: Frequency };
const events: readonly [EventKind,string,string][] = [
  ["experiments","Experiments","When an experiment finishes (success or failed)."],
  ["deployments","Deployments","When a deployment is created, updated, or fails."],
  ["monitoring","Monitoring & Drift","When data or model drift is detected."],
  ["alerts","Alerts","When a new alert is triggered."],
  ["models","Model Registry","When a model version is registered or promoted."],
  ["projects","Projects","When a project is created, updated, or shared."],
];
const frequencies: readonly [Frequency,string,string][] = [
  ["realtime","Real-time","Get notified immediately."],
  ["daily","Daily summary","Receive a single summary per day."],
  ["weekly","Weekly summary","Receive a summary of key events each week."],
];
function CardTitle({icon,title,description}:{icon:ReactNode;title:string;description:string}){
  useUiLanguage();return <header className="notifications-card-title">{icon}<div><h2>{uiText(title)}</h2><p>{uiText(description)}</p></div></header>;}
function previewFor(preferences:Preferences){
  if(!Object.values(preferences.channels).some(Boolean)||!Object.values(preferences.events).some(Boolean))return null;
  if(preferences.frequency!=="realtime")return {title:preferences.frequency==="daily"?"Daily Summary":"Weekly Summary",message:preferences.frequency==="daily"?"A summary of your selected MLOps events for the day.":"A summary of your selected MLOps events for the week."};
  const kind:EventKind = preferences.events.deployments?"deployments":events.find(([key])=>preferences.events[key])![0];
  const examples:Record<EventKind,{title:string;message:string}>={
    deployments:{title:"Deployment Successful",message:'Your model “demand-forecast-v2” was deployed successfully.'},
    experiments:{title:"Experiment Finished",message:'Your experiment “demand-forecast” finished successfully.'},
    monitoring:{title:"Drift Detected",message:"Data drift was detected for a monitored model."},
    alerts:{title:"New Alert",message:"A new alert requires your attention."},
    models:{title:"Model Registered",message:"A new model version was registered successfully."},
    projects:{title:"Project Updated",message:"Your project settings were updated successfully."},
  };
  return examples[kind];
}
export function NotificationsSettings(){
  useUiLanguage();
  const{user}=useAuth();
  const account=useAccountSettings(); const connections=useConnections(); const format=useFormatters();
  const[preferences,setPreferences]=useState<Preferences>(account.value.notifications);const[error,setError]=useState("");const[saved,setSaved]=useState(false);
  const[busy,setBusy]=useState(false);const[editing,setEditing]=useState<ConnectionKind|null>(null);const[notice,setNotice]=useState("");
  const pendingEnable=useRef<Channel|null>(null);
  type Delivery={id:string;channel:Channel;status:string;attempts:number;last_error:string|null;created_at:string};
  const deliveries=useQuery({queryKey:["notification-deliveries",user?.id],queryFn:async()=>(await api.get<Delivery[]>("/settings/notifications/deliveries")).data,retry:false,refetchInterval:15000});
  useEffect(()=>{setPreferences(account.value.notifications);},[account.data?.notifications]);
  async function persist(next:Preferences){
    const previous=preferences;setPreferences(next);setBusy(true);setError("");setSaved(false);
    try{const result=await account.save("notifications",next);setPreferences(result.notifications);setSaved(true);}
    catch(failure){setPreferences(previous);setError(predictionError(failure));}finally{setBusy(false);}
  }
  function toggle(channel:Channel){
    const configured=connections.data?.connections.some(connection=>connection.kind===channel)||(channel==="email"&&connections.data?.smtp_available);
    if(!preferences.channels[channel]&&!configured){pendingEnable.current=channel;setEditing(channel);return;}
    void persist({...preferences,channels:{...preferences.channels,[channel]:!preferences.channels[channel]}});
  }
  async function test(channel:Channel){
    setBusy(true);setError("");setNotice("");
    try{const response=await api.post<{message:string}>("/settings/notifications/test",{channel});setNotice(response.data.message);await deliveries.refetch();}
    catch(failure){setError(predictionError(failure));}finally{setBusy(false);}
  }
  async function retry(id:string){
    setBusy(true);setError("");try{await api.post("/settings/notifications/deliveries/"+id+"/retry");await deliveries.refetch();}
    catch(failure){setError(predictionError(failure));}finally{setBusy(false);}
  }
  const preview=previewFor(preferences);
  return <div className="settings-notifications">
    <p className="notifications-intro">{uiText("Choose which events you want to be notified about and how you want to receive them.")}</p>
    <section className="notifications-banner"><div className="notifications-banner-icon"><Bell size={38}/></div><div className="notifications-banner-copy"><h2>{uiText("Notifications")}</h2><p>{uiText("Stay informed about your MLOps workflow, experiments, deployments, and system events.")}</p></div><div className="notifications-banner-art" aria-hidden="true"><svg viewBox="0 0 500 120" preserveAspectRatio="none"><path fill="#d4ffdd" d="M0 120Q90 20 180 65T350 35T500 0V120Z"/><path fill="#38f66b" d="M100 120Q220 25 290 65T500 15V120Z"/></svg><span><Bell size={30}/></span></div></section>
    {account.isError&&<p role="alert">{uiText("Could not load notification settings.")}<button type="button" onClick={()=>void account.refetch()}>{uiText("Retry settings")}</button></p>}
    {connections.isError&&<p role="alert">{uiText("Could not load notification connections.")}<button type="button" onClick={()=>void connections.refetch()}>{uiText("Retry connections")}</button></p>}
    <fieldset disabled={busy||account.isPending||account.isError} className="settings-editable-fields"><div className="notifications-columns">
      <section className="profile-card notifications-channels"><CardTitle icon={<Send/>} title={uiText("Notification Channels")} description={uiText("How you want to receive notifications.")}/>
        {([
          ["email","Email","Receive important updates in your inbox.",<Mail size={25} aria-hidden="true"/>],
          ["slack","Slack","Get notifications in your Slack workspace.",<img src="/logos/slack.png" alt={uiText("Slack logo")} width={26} height={26}/>],
          ["webhook","Webhook","Send events to your own endpoint (e.g., CI/CD, n8n).",<Webhook size={25} aria-hidden="true"/>],
        ] as const).map(([key,title,description,icon])=><div key={key} className="notifications-channel-row">{icon}<div><h3>{uiText(title)}</h3><p>{uiText(description)}</p><p>{connections.data?.connections.find(connection=>connection.kind===key)?.status??(key==="email"&&connections.data?.smtp_available?"Installation SMTP configured":"Not configured")}</p><button type="button" onClick={()=>{pendingEnable.current=null;setEditing(key);}}>{uiText("Configure ")}{uiText(title)}</button><button type="button" onClick={()=>void test(key)}>{uiText("Send ")}{uiText(title)}{uiText(" test")}</button></div><button type="button" role="switch" aria-label={uiText(`${title} notifications`)} aria-checked={preferences.channels[key]} className="notifications-switch" onClick={()=>toggle(key)}><span/></button></div>)}
        <button type="button" className="secondary-action" onClick={()=>void persist({...preferences,channels:{email:false,slack:false,webhook:false}})}>{uiText("Disable all notifications")}</button>
      </section>
      <section className="profile-card notifications-events"><CardTitle icon={<Settings/>} title={uiText("Notification Preferences")} description={uiText("Select the events that should trigger a notification.")}/>
        <fieldset><legend className="notifications-sr-only">{uiText("Event categories")}</legend>{events.map(([key,title,description])=><label key={key}><input type="checkbox" checked={preferences.events[key]} onChange={event=>persist({...preferences,events:{...preferences.events,[key]:event.target.checked}})}/><strong>{uiText(title)}</strong><span>{uiText(description)}</span></label>)}</fieldset>
      </section>
      <section className="profile-card notifications-frequency"><CardTitle icon={<Clock/>} title={uiText("Notification Frequency")} description={uiText("Control how often you receive similar notifications.")}/>
        <fieldset><legend className="notifications-sr-only">{uiText("Notification frequency")}</legend>{frequencies.map(([value,title,description])=><label key={value} data-selected={preferences.frequency===value}><input type="radio" name="notification-frequency" value={value} checked={preferences.frequency===value} onChange={()=>persist({...preferences,frequency:value})}/><div><strong>{uiText(title)}</strong><p>{uiText(description)}</p></div></label>)}</fieldset>
      </section>
      <section className="profile-card notifications-preview"><CardTitle icon={<Eye/>} title={uiText("Preview")} description={uiText("Example of a notification you will receive.")}/>
        {preview?<div className="notifications-example" aria-label={uiText("Example notification")}><div className="notifications-example-logo"><img src="/logo.png" alt={uiText("MLOpsLite")} width={32} height={32}/></div><div className="notifications-example-copy"><h3>{uiText("MLOpsLite · ")}{preview.title}</h3><p>{preview.message}</p><span>{uiText("Example · not sent")}</span></div><CheckCircle2 size={18} className="notifications-example-success" aria-hidden="true"/></div>:<div className="notifications-empty">{uiText("Select a notification channel and an event category to preview a notification.")}</div>}
      </section>
    </div></fieldset>
    <p className="preferences-note">{uiText("Daily and weekly digests are sent at 09:00 in your saved timezone. Preview is an example; delivery history below records actual attempts.")}</p>
    <section className="profile-card notifications-history"><CardTitle icon={<Send/>} title={uiText("Delivery History")} description={uiText("Actual delivery status, automatic retries and failures.")}/>
      {deliveries.isError&&<p role="alert">{uiText("Delivery history unavailable.")}<button type="button" onClick={()=>void deliveries.refetch()}>{uiText("Retry history")}</button></p>}
      {deliveries.data?.length?<div className="settings-table-scroll"><table className="overview-table"><thead><tr><th>{uiText("Created")}</th><th>{uiText("Channel")}</th><th>{uiText("Status")}</th><th>{uiText("Attempts")}</th><th>{uiText("Details")}</th></tr></thead><tbody>{deliveries.data.map(delivery=><tr key={delivery.id}><td>{format.dateTime(delivery.created_at)}</td><td>{delivery.channel}</td><td>{uiText(delivery.status)}</td><td>{delivery.attempts}</td><td>{delivery.last_error}{delivery.status==="failed"&&<button type="button" disabled={busy} onClick={()=>void retry(delivery.id)}>{uiText("Retry delivery")}</button>}</td></tr>)}</tbody></table></div>:<p>{deliveries.isPending?uiText("Loading delivery history…"):uiText("No delivery attempts yet.")}</p>}
    </section>
    <div className="notifications-feedback" aria-live="polite">{error?<p role="alert">{error}</p>:<p role={saved||notice?"status":undefined}>{notice||(saved?"Notification preferences saved and applied to delivery.":"Enable a configured channel to receive selected events.")}</p>}</div>
    {editing&&<ConnectionEditor kind={editing} connection={connections.data?.connections.find(connection=>connection.kind===editing)} onClose={()=>{setEditing(null);pendingEnable.current=null;}}
      onSaved={async()=>{await connections.refetch();if(pendingEnable.current){const channel=pendingEnable.current;pendingEnable.current=null;await persist({...preferences,channels:{...preferences.channels,[channel]:true}});}}}/>}
  </div>;
}
