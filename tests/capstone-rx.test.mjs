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

test("a sentence-form cream order extracts only the six stated values, including a decimal supply", () => {
  const fields = extractRx("Abreva 10% cream. Apply thin layer topically four times a day. Supply 4.75 g.");
  assert.deepEqual(fields, {
    medicine: "Abreva", strength: "10%", dose: "thin layer", route: "topically", frequency: "four times a day", quantity: "4.75 g",
  });
  const checked = verifyRx(fields, ["none reported"], ["none reported"]);
  assert.equal(checked.status, "review");
  assert.equal(checked.ruleVersion, "typed-rx-2026-11-29.4");
  assert.ok(checked.unchecked.some(message => message.includes("Daily dose and frequency")));
});

test("a written route survives singular and adverbial wording", () => {
  for (const route of ["topical", "topically"]) {
    const fields = extractRx(`Abreva 10% cream. Apply a thin layer ${route} once daily. Supply 3.25 g.`);
    assert.equal(fields.route, route);
    assert.deepEqual(verifyRx(fields, ["docosanol"], ["Abreva"]).findings.map(f => f.code), ["allergy:docosanol", "duplicate:docosanol"]);
  }
});

test("free text preserves decimals and leaves an unstated route for the reviewer", () => {
  const fields = extractRx("Samplebase 1.25% cream. Apply 0.75 g three times per day. Supply 6.25 grams.");
  assert.deepEqual(fields, {
    medicine: "Samplebase", strength: "1.25%", dose: "0.75 g", route: "", frequency: "three times per day", quantity: "6.25 grams",
  });
  assert.deepEqual(verifyRx(fields, [], []).findings.map(f => f.code), ["missing:route"]);
});

test("contradictory or ambiguous clauses leave affected fields unresolved", () => {
  const initial = "Samplebase 3% cream. Apply a thin layer topically five times daily.";
  const conflict = extractRx(initial + " Apply a thin layer topically twice daily. Supply 3 g. Supply 7.5 g.");
  assert.deepEqual(conflict, {
    medicine: "Samplebase", strength: "3%", dose: "a thin layer", route: "topically", frequency: "", quantity: "",
  });
  const ambiguous = extractRx(initial + " Apply according to whichever schedule is current. Supply 3 g. Supply two or three tubes.");
  assert.deepEqual([ambiguous.dose, ambiguous.route, ambiguous.frequency, ambiguous.quantity], ["", "", "", ""]);
});

test("number-bearing product aliases retain their separately stated strength", () => {
  const prescription = "Rx: Claritin Allergy 24hr 10 mg tablet\nTake 1 tablet by mouth daily.\nDispense 31 tablets.";
  const expected = { medicine: "Claritin Allergy 24hr", strength: "10 mg", dose: "1 tablet", route: "by mouth", frequency: "daily", quantity: "31 tablets" };
  const fields = extractRx(prescription);
  assert.deepEqual(fields, expected);
  assert.deepEqual(verifyRx(fields, ["loratadine"], ["Claritin"]).findings.map(f => f.code), ["allergy:loratadine", "duplicate:loratadine"]);

  // An unlisted numeral or a second strength cannot be silently absorbed into a name.
  for (const header of ["Claritin 10 mg 20 mg tablet", "Claritin Allergy 72 Hour 10 mg tablet", "Claritin Allergy 24 Hour tablet"]) {
    const extracted = extractRx(header);
    assert.equal(extracted.medicine, "");
    assert.equal(extracted.strength, "");
  }
});

test("a stated lip site can follow an explicit topical route", () => {
  const prescription = "1-docosanol 10% cream. Apply a thin layer topical on the upper lip once daily. Supply 6.15 g.";
  const fields = extractRx(prescription);
  assert.deepEqual(fields, { medicine: "1-docosanol", strength: "10%", dose: "a thin layer", route: "topical", frequency: "once daily", quantity: "6.15 g" });
  assert.deepEqual(verifyRx(fields, ["docosanol"], []).findings.map(f => f.code), ["allergy:docosanol"]);
});

test("unclear application site, omitted route and uncertain schedules require clarification", () => {
  for (const directions of [
    "Apply a thin layer to the lower lip once daily.",
    "Apply a thin layer topically to either the lip or another site once daily.",
    "Apply a thin layer topically on the lower lip at a frequency to be confirmed.",
  ]) {
    const fields = extractRx("Abreva 10% cream. " + directions + " Supply 4.35 g.");
    assert.equal(fields.route, "");
    assert.equal(verifyRx(fields, [], []).status, "incomplete");
  }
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
