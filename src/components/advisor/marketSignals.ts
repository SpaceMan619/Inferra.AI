import type { CountryData } from "@/types";

// The country dataset stores residency, GPU and cloud facts as evidence
// sentences, not short labels. These helpers turn those fields into the
// coarse levels the Advisor engine scores on, using the structured numbers
// where they exist and keyword reading of the sentences otherwise.

export type ResidencyLevel = "none" | "light" | "moderate" | "strict";
export type GpuLevel = "strong" | "some" | "minimal" | "none";
export type CloudLevel = "full" | "edge" | "early";

/** Parses "~150-180ms (via …)" or "~80ms" into a single millisecond figure (range midpoint). */
export function parseRttMs(raw: unknown): number | null {
  const text = String(raw ?? "");
  const match = text.match(/(\d+(?:\.\d+)?)\s*(?:[-–]\s*(\d+(?:\.\d+)?))?\s*ms/i);
  if (!match) return null;
  const low = parseFloat(match[1]);
  const high = match[2] ? parseFloat(match[2]) : low;
  if (isNaN(low) || isNaN(high)) return null;
  return (low + high) / 2;
}

export function residencyLevel(country: CountryData): ResidencyLevel {
  const t = String(country.data_residency_constraint ?? "").toLowerCase();
  if (!t) return "moderate";
  if (/no enacted|no functional|no data protection law/.test(t)) return "none";
  if (
    /strict|mandates? (data )?locali[sz]|mandates local|requires local|local storage|local processing|sovereign cloud|repatriation|must use local|preference for local hosting/.test(t)
  ) {
    return "strict";
  }
  if (/allows cross-border|no blanket|no hard locali[sz]ation|requires consent|limited enforcement/.test(t)) {
    return "light";
  }
  return "moderate";
}

export function gpuLevel(country: CountryData): GpuLevel {
  const t = String(country.ai_compute_availability ?? "").toLowerCase();
  const aiCapable = Number(country.dc_ai_capable ?? 0);
  const compute = country.scores?.compute ?? 0;
  if (/^strong|emerging-strong/.test(t) || (aiCapable >= 3 && compute >= 58)) return "strong";
  if (aiCapable === 0 || /^no local gpu/.test(t)) return "none";
  if (/^(minimal|very scarce|very limited)/.test(t)) return "minimal";
  if (aiCapable >= 2 || compute >= 50) return "some";
  return "minimal";
}

export function cloudLevel(country: CountryData): CloudLevel {
  const t = String(country.cloud_maturity ?? "").toLowerCase();
  if (/highest in africa|live cloud region|first full hyperscaler region/.test(t)) return "full";
  if (/very low|very early|nascent|collapsed|^early|no region|^developing/.test(t)) return "early";
  if (/edge|wavelength|local zone|transitional|accelerating/.test(t)) return "edge";
  return "early";
}

/** True when the country's main inference path runs through cloud regions or PoPs outside it. */
export function isCloudRouted(country: CountryData): boolean {
  const route = String(country.primary_inference_route ?? "").toLowerCase();
  return route.includes("tethered") || route.includes("edge") || route.includes("cloud");
}

export function isLocalRouted(country: CountryData): boolean {
  return String(country.primary_inference_route ?? "").toLowerCase().includes("local");
}
