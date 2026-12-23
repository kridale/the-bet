import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../", import.meta.url);

test("the SPCX contract terms are unchanged", async () => {
  const source = await readFile(new URL("src/lib/contract.ts", root), "utf8");
  const spcx = /export const SPCX = \{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
  const field = (name) => new RegExp(`^\\s*${name}: (.+),$`, "m").exec(spcx)?.[1];
  assert.equal(field("strike"), "150.68");
  assert.equal(field("referenceClose"), "143.5");
  assert.equal(field("referenceDate"), '"2026-11-18"');
  assert.equal(field("settlementDate"), '"2027-11-19"');
  assert.equal(field("stakes"), '"Loser pays dinner at Antoinetta"');
});

test("the NVDA vs NHY settlement is unchanged", async () => {
  const audit = JSON.parse(await readFile(new URL("data/nvda-nhy-settlement.json", root), "utf8"));
  assert.equal(audit.nvda.ticker, "NVDA");
  assert.equal(audit.nhy.ticker, "NHY");
  assert.equal(audit.nvda.settlement.date, "2026-11-20");
  assert.equal(audit.nhy.settlement.date, "2026-11-20");
  assert.equal(audit.settlementRule.sessionUsed, "2026-11-20");
  assert.equal(audit.result.winner, "G-WAGON");
  assert.equal(audit.result.loser, "THE CLAW");
  assert.equal(audit.result.marginPercentagePoints, 24.9122743006);
});

test("the hero artwork is present and light enough for a phone", async () => {
  for (const name of ["booster-mobile.webp", "booster-desktop.webp", "booster-og.jpg"]) {
    const { size } = await stat(new URL(`public/images/${name}`, root));
    assert.ok(size > 0 && size < 250 * 1024, `${name} is ${size} bytes`);
  }
});

test("no logo or reference image ships in public/", async () => {
  const files = await readdir(new URL("public/", root), { recursive: true });
  const forbidden = files.filter((file) => /space[-_ ]?x|logo|reference|(^|[-_/])ref[-_.]/i.test(file));
  assert.deepEqual(forbidden, []);
});
