import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const code = readFileSync(new URL("../lib/capstone/rx.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(code, {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}
});
const { extractRx, verifyRx } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

// Original, independently authored post-freeze fictional examples. These are acceptance checks
// for explicit order text, separate from the reserved evaluation and its frozen scoring rules.
const cases = [
  {
    name: "external preparation with a recorded ingredient allergy",
    original: "Abreva 10% cream. Apply a small amount topically twice daily. Dispense 3 g.",
    fields: ["Abreva","10%","a small amount","topical","twice daily","3 g"],
    allergies:["docosanol"], medications:[], status:"flagged", issues:["allergy:docosanol"]
  },
  {
    name: "complete tablet order",
    original: "Reactine 5 mg tablet. Take 1 tablet by mouth once daily. Dispense 17 tablets.",
    fields:["Reactine","5 mg","1 tablet","by mouth","once daily","17 tablets"],
    allergies:[], medications:[], status:"review", issues:[]
  },
  {
    name: "oral dosage form without a route in the directions",
    original: "Claritin Allergy 10 mg tablet. Take 1 tablet once daily. Dispense 19 tablets.",
    fields:["Claritin Allergy","10 mg","1 tablet","","once daily","19 tablets"],
    allergies:[], medications:[], status:"incomplete", issues:["missing:route"]
  },
  {
    name: "unsupported product requiring manual review",
    original: "Practice Tablet X 3 mg. Take 1 tablet by mouth once daily. Dispense 11 tablets.",
    fields:["Practice Tablet X","3 mg","1 tablet","by mouth","once daily","11 tablets"],
    allergies:[], medications:[], status:"unsupported", issues:[]
  }
];
const keys = ["medicine","strength","dose","route","frequency","quantity"];
function comparable(field,value) {
  const text=value.trim().toLowerCase().replace(/\s+/g, " ");
  if (field === "route") {
    if (text === "topically") return "topical";
    if (text === "oral" || text === "orally") return "by mouth";
  }
  if (field === "dose") return text.replace(/^a (small amount)$/, "$1");
  return text;
}

for (const entry of cases) {
  test("independent prose sample: " + entry.name, () => {
    const fields=extractRx(entry.original);
    const findings=verifyRx(fields,entry.allergies,entry.medications);
    const differences=[];
    for (const [i,k] of keys.entries()) {
      if (comparable(k,fields[k]) !== comparable(k,entry.fields[i])) differences.push({field:k,actual:fields[k],expected:entry.fields[i]});
    }
    assert.deepEqual({
      differences, status:findings.status, issues:findings.findings.map(f=>f.code).sort(),
      includesManualLimits:findings.unchecked.length>0
    }, {differences:[],status:entry.status,issues:entry.issues,includesManualLimits:true});
  });
}
