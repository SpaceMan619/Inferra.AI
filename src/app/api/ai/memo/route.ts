import { readFile } from "fs/promises";
import path from "path";
import Anthropic from "@anthropic-ai/sdk";
import type { CountryData } from "@/types";
import { createClient } from "@/lib/supabase/server";
import { generateBrief } from "@/components/advisor/advisorEngine";
import { MEMO_SYSTEM_PROMPT, buildMemoPrompt, parseBriefInputs } from "@/lib/ai/analystMemo";

export const runtime = "nodejs";
export const maxDuration = 60;

// Set ANTHROPIC_API_KEY in the hosting provider's environment variables.
// INFERRA_AI_MODEL optionally overrides the model.
const MODEL = process.env.INFERRA_AI_MODEL || "claude-opus-5-5";

// Simple per-instance rate limit: enough to stop casual abuse of the key.
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > MAX_PER_WINDOW;
}

let countriesCache: CountryData[] | null = null;
async function loadCountries(): Promise<CountryData[]> {
  if (!countriesCache) {
    const raw = await readFile(path.join(process.cwd(), "public", "data", "countries.json"), "utf-8");
    countriesCache = JSON.parse(raw) as CountryData[];
  }
  return countriesCache;
}

function json(status: number, error: string) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(503, "The AI analyst isn't configured on this deployment yet.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isDev = process.env.NODE_ENV === "development";
  if (!user && !isDev) return json(401, "Sign in to use the AI analyst.");

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (rateLimited(user?.id ?? ip)) {
    return json(429, "You've hit the hourly limit for AI memos. Try again later.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, "Invalid request.");
  }
  const inputs = parseBriefInputs((body as { inputs?: unknown })?.inputs);
  if (!inputs) return json(400, "Invalid brief inputs.");

  const countries = await loadCountries();
  const result = generateBrief(inputs, countries);
  const prompt = buildMemoPrompt(inputs, result, countries);

  const client = new Anthropic();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const modelStream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 4000,
          system: MEMO_SYSTEM_PROMPT,
          output_config: { effort: "low" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          messages: [{ role: "user", content: prompt }],
        });

        for await (const event of modelStream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }

        const final = await modelStream.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(encoder.encode("\n\n_The AI analyst couldn't write a memo for this brief._"));
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("\n\n_The memo was cut short._"));
        }
      } catch (err) {
        console.error("AI memo failed", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
        controller.enqueue(encoder.encode("\n\n_The AI analyst is unavailable right now. Please try again in a minute._"));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
