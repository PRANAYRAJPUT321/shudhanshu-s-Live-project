// Reference values generated with SciPy (stats.f_oneway, kruskal, ttest_ind(equal_var=False), t.interval, linregress).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { kruskalWallis, meanCI, ols, oneWayAnova, welchT } from "../lib/stats.ts";

const cases = JSON.parse(fs.readFileSync(new URL("./fixtures/scipy_reference.json", import.meta.url), "utf8"));
const close = (a: number, b: number, name: string) => assert.ok(Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b)), `${name}: ${a} vs SciPy ${b}`);

test("statistics match SciPy", () => {
  for (const [i, c] of cases.entries()) {
    const an = oneWayAnova(c.groups)!, kw = kruskalWallis(c.groups)!, t = welchT(c.groups[0], c.groups[1])!, ci = meanCI(c.groups[0])!, o = ols(c.x, c.y)!;
    close(an.statistic, c.F, `F${i}`); close(an.p, c.pF, `pF${i}`);
    close(kw.statistic, c.H, `H${i}`); close(kw.p, c.pH, `pH${i}`);
    close(t.t, c.t, `t${i}`); close(t.p, c.pt, `pt${i}`);
    close(ci[0], c.ci[0], `ciL${i}`); close(ci[1], c.ci[1], `ciU${i}`);
    close(o.alpha, c.a, `alpha${i}`); close(o.beta, c.b, `beta${i}`); close(o.r2, c.r2, `r2${i}`);
  }
});
