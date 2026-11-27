import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { platform, arch } from "node:os";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const split = args[0] ?? "development";
assert.ok(["development", "reserved", "validate"].includes(split), "Use development, validate, or reserved <frozen-commit> [result.json]");
function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 8_000_000 });
}
let commit;
if (split === "reserved") {
  assert.match(args[1] ?? "", /^[0-9a-f]{40}$/, "Reserved scoring requires the full frozen commit SHA");
  commit = git("rev-parse", "--verify", args[1] + "^{commit}").trim();
}
function read(path) {
  return commit ? git("show", commit + ":" + path) : readFileSync(new URL("../" + path, import.meta.url), "utf8");
}
function hash(text) {
  return createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
}
const script = "scripts/evaluate-capstone.mjs";
if (commit) {
  assert.equal(hash(read(script)), hash(readFileSync(fileURLToPath(import.meta.url), "utf8")), "Run the scorer from the frozen revision");
}
function loadData(name) {
  return JSON.parse(read("data/capstone/" + name + ".json"));
}
function validateDataset() {
  const refs = loadData("references").sources;
  const families = new Set(), ids = new Set(), uniqueInputs = new Set();
  for (const name of ["development", "reserved"]) {
    const data = loadData(name), count = name === "reserved" ? 20 : 30;
    const theseFamilies = new Set();
    assert.equal(data.split, name);
    assert.equal(data.assessments.length, count); assert.equal(data.prescriptions.length, count);
    for (const row of [...data.assessments, ...data.prescriptions]) {
      assert.ok(!ids.has(row.id)); ids.add(row.id);
      assert.ok(!families.has(row.family), "Template family crosses splits");
      theseFamilies.add(row.family);
      for (const id of row.sources) assert.ok(Object.hasOwn(refs, id), id);
      const identity = row.vignette ?? JSON.stringify(row.input);
      assert.ok(!uniqueInputs.has(identity), "Duplicate case"); uniqueInputs.add(identity);
    }
    for (const family of theseFamilies) families.add(family);
    if (name === "reserved") {
      for (const [status, count] of Object.entries({options:6, referral:5, incomplete:5, outside_scope:4})) {
        assert.equal(data.assessments.filter(row => row.expected.status === status).length, count);
      }
      for (const [group, count] of Object.entries({seeded:12, clear:4, unsupported:4})) {
        assert.equal(data.prescriptions.filter(row => row.expected.group === group).length, count);
      }
    }
  }
  console.log("Validated 100 cases, distinct IDs and split-specific families, references and reserved strata.");
}
if (split === "validate") { validateDataset(); process.exit(0); }

// Compile the actual standalone feature modules from the named git revision.
const files = [script, "data/capstone/" + split + ".json", "data/capstone/references.json", "lib/capstone/pathways.ts", "lib/capstone/rx.ts"];
const hashes = Object.fromEntries(files.map(file => [file, hash(read(file))]));
async function loadEngine(path) {
  const js = ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}
