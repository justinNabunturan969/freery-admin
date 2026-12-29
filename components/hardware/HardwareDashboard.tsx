"use client";

import { useEffect, useState } from "react";
import { Card, CardHeader } from "@/components/ui/primitives";

const STORAGE_KEY = "freery:hardware-dashboard-url";

function dashboardUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function HardwareDashboard() {
  const [input, setInput] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [httpWarning, setHttpWarning] = useState(false);

  useEffect(() => {
    try {
      const saved = dashboardUrl(window.localStorage.getItem(STORAGE_KEY) ?? "");
      if (saved) {
        setInput(saved);
        setUrl(saved);
      }
    } catch { /* Browser storage may be unavailable. */ }
  }, []);

  useEffect(() => {
    setHttpWarning(Boolean(url?.startsWith("http:") && window.location.protocol === "https:"));
  }, [url]);

  function load() {
    const next = dashboardUrl(input);
    if (!next) {
      setError("Enter a full dashboard URL beginning with http:// or https://.");
      return;
    }
    const target = new URL(next);
    if (target.origin === window.location.origin && ["/hardware", "/ide"].includes(target.pathname.replace(/\/$/, ""))) {
      setError("Enter the receiver dashboard URL, not this page.");
      return;
    }
    setError("");
    setUrl(next);
    setReload((value) => value + 1);
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* Storage is optional. */ }
  }

  function clear() {
    setInput("");
    setUrl(null);
    setError("");
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
  }

  return (
    <Card>
      <CardHeader title="Receiver dashboard" description="Paste the dashboard URL shown by your receiver." />
      <div className="space-y-4 p-5">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); load(); }}>
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-ink-strong">
            Dashboard URL
            <input type="url" required value={input} onChange={(event) => setInput(event.target.value)}
              placeholder="http://192.168.1.20"
              className="min-w-0 rounded-xl border border-line bg-white px-3 py-2 text-sm font-normal" />
          </label>
          <button type="submit" className="rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600">
            Load dashboard
          </button>
          {url && <button type="button" onClick={clear} className="rounded-xl border border-line px-4 py-2.5 text-sm">Clear</button>}
        </form>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {httpWarning && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This HTTP dashboard may be blocked inside the HTTPS app. Your browser must be able to reach the receiver on its network.
          If it does not appear, use Open directly or a dashboard URL that supports HTTPS and embedding.
        </p>}
        {url ? <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button type="button" onClick={() => setReload((value) => value + 1)}
              className="rounded-lg border border-line px-3 py-1.5">Reload</button>
            <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">Open directly</a>
          </div>
          <iframe key={`${url}-${reload}`} src={url} title="Receiver dashboard"
            className="h-[70vh] min-h-[420px] w-full rounded-xl border border-line bg-white" />
          <p className="text-xs text-ink-muted">If the dashboard refuses to appear in the frame, open it directly. Some dashboards do not allow embedding.</p>
        </> : <p className="text-sm text-ink-muted">The receiver dashboard will appear here after you load its URL.</p>}
      </div>
    </Card>
  );
}
