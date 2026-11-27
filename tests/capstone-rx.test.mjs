import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../lib/capstone/rx.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { extractRx, verifyRx, isRxInput } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const original = "Rx: Claritin Allergy 10 mg tablet\nTake 1 tablet once daily.\nDispense 14 tablets";

test("typed entry preserves a missing route from directions and conflicting labelled fields", () => {
  const fields = extractRx(original);
  assert.deepEqual(fields, { medicine: "Claritin Allergy", strength: "10 mg", dose: "1 tablet", route: "", frequency: "once daily", quantity: "14 tablets" });
  assert.equal(extractRx("Route: nasal; Route: oral").route, "");
  assert.equal(extractRx("Route: unknown").route, "");
  assert.equal(verifyRx(fields, [], []).status, "incomplete");
});

test("review reports both recorded ingredient matches and one interpretable label discrepancy", () => {
  const fields = { ...extractRx(original), route: "oral", frequency: "twice daily" };
  const result = verifyRx(fields, ["loratadine"], ["Claritin Allergy 10 mg tablet"]);
  assert.deepEqual(result.findings.map(f => f.code), ["allergy:loratadine", "duplicate:loratadine", "dose:loratadine"]);
  assert.ok(result.findings.every(f => result.references.some(ref => ref.url === f.source)));
  assert.ok(result.unchecked.some(s => s.includes("Interactions")));
  const changed = verifyRx({ ...fields, frequency: "as required" }, [], []);
  assert.ok(changed.unchecked.some(s => s.includes("could not interpret")));
});

test("combination products and unsupported generic strengths cannot inherit a single-product review", () => {
  const fields = { ...extractRx(original), route: "oral" };
  for (const medicine of ["Reactine Complete Sinus + Allergy", "loratadine with pseudoephedrine", "loratadine syrup"]) {
    assert.equal(verifyRx({ ...fields, medicine }, [], []).status, "unsupported");
  }
  assert.equal(verifyRx({ ...fields, medicine: "loratadine", strength: "5 mg" }, [], []).status, "unsupported");
  assert.deepEqual(verifyRx({ ...fields, strength: "5 mg" }, [], []).findings.map(f => f.code), ["strength:mismatch"]);
});

test("invalid and oversized worksheet inputs are rejected before persistence", () => {
  const input = { original, fields: extractRx(original), allergies: [], medications: [] };
  assert.equal(isRxInput(input), true);
  for (const malformed of [null, { ...input, fields: [] }, { ...input, original: " " }, { ...input, medications: Array(21).fill("not reported") }, { ...input, allergies: [null] }]) {
    assert.equal(isRxInput(malformed), false);
  }
});
