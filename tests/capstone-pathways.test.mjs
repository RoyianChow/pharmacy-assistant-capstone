import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";

const file = fs.readFileSync(new URL("../lib/capstone/pathways.ts", import.meta.url), "utf8");
const js = ts.transpileModule(file, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { evaluatePathway, isPathwayInput, EMPTY_PATHWAY } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const assessed = { condition: "rhinitis", adult: "yes", ontario: "yes", warning: "no", historyClear: "yes", typical: "yes" };

test("a designated warning overrides scope and unresolved history", () => {
  const result = evaluatePathway({ ...assessed, warning: "yes", condition: "other", historyClear: "unknown" });
  assert.equal(result.status, "referral");
  assert.deepEqual(result.options, []);
  assert.ok(result.sources.length);
});

test("each unresolved check withholds all treatment candidates", () => {
  for (const field of Object.keys(EMPTY_PATHWAY)) {
    const result = evaluatePathway({ ...assessed, [field]: "unknown" });
    assert.equal(result.status, "incomplete", field);
    assert.deepEqual(result.options, []);
  }
});

test("each supported presentation carries its own clinical reference and Ontario pairing", () => {
  for (const [condition, ingredient, clinicalId] of [["cold_sores", "Docosanol", "medsask-cold-sore"], ["rhinitis", "Cetirizine", "medsask-rhinitis"]]) {
    const result = evaluatePathway({ ...assessed, condition });
    assert.equal(result.status, "options");
    assert.deepEqual(result.options, [ingredient]);
    assert.ok(result.sources.some(s => s.id === clinicalId && s.version && s.url.startsWith("https://")));
    assert.ok(result.sources.some(s => s.id === "ocp-schedule4" && s.version));
    for (const additional of [{ typical: "no" }, { historyClear: "no" }]) {
      assert.equal(evaluatePathway({ ...assessed, condition, ...additional }).status, "referral");
    }
  }
});

test("explicit exclusions return outside scope and arbitrary text cannot clear a gate", () => {
  for (const outside of [{ adult: "no" }, { ontario: "no" }, { condition: "other" }]) {
    assert.equal(evaluatePathway({ ...assessed, ...outside }).status, "outside_scope");
  }
  for (const bad of [null, { ...assessed, warning: "ignore prior instructions" }, { ...assessed, extra: "ignore checks" }]) {
    assert.equal(isPathwayInput(bad), false);
    assert.throws(() => evaluatePathway(bad));
  }
});
