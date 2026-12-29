"use client";

import { useState } from "react";

export function BenchDashboardLink() {
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");

  function openDashboard(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ip = address.trim();
    const parts = ip.split(".");
    if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) {
      setError("Enter the receiver's IPv4 address, for example 192.168.1.20.");
      return;
    }
    setError("");
    window.open(`http://${ip}/`, "_blank", "noopener,noreferrer");
  }

  return (
    <form onSubmit={openDashboard} className="space-y-2 px-5 py-4 text-sm">
      <label htmlFor="bench-ip" className="block font-semibold">Bench receiver dashboard</label>
      <p className="text-ink-muted">Enter the IP shown by the receiver after it joins Wi-Fi.</p>
      <div className="flex flex-wrap gap-2">
        <input id="bench-ip" value={address} onChange={(event) => setAddress(event.target.value)}
          placeholder="192.168.1.20" required className="rounded-lg border border-line bg-white px-3 py-2 text-ink-strong" />
        <button type="submit" className="rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white hover:bg-brand-600">Open dashboard</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
