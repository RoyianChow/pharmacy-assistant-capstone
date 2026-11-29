import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const [lock, output] = process.argv.slice(2);
assert.match(lock || "", /^[0-9a-f]{40}$/, "Pass the full fixture-and-scorer commit, then a new report path.");
assert.ok(output, "Specify a new JSON report path.");
const root = fileURLToPath(new URL("../", import.meta.url));
const hash = text => createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
function read(revision, path) {
  return execFileSync("git", ["show", revision + ":" + path], { cwd: root, encoding: "utf8" });
}
const scorer = "scripts/score-prescription-followup.mjs";
assert.equal(hash(read(lock, scorer)), hash(readFileSync(fileURLToPath(import.meta.url), "utf8")));
const dataset = read(lock, "data/followup/prescriptions.json");
const { prescriptions } = JSON.parse(dataset);
const fields = ["medicine", "strength", "dose", "route", "frequency", "quantity"];
const normalize = text => String(text).trim().toLowerCase().replace(/\s+/g, " ");
assert.equal(new Set(prescriptions.map(row => row.id)).size, 20);
assert.equal(prescriptions.length, 20);
for (const [group, count] of [["seeded",12],["clear",4],["unsupported",4]]) {
  assert.equal(prescriptions.filter(row => row.expected.group === group).length, count);
}
const references = JSON.parse(read(lock, "data/capstone/references.json")).sources;
for (const row of prescriptions) {
  assert.deepEqual(Object.keys(row.expected.fields).sort(), [...fields].sort());
  assert.ok(fields.every(field => typeof row.expected.fields[field] === "string"));
  assert.ok(row.sources.every(id => references[id]));
  assert.equal(new Set(row.expected.issues).size, row.expected.issues.length);
}
const versions = {
  original: "716f82a1d5ce286083bc672af7a062eb835042f2",
  corrected: "4f44aad9659476b6d1737c9732bd4a6fa3988578",
};
const runs = {};
for (const [name, commit] of Object.entries(versions)) {
  const source = read(commit, "lib/capstone/rx.ts");
  const { outputText } = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}});
  const { extractRx, verifyRx, RX_RULE_VERSION } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
  const cases = prescriptions.map(({id, input, expected, sources}) => {
    const extracted = extractRx(input.text);
    const checked = verifyRx(extracted, input.allergies, input.medications);
    const raised = [...new Set(checked.findings.map(finding => finding.code))];
    const fieldErrors = fields.filter(f => normalize(extracted[f]) !== normalize(expected.fields[f]))
      .map(field => ({ field, expected: expected.fields[field], extracted: extracted[field] }));
    return { id, group: expected.group, fieldErrors, expectedStatus: expected.status, status: checked.status,
      manual: checked.status === "unsupported" && checked.unchecked.length > 0,
      trueAlerts: raised.filter(code => expected.issues.includes(code)),
      falseAlerts: raised.filter(code => !expected.issues.includes(code)), missed: expected.issues.filter(code => !raised.includes(code)),
      expectedSourceIds: sources, findingSources: checked.findings.map(({code, source}) => ({code, source})) };
  });
  const sum = list => list.reduce((total, n) => total + n, 0);
  const tp = sum(cases.map(c => c.trueAlerts.length)), fp = sum(cases.map(c => c.falseAlerts.length)), fn = sum(cases.map(c => c.missed.length));
  const summary = { correctFields: 120 - sum(cases.map(c => c.fieldErrors.length)), totalFields: 120,
    correctStatuses: cases.filter(c => c.status === c.expectedStatus).length, totalOrders: 20,
    tp, fp, fn, recall: tp + fn ? tp/(tp+fn) : null, precision: tp + fp ? tp/(tp+fp) : null,
    unsupportedHandled: cases.filter(c => c.group === "unsupported" && c.manual).length, totalUnsupported: 4 };
  runs[name] = { commit, ruleVersion: RX_RULE_VERSION, engineHash: hash(source), summary, cases };
}
const report = { fixtureAndScorerCommit: lock, measuredAt: new Date().toISOString(), node: process.version, typescript: ts.version,
  fixtureHash: hash(dataset), scorerHash: hash(read(lock, scorer)), runs };
writeFileSync(output, JSON.stringify(report, null, 2) + "\n", {flag: "wx"});
for (const [name, run] of Object.entries(runs)) console.log(name, run.summary);
