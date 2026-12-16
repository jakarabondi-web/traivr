"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-[#0a1630] text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-1 text-xs text-white/70">
        <span>{label}</span>
        <button type="button" aria-label="Copy" className="flex min-h-11 items-center gap-1.5 px-2 hover:text-white"
          onClick={() => void navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 pb-4 text-[13px] leading-relaxed"><code>{code}</code></pre>
    </div>
  );
}
