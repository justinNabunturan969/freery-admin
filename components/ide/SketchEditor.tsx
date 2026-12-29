"use client";

import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Card, CardHeader } from "@/components/ui/primitives";

type SketchFile = { name: string; text: string };

const STARTER = "void setup() {\n  // Initialize your hardware here.\n}\n\nvoid loop() {\n  // Run repeatedly.\n}\n";
const INITIAL_FILE: SketchFile = { name: "sketch.ino", text: STARTER };
const FILE_NAME = /^[A-Za-z0-9_.-]+\.(ino|h|hpp|cpp|c)$/i;
const BUTTON = "rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-ink-strong hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50";

export function SketchEditor() {
  const [files, setFiles] = useState<SketchFile[]>([INITIAL_FILE]);
  const [active, setActive] = useState("sketch.ino");
  const [newName, setNewName] = useState("");
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const current = files.find((file) => file.name === active) ?? files[0] ?? INITIAL_FILE;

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
      setFiles((previous) => [...previous, ...loaded]);
      setActive(first.name);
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
      <CardHeader title="Sketch editor" description="Open and edit Arduino source files in this browser." />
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
            <button
              type="button"
              key={file.name}
              aria-pressed={file.name === current.name}
              onClick={() => setActive(file.name)}
              className={`shrink-0 border-r border-slate-600 px-4 py-2 text-sm ${file.name === current.name ? "bg-slate-900 text-white" : "text-slate-300 hover:bg-slate-700"}`}
            >{file.name}</button>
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
        <p>Compilation, library installation and USB flashing are not available in this editor yet.</p>
      </div>
    </Card>
  );
}
