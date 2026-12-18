import { useState } from "react";

export function BrandLogo() {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/lusail-vertex-logo.png"
        alt="Lusail Vertex Company logo"
        onError={() => setImgFailed(true)}
        className="h-10 w-10 shrink-0 rounded-md border border-slate-700/80 bg-slate-900 object-contain p-1"
      />
    );
  }

  return (
    <div
      title="Temporary LV placeholder — drop official logo at frontend/public/lusail-vertex-logo.png"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-sky-500/40 bg-slate-950"
    >
      <svg viewBox="0 0 40 40" className="h-7 w-7" aria-hidden="true">
        <path d="M8 9h5v17h10v5H8V9z" fill="#38bdf8" />
        <path d="M21 9h5l3.5 11.5L33 9h5l-6.2 22h-4.6L21 9z" fill="#e2e8f0" />
      </svg>
    </div>
  );
}