"use client";

import { useRef, useState } from "react";
import type { BriefInputs } from "./advisorTypes";

const ACCENT = "#22c55e";

type Status = "idle" | "loading" | "streaming" | "done" | "error";

// Renders the small Markdown subset the memo uses (### headings, - bullets,
// **bold**, _italic_) as React elements. No HTML is injected.
function renderInline(text: string, keyPrefix: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).filter(Boolean);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={`${keyPrefix}-${i}`} style={{ fontWeight: 600, color: "#222f30" }}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
      return <em key={`${keyPrefix}-${i}`}>{part.slice(1, -1)}</em>;
    }
    return <span key={`${keyPrefix}-${i}`}>{part}</span>;
  });
}

function MemoBody({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = (key: string) => {
    if (bullets.length) {
      blocks.push(
        <ul key={key} className="list-disc pl-5 mb-3 flex flex-col gap-1">
          {bullets.map((b, i) => <li key={i}>{renderInline(b, `${key}-${i}`)}</li>)}
        </ul>,
      );
      bullets = [];
    }
  };
  text.split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^\s*[-*]\s+/.test(line)) {
      bullets.push(line.replace(/^\s*[-*]\s+/, ""));
      return;
    }
    flush(`ul-${i}`);
    if (!line.trim()) return;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      blocks.push(
        <p key={i} className="text-[13px] font-semibold mt-4 mb-1.5 first:mt-0" style={{ color: "#222f30" }}>
          {renderInline(heading[1], `h-${i}`)}
        </p>,
      );
    } else {
      blocks.push(<p key={i} className="mb-3">{renderInline(line, `p-${i}`)}</p>);
    }
  });
  flush("ul-end");
  return <>{blocks}</>;
}

export default function AiAnalystMemo({ inputs }: { inputs: BriefInputs }) {
  const [status, setStatus] = useState<Status>("idle");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  async function generate() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("loading");
    setMemo("");
    setError("");
    try {
      const res = await fetch("/api/ai/memo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "The AI analyst is unavailable right now.");
      }
      setStatus("streaming");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setMemo((m) => m + chunk);
      }
      setStatus("done");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError((err as Error).message);
      setStatus("error");
    }
  }

  return (
    <div className="rounded-2xl p-4" style={{ backgroundColor: "#fff", border: `1px solid ${ACCENT}40` }}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="max-w-[440px]">
          <p className="text-[13px] font-semibold mb-0.5" style={{ color: "#222f30" }}>
            AI analyst memo
          </p>
          <p className="text-[12px] font-light leading-relaxed" style={{ color: "rgba(34,47,48,0.55)" }}>
            Claude reads Inferra&apos;s data on your top markets and writes a memo that explains the pick,
            stress-tests it against your constraints and suggests a first-30-days plan.
          </p>
        </div>
        <button
          onClick={generate}
          disabled={status === "loading" || status === "streaming"}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] font-medium text-white transition-all duration-200"
          style={{
            backgroundColor: status === "loading" || status === "streaming" ? "rgba(34,47,48,0.3)" : "#222f30",
            cursor: status === "loading" || status === "streaming" ? "wait" : "pointer",
          }}
        >
          {status === "idle" && "Write the memo"}
          {(status === "loading" || status === "streaming") && "Writing…"}
          {(status === "done" || status === "error") && "Write it again"}
        </button>
      </div>

      {status === "loading" && (
        <p className="text-[12px] mt-4 animate-pulse" style={{ color: "rgba(34,47,48,0.5)" }}>
          Reading the data on your top markets…
        </p>
      )}
      {memo && (
        <div className="mt-4 pt-4 text-[13px] leading-relaxed font-light" style={{ color: "rgba(34,47,48,0.8)", borderTop: "1px solid rgba(34,47,48,0.07)" }}>
          <MemoBody text={memo} />
        </div>
      )}
      {status === "error" && (
        <p className="text-[12px] mt-4" style={{ color: "#b91c1c" }}>{error}</p>
      )}
      {(status === "done" || status === "streaming") && (
        <p className="text-[10px] mt-2" style={{ color: "rgba(34,47,48,0.35)" }}>
          AI-generated from Inferra&apos;s dataset. Check key facts on the Overview tab before you decide.
        </p>
      )}
    </div>
  );
}
