import { describe, expect, it } from "vitest";
import { computeStats, formatStatsTable, transpile } from "../src/index.js";

describe("Tokir BPE Token Stats", () => {
  it("demonstrates >35% BPE token reduction on the canonical example", () => {
    const tokir = `#User
  id:n
  name:s
  email:s?

@getUser(id:n):User
  u = ~db.find(id) ! ^"NotFound"
  <u
`;
    const ts = transpile(tokir);
    const stats = computeStats(tokir, ts, "canonical");

    expect(stats.tokirTokensO200k).toBeLessThan(stats.tsTokensO200k);
    expect(stats.tokenSavingsO200kPct).toBeGreaterThan(35);
    expect(stats.tokenSavingsCl100kPct).toBeGreaterThan(35);

    const table = formatStatsTable(stats);
    expect(table).toContain("o200k_base");
    expect(table).toContain("canonical");
  });
});
