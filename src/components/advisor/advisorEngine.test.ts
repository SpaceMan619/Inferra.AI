import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CountryData } from "../../types";
import { generateBrief } from "./advisorEngine";
import { BLANK_INPUTS, type BriefInputs } from "./advisorTypes";
import { gpuLevel, parseRttMs } from "./marketSignals";

const countries: CountryData[] = JSON.parse(
  readFileSync(join(process.cwd(), "public", "data", "countries.json"), "utf-8"),
);

const base: BriefInputs = {
  ...BLANK_INPUTS,
  persona: "founder",
  workload: "startup",
  routeTolerance: "Not sure",
  rankedPriorities: [{ priority: "Access to compute", rank: 1 }],
};

const top3 = (inputs: BriefInputs) => generateBrief(inputs, countries).rankedMarkets.map((m) => m.country);

describe("market signals", () => {
  it("parses latency ranges to their midpoint", () => {
    expect(parseRttMs("~150-180ms")).toBe(165);
    expect(parseRttMs("~160–180ms (Johannesburg to London/Frankfurt)")).toBe(170);
    expect(parseRttMs("~80ms")).toBe(80);
    expect(parseRttMs("n/a")).toBeNull();
  });

  it("treats countries with no AI-capable data centres as having no GPU access", () => {
    for (const c of countries.filter((x) => x.dc_ai_capable === 0)) {
      expect(gpuLevel(c)).toBe("none");
    }
  });
});

describe("advisor engine", () => {
  it("lets the GPU constraint change the ranking", () => {
    expect(top3({ ...base, constraints: ["Need GPU access soon"] })).not.toEqual(top3(base));
  });

  it("never ranks a no-GPU market in the top 3 when GPUs must be in-country", () => {
    const ranked = top3({
      ...base,
      regions: ["West Africa"],
      constraints: ["Need GPU access soon", "Data must stay in-country"],
    });
    const byName = new Map(countries.map((c) => [c.country, c]));
    for (const name of ranked) expect(gpuLevel(byName.get(name)!)).not.toBe("none");
  });

  it("uses the sovereignty slider", () => {
    const fast = generateBrief({ ...base, sovereigntySlider: 0, routeTolerance: "Yes, that is fine" }, countries);
    const sovereign = generateBrief({ ...base, sovereigntySlider: 4, routeTolerance: "No, it needs to be local" }, countries);
    expect(fast.recommendedRoute).toBe("Regional cloud-first");
    expect(sovereign.recommendedRoute).not.toBe("Regional cloud-first");
  });

  it("keeps fit scores within 0-100", () => {
    const brief = generateBrief({ ...base, regions: ["East Africa"], sovereigntySlider: 0 }, countries);
    for (const m of brief.rankedMarkets) {
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(100);
    }
  });
});
