"use client";

import { createElement, useEffect, useRef, useState } from "react";

export function ReceiverInstaller() {
  const urls = useRef<string[]>([]);
  const generation = useRef(0);
  const [manifest, setManifest] = useState("");
  const [message, setMessage] = useState("");

  function release() {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
  }

  useEffect(() => () => {
    generation.current++;
    urls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  async function chooseImage(file: File | undefined) {
    const current = ++generation.current;
    release();
    setManifest("");
    setMessage("");
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.slice(0, 0x10001).arrayBuffer());
      if (current !== generation.current) return;
      if (bytes[0x1000] !== 0xe9 || bytes[0x10000] !== 0xe9) {
        setMessage("Choose a merged classic ESP32 image containing the bootloader and application.");
        return;
      }
      const imageUrl = URL.createObjectURL(file);
      const description = {
        name: "Freery receiver", version: "local", new_install_prompt_erase: true,
        new_install_improv_wait_time: 0,
        builds: [{ chipFamily: "ESP32", parts: [{ path: imageUrl, offset: 0 }] }],
      };
      const manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(description)], { type: "application/json" }));
      urls.current = [imageUrl, manifestUrl];
      setManifest(manifestUrl);
      setMessage(`Selected ${file.name}. The file stays in this browser.`);
    } catch {
      if (current === generation.current) setMessage("The selected file could not be read.");
    }
  }

  return (
    <div className="space-y-3 px-5 py-4 text-sm text-ink-muted">
      <p>Select a prepared merged receiver image from this computer, then connect the receiver by USB. The image is read locally.</p>
      <label className="block font-semibold">
        Receiver image (.bin)
        <input type="file" accept=".bin,application/octet-stream" className="mt-2 block"
          onChange={(event) => void chooseImage(event.target.files?.[0])} />
      </label>
      {message && <p role="status">{message}</p>}
      {manifest && createElement("esp-web-install-button", { manifest })}
    </div>
  );
}
