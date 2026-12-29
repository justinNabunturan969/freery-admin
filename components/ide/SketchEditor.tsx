"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Card, CardHeader } from "@/components/ui/primitives";

type SketchFile = { name: string; text: string };

const STARTER = "void setup() {\n  // Initialize your hardware here.\n}\n\nvoid loop() {\n  // Run repeatedly.\n}\n";
const INITIAL_FILE: SketchFile = { name: "sketch.ino", text: STARTER };
const FILE_NAME = /^[A-Za-z][A-Za-z0-9_.-]*\.(ino|h|hpp|cpp|c)$/i;
const PRIMARY_NAME = /^[A-Za-z][A-Za-z0-9_]*\.ino$/i;
const COMPANION = "http://127.0.0.1:18765";
const BUTTON = "rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-ink-strong hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50";
type Port = { address: string; label: string };

export function SketchEditor() {
  const [files, setFiles] = useState<SketchFile[]>([INITIAL_FILE]);
  const [active, setActive] = useState("sketch.ino");
  const [newName, setNewName] = useState("");
  const [message, setMessage] = useState("");
  const [ports, setPorts] = useState<Port[]>([]);
  const [port, setPort] = useState("");
  const [online, setOnline] = useState(false);
  const [primary, setPrimary] = useState("sketch.ino");
  const [operation, setOperation] = useState<"compile" | "upload" | null>(null);
  const [log, setLog] = useState("");
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const current = files.find((file) => file.name === active) ?? files[0] ?? INITIAL_FILE;
  const sketches = files.filter((file) => PRIMARY_NAME.test(file.name));
  const main = sketches.some((file) => file.name === primary) ? primary : sketches[0]?.name ?? "";

  const refreshPorts = useCallback(async () => {
    if (busy.current) return;
    try {
      const response = await fetch(`${COMPANION}/ports`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
      if (!response.ok) throw new Error("Companion unavailable");
      const data: { ports: Port[] } = await response.json();
      setPorts(data.ports);
      setPort((previous) => data.ports.some((item) => item.address === previous)
        ? previous : data.ports.length === 1 ? data.ports[0]?.address ?? "" : "");
      setOnline(true);
    } catch {
      setOnline(false);
      setPorts([]);
      setPort("");
    }
  }, []);

  useEffect(() => {
    void refreshPorts();
    const timer = window.setInterval(() => void refreshPorts(), 10000);
    return () => window.clearInterval(timer);
  }, [refreshPorts]);

  async function run(action: "compile" | "upload") {
    if (busy.current || !main || (action === "upload" && !port)) return;
    if (action === "upload" && !window.confirm(`Upload this sketch to ${port}? This replaces the program on that board.`)) return;
    busy.current = true;
    setOperation(action);
    setLog(action === "upload" ? "Compiling and uploading. Keep the board connected." : "Compiling...");
    try {
      const response = await fetch(`${COMPANION}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files, primary: main, port }),
      });
      const data: { log?: string; error?: string } = await response.json();
      if (!response.ok) throw new Error(data.error || "The operation failed.");
      setLog(data.log || "Completed.");
    } catch (error) {
      setLog(error instanceof Error ? error.message : "Could not reach the companion.");
    } finally {
      busy.current = false;
      setOperation(null);
      void refreshPorts();
    }
  }

  function closeFile(name: string) {
    if (!window.confirm(`Close ${name}? Download it first if you need to keep your edits.`)) return;
    const remaining = files.filter((file) => file.name !== name);
    const next = remaining.length ? remaining : [INITIAL_FILE];
    setFiles(next);
    if (active === name) setActive(next[0]?.name ?? INITIAL_FILE.name);
  }

  function updateText(value: string) {
    setFiles((previous) => previous.map((file) =>
      file.name === current.name ? { ...file, text: value } : file
    ));
  }

  function addFile() {
    const name = newName.trim();
    if (!FILE_NAME.test(name)) {
      setMessage("Enter a file name ending in .ino, .h, .hpp, .cpp or .c.");
      return;
    }
    if (files.some((file) => file.name.toLowerCase() === name.toLowerCase())) {
      setMessage("A file with that name is already open.");
      return;
    }
    setFiles((previous) => [...previous, { name, text: "" }]);
    setActive(name);
    setNewName("");
    setMessage("");
  }

  async function openFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    const loaded: SketchFile[] = [];
    const names = new Set(files.map((file) => file.name.toLowerCase()));
    const replaceStarter = files.length === 1 && files[0]?.name === INITIAL_FILE.name &&
      files[0]?.text === STARTER && selected.some((file) => PRIMARY_NAME.test(file.name));
    if (replaceStarter) names.delete(INITIAL_FILE.name);
    let skipped = 0;
    for (const file of selected) {
      if (!FILE_NAME.test(file.name) || file.size > 1024 * 1024 || names.has(file.name.toLowerCase())) {
        skipped++;
        continue;
      }
      try {
        loaded.push({ name: file.name, text: await file.text() });
        names.add(file.name.toLowerCase());
      } catch {
        skipped++;
      }
    }
    const first = loaded[0];
    if (first) {
      setFiles((previous) => replaceStarter && previous.length === 1 &&
        previous[0]?.name === INITIAL_FILE.name && previous[0]?.text === STARTER &&
        loaded.some((file) => PRIMARY_NAME.test(file.name))
        ? loaded : [...previous, ...loaded]);
      setActive(first.name);
      const importedMain = loaded.find((file) => PRIMARY_NAME.test(file.name));
      if (importedMain) setPrimary(importedMain.name);
    }
    setMessage(skipped ? `${skipped} file(s) skipped. Use supported source files under 1 MB with unique names.` : "");
  }

  function download() {
    const url = URL.createObjectURL(new Blob([current.text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = current.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleKeys(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      download();
      return;
    }
    if (event.key !== "Tab" || event.shiftKey) return;
    event.preventDefault();
    const field = event.currentTarget;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    updateText(current.text.slice(0, start) + "  " + current.text.slice(end));
    requestAnimationFrame(() => editor.current?.setSelectionRange(start + 2, start + 2));
  }

  const lineCount = current.text.split("\n").length;
  return (
    <Card className="mb-5 overflow-hidden">
      <CardHeader title="Sketch editor" description="Edit, compile and upload Arduino sketches to an ESP32 over USB." />
      <div className="space-y-3 border-b border-line px-5 py-4 text-sm text-ink-muted">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink-strong">ESP32 Dev Module</span>
          <span role="status">{online ? "Companion connected" : "Companion not connected"}</span>
          <button type="button" className={BUTTON} disabled={!!operation} onClick={() => void refreshPorts()}>Refresh USB</button>
        </div>
        {!online && <div className="space-y-2">
          <p>On Windows, <a className="font-semibold text-brand-700 underline" href="/ide-companion.ps1" download>download the IDE companion</a>. If saved in Downloads, run it in PowerShell with</p>
          <code className="block overflow-x-auto rounded-lg bg-slate-100 p-2 text-xs text-ink-strong">powershell -NoProfile -File "$HOME/Downloads/ide-companion.ps1"</code>
          <p>First run installs the ESP32 tools and libraries. Keep the window open, allow local network access if your browser asks, then refresh USB.</p>
        </div>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1">Main sketch
            <select className="rounded-lg border border-line bg-white px-3 py-2" value={main} disabled={!sketches.length || !!operation} onChange={(event) => setPrimary(event.target.value)}>
              {!sketches.length && <option value="">Add a valid .ino file</option>}
              {sketches.map((file) => <option key={file.name} value={file.name}>{file.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1">USB serial port
            <select className="rounded-lg border border-line bg-white px-3 py-2" value={port} disabled={!online || !!operation} onChange={(event) => setPort(event.target.value)}>
              <option value="">{ports.length ? "Select a port" : "No serial ports found"}</option>
              {ports.map((item) => <option key={item.address} value={item.address}>{item.label || item.address}</option>)}
            </select>
          </label>
          <button type="button" className={BUTTON} disabled={!online || !main || !!operation} onClick={() => void run("compile")}>Verify</button>
          <button type="button" className="rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
            disabled={!online || !main || !port || !!operation} onClick={() => void run("upload")}>Upload to ESP32</button>
        </div>
        {log && <pre role="status" className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{log}</pre>}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-5 py-4">
        <input ref={input} type="file" multiple accept=".ino,.h,.hpp,.cpp,.c" className="hidden" onChange={openFiles} />
        <button type="button" className={BUTTON} onClick={() => input.current?.click()}>Open source files</button>
        <button type="button" className={BUTTON} onClick={download}>Download active file</button>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); addFile(); }}>
          <input
            aria-label="New file name"
            placeholder="new_file.h"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            className="w-36 rounded-lg border border-line px-3 py-2 text-sm"
          />
          <button className={BUTTON} type="submit" disabled={!newName.trim()}>Add file</button>
        </form>
      </div>
      {message && <p role="status" className="px-5 pb-3 text-sm text-ink-muted">{message}</p>}
      <div className="border-y border-line bg-slate-800 text-slate-100">
        <div role="group" aria-label="Open files" className="flex overflow-x-auto border-b border-slate-600">
          {files.map((file) => (
            <div key={file.name} className="flex shrink-0 items-center border-r border-slate-600">
            <button
              type="button"
              aria-pressed={file.name === current.name}
              onClick={() => setActive(file.name)}
              className={`shrink-0 px-4 py-2 text-sm ${file.name === current.name ? "bg-slate-900 text-white" : "text-slate-300 hover:bg-slate-700"}`}
            >{file.name}</button>
            <button type="button" aria-label={`Close ${file.name}`} onClick={() => closeFile(file.name)} className="pr-2 text-slate-300 hover:text-white">×</button>
            </div>
          ))}
        </div>
        <div className="flex bg-slate-900 font-mono text-sm leading-6">
          <div ref={gutter} aria-hidden="true" className="h-96 shrink-0 overflow-hidden px-3 py-3 text-right text-slate-400">
            {Array.from({ length: lineCount }, (_, index) => <div key={index}>{index + 1}</div>)}
          </div>
          <textarea
            ref={editor}
            aria-label={`Source code for ${current.name}`}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            value={current.text}
            onChange={(event) => updateText(event.target.value)}
            onKeyDown={handleKeys}
            onScroll={(event) => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop; }}
            className="h-96 min-w-0 flex-1 resize-y border-0 bg-transparent px-3 py-3 font-mono text-sm leading-6 text-slate-100 outline-none"
          />
        </div>
      </div>
      <div className="space-y-1 px-5 py-4 text-sm text-ink-muted">
        <p>Files stay in this tab until downloaded. Use Ctrl+S or Command+S to download the active file.</p>
        <p>The companion installs LoRa and TinyGPSPlus with the ESP32 board tools. Disconnect the USB monitor before uploading.</p>
      </div>
    </Card>
  );
}
