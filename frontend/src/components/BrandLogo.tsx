import { useState } from "react";

export function BrandLogo() {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/lusail-vertex-logo.png"
        alt="Lusail Vertex Company"
        onError={() => setImgFailed(true)}
        className="block h-14 w-auto max-w-[220px] shrink-0 object-contain"
      />
    );
  }

  return (
    <div
      title="Temporary LV placeholder — place official logo at frontend/public/lusail-vertex-logo.png"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#0047AF]/25 bg-[#0047AF]"
    >
      <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden="true">
        <path d="M8 9h5v17h10v5H8V9z" fill="#FF9700" />
        <path d="M21 9h5l3.5 11.5L33 9h5l-6.2 22h-4.6L21 9z" fill="#FFFFFF" />
      </svg>
    </div>
  );
}