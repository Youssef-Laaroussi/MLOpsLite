import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";

export function CopyButton({ text, label, className = "secondary-action" }: {
  text: string;
  label: string;
  className?: string;
}) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const request = useRef(0);

  useEffect(() => {
    setStatus("idle");
    return () => { request.current += 1; };
  }, [text]);

  useEffect(() => {
    if (status !== "copied" && status !== "error") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    const attempt = ++request.current;
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(text);
      if (request.current === attempt) setStatus("copied");
    } catch {
      if (request.current === attempt) setStatus("error");
    }
  };

  const message = status === "copied" ? "Copied!"
    : status === "error" ? "Copy failed. Try again."
    : status === "copying" ? "Copying…" : "";

  return <button type="button" className={className} title={message || label}
    aria-label={label} disabled={status === "copying"} onClick={() => void copy()}>
    {status === "copied" ? <Check size={14} aria-hidden="true" />
      : status === "error" ? <AlertTriangle size={14} aria-hidden="true" />
      : <Copy size={14} aria-hidden="true" />}
    <span role={status === "error" ? "alert" : "status"}>{message}</span>
  </button>;
}
