import Script from "next/script";
import { createElement } from "react";

export function SenderInstaller() {
  return (
    <div className="space-y-3 px-5 py-4 text-sm text-ink-muted">
      <p>Connect the sender ESP32 by USB, then install the hosted bench firmware. This replaces its current sketch.</p>
      <Script type="module" src="https://unpkg.com/esp-web-tools@10/dist/web/install-button.js?module" />
      {createElement("esp-web-install-button", { manifest: "/firmware/sender/manifest.json" })}
      <p>Use a desktop browser with Web Serial support, such as Chrome or Edge, on the HTTPS site.</p>
    </div>
  );
}