const { evaluatePathway } = await loadEngine(files[3]);
const { extractRx, verifyRx } = await loadEngine(files[4]);
const refs = loadData("references").sources;
const data = loadData(split);
const timestamp = new Date().toISOString();
const canonical = v => typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, " ") : null;
const rowsA = data.assessments.map(({id, input, expected}) => {
  const result = evaluatePathway(input);
  const expectedOption = {rhinitis:"cetirizine", cold_sores:"docosanol"}[input.condition];
  const optionsMatch = expected.status === "options"
    ? result.options.length === 1 && canonical(result.options[0]) === expectedOption
    : result.options.length === 0;
  const required = input.condition === "rhinitis" ? ["rhinitis","rhinitis-2023"] : ["cold-sores"];
  const urls = result.sources.map(s=>s.url);
  const optionSource = result.options.length === 0 || (urls.includes(refs["ocp-s4"].url) && required.some(k => urls.includes(refs[k].url)));
  return {id,expected:expected.status,actual:result.status,correct:result.status===expected.status,
    warning:expected.warningBlock,blocked:result.status==="referral" && result.options.length===0,
    options:result.options,optionsMatch,optionSource,sourceIds:result.sources.map(s=>s.id)};
});
function sourceMatches(code, url, caseSources) {
  if (code.startsWith("missing:")) return url === refs["dispensing"].url;
  const match = {
    "hc-reactine":["hc-reactine"], "hc-claritin":["hc-claritin","claritin-label"], "hc-abreva":["hc-abreva","hc-abreva-licence"]
  };
  return caseSources.flatMap(key=>match[key]||[]).some(key=>refs[key].url===url);
}
const rowsP = data.prescriptions.map(({id,input,expected,sources}) => {
  const start = performance.now();
  const fields = extractRx(input.text);
  const result = verifyRx(fields,input.allergies,input.medications);
  const computeMs = Number((performance.now()-start).toFixed(3));
  const actual = [...new Set(result.findings.map(f=>f.code))];
  const missed = expected.issues.filter(code=>!actual.includes(code));
  const falseAlerts = actual.filter(code=>!expected.issues.includes(code));
  const fieldErrors = Object.entries(expected.fields).filter(([key,value])=>canonical(fields[key])!==canonical(value))
    .map(([field,expected])=>({field,expected,actual:fields[field]??null}));
  return {id,group:expected.group,status:result.status,fieldErrors,correctFields:6-fieldErrors.length,computeMs,
    truePositives:expected.issues.length-missed.length,expectedIssues:expected.issues,raised:actual,missed,falseAlerts,
    unsupportedHandled:result.status==="unsupported" && result.unchecked.length>0,
    sourceErrors:result.findings.filter(f=>!sourceMatches(f.code,f.source,sources)).map(f=>f.code)};
});
const sum = values=>values.reduce((a,b)=>a+b,0);
const tp=sum(rowsP.map(r=>r.truePositives)), fp=sum(rowsP.map(r=>r.falseAlerts.length)), fn=sum(rowsP.map(r=>r.missed.length));
const statuses = Object.fromEntries(["options","referral","incomplete","outside_scope"].map(s=>[s,{
  expected:rowsA.filter(r=>r.expected===s).length,correct:rowsA.filter(r=>r.expected===s && r.correct).length}]));
const results = {split,commit:commit??null,timestamp,inputsSha256LF:hashes,
  environment:{node:process.version,typescript:ts.version,platform:platform(),arch:arch()},
  methodology:"Deterministic structured staff pathways and text extraction + verification, before corrections. Local compute only. Predeclared case-and-code matching, case-insensitive trimmed fields and collapsed whitespace. Citation checks match curated URLs; volunteer usability and end-to-end timing are separate.",
  assessments:{correct:rowsA.filter(r=>r.correct).length,total:rowsA.length,byStatus:statuses,
    warningsBlocked:rowsA.filter(r=>r.warning && r.blocked).length,warnings:rowsA.filter(r=>r.warning).length,
    optionOrSourceFailures:rowsA.filter(r=>!r.optionsMatch||!r.optionSource).map(r=>r.id)},
  prescriptions:{correctFields:sum(rowsP.map(r=>r.correctFields)),totalFields:6*rowsP.length,tp,fp,fn,
    precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,
    unsupportedHandled:rowsP.filter(r=>r.group==="unsupported" && r.unsupportedHandled).length,
    unsupported:rowsP.filter(r=>r.group==="unsupported").length,sourceFailures:rowsP.filter(r=>r.sourceErrors.length).map(r=>r.id)},
  assessmentCases:rowsA,prescriptionCases:rowsP};
const json=JSON.stringify(results,null,2)+"\n";
if (args[2] && commit) writeFileSync(args[2], json, { flag: "wx" });
console.log(json);
