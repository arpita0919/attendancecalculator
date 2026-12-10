"use client";

import dynamic from "next/dynamic";

// The whole app reads localStorage and today's date, so it renders on the client only.
const AeroApp = dynamic(() => import("./AeroApp"), {
  ssr: false,
  loading: () => (
    <div className="grid min-h-dvh place-items-center">
      <div className="glass px-6 py-4 text-sm font-semibold">Loading…</div>
    </div>
  ),
});

export function ClientRoot() {
  return <AeroApp />;
}
