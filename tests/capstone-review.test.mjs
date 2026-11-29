import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import ts from "typescript";

function compiled(path, imports = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  let code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [key, value] of Object.entries(imports))
    code = code.replaceAll(JSON.stringify(key), JSON.stringify(value));
  return "data:text/javascript;base64," + Buffer.from(code).toString("base64");
}
const pathways = compiled("../lib/capstone/pathways.ts");
const rx = compiled("../lib/capstone/rx.ts");
const validation = "data:text/javascript,export class PharmacyError extends Error {}";
const draft = compiled("../lib/capstone/draft.ts", { "./rx": rx });
const imports = { "./pathways": pathways, "./rx": rx, "./draft": draft, "./review-types": compiled("../lib/capstone/review-types.ts"), "../pharmacy/validation": validation };
const { updateWorksheet, prescriptionDraftFor, requireCurrentDraftSource } = await import(compiled("../lib/capstone/review.ts", imports));
const input = {
  condition: "rhinitis",
  adult: "yes",
  ontario: "yes",
  warning: "no",
  typical: "yes",
  historyClear: "yes",
};

test("decision must match the saved check, and previous findings and decisions survive a revision", () => {
  const cmd = { id: randomUUID(), kind: "assessment", version: 0, operation: "check", input };
  const first = updateWorksheet(null, cmd, null);
  const decide = {
    ...cmd,
    version: 1,
    operation: "decision",
    action: "refer",
    reviewer: "A",
    rationale: "Follow up requested",
    followUp: "Contact clinician",
  };
  assert.throws(
    () => updateWorksheet(first, { ...decide, input: { ...input, warning: "yes" } }, null),
    /Check this revision/,
  );
  const decided = updateWorksheet(first, decide, "staff identity");
  const edit = { ...cmd, version: 2, operation: "edit", input: { ...input, warning: "yes" } };
  const stale = updateWorksheet(decided, edit, null);
  assert.equal(stale.revisions[1].check, undefined);
  assert.throws(
    () => updateWorksheet(stale, { ...decide, input: edit.input, version: 3 }, null),
    /Check this revision/,
  );
  const fresh = updateWorksheet(stale, { ...edit, version: 3, operation: "check" }, null);
  assert.equal(fresh.revisions[1].check.status, "referral");
  assert.equal(fresh.revisions[0].check.status, "options");
  assert.equal(fresh.revisions[0].decision.reviewer, "staff identity");
  assert.equal(first.revisions[0].decision, undefined);
  assert.throws(() => updateWorksheet(fresh, decide, null), /newer version/);
});
test("failed source lookup cannot stamp a draft as checked", async () => {
  const absent =
    "data:text/javascript,export const PATHWAY_RULE_VERSION='missing-source-test',isPathwayInput=()=>true,evaluatePathway=()=>({status:'options',reason:'x',options:['x'],sources:[],ruleVersion:'missing-source-test'})";
  const mod = await import(compiled("../lib/capstone/review.ts", { ...imports, "./pathways": absent }));
  const cmd = { kind: "assessment", id: randomUUID(), operation: "edit", input, version: 0 };
  const draft = mod.updateWorksheet(null, cmd, null);
  assert.throws(
    () => mod.updateWorksheet(draft, { ...cmd, operation: "check", version: 1 }, null),
    /reference is unavailable/,
  );
  assert.equal(draft.revisions[0].check, undefined);
});

const decisionDetails = { reviewer: "Demo staff", rationale: "Reviewed the fictional case.", followUp: "Return for simulated review." };
function save(record, values) {
  return updateWorksheet(record, {
    id: record.id, kind: record.kind, input: record.revisions.at(-1).input, version: record.version, ...values,
  }, null);
}
function assess(observations = input) {
  return updateWorksheet(null, { id: randomUUID(), sourceCaseId: randomUUID(), kind: "assessment", version: 0, operation: "check", input: observations }, null);
}

test("only eligible assessed inputs can create a linked unverified prescription draft", () => {
  const ready = assess();
  const decision = { ...decisionDetails, operation: "decision", action: "create simulated prescription draft" };
  const parent = save(ready, decision);
  const child = prescriptionDraftFor(parent);
  assert.equal(child.sourceCaseId, parent.sourceCaseId);
  assert.equal(child.sourceAssessment.id, parent.id);
  assert.equal(child.sourceAssessment.revision, 1);
  assert.equal(child.sourceAssessment.ingredient, "Cetirizine");
  assert.equal(child.id, parent.revisions[0].decision.draftId);
  assert.deepEqual(child.revisions[0].input.fields, { medicine:"Cetirizine", strength:"", dose:"", route:"", frequency:"", quantity:"" });
  assert.equal(child.revisions[0].check, undefined);
  assert.throws(() => save(child, { ...decisionDetails, operation:"decision", action:"finish simulated review" }), /Check this revision/);
  const changed = save(parent, { operation:"check", input:{...input, warning:"yes"} });
  assert.doesNotThrow(() => requireCurrentDraftSource(child, parent));
  assert.throws(() => requireCurrentDraftSource(child, changed), /source assessment has changed/);
  for (const variations of [{ warning:"yes" }, { adult:"unknown" }, { condition:"other" }])
    assert.throws(() => save(assess({...input, ...variations}), decision), /decision available/);
  const noRx = save(ready, {...decision, action:"no prescription"});
  assert.equal(noRx.revisions[0].decision.draftId, undefined);
});

test("incomplete checks cannot finish and linked prescriptions must match the assessed option", () => {
  const parent = save(assess(), {...decisionDetails,operation:"decision",action:"create simulated prescription draft"});
  const child = prescriptionDraftFor(parent);
  const original = child.revisions[0].input;
  const submitted = {...original, fields:{...original.fields, strength:"5 mg", dose:"1 tablet", route:"oral", frequency:"daily", quantity:"8 tablets"}};
  const profiles = { allergies:["None reported"], medications:["None reported"] };
  const finish = {...decisionDetails,operation:"decision",action:"finish simulated review"};
  const pending = save(child, {operation:"check",input:submitted});
  assert.equal(pending.revisions.at(-1).check.status, "incomplete");
  assert.throws(() => save(pending,finish), /decision available/);
  assert.doesNotThrow(() => save(pending,{...finish,action:"request clarification"}));
  const wrong = save(child, {operation:"check",input:{...submitted,...profiles,fields:{...submitted.fields,medicine:"Claritin",strength:"10 mg"}}});
  assert.equal(wrong.revisions.at(-1).check.status, "incomplete");
  assert.throws(() => save(wrong,finish), /decision available/);
  const correct = save(child, {operation:"check",input:{...submitted,...profiles,fields:{...submitted.fields,medicine:"Reactine"}}});
  assert.equal(correct.revisions.at(-1).check.status, "review");
  assert.doesNotThrow(() => save(correct,finish));
});

test("a rule change blocks a decision and rechecks identical inputs in a new revision", () => {
  const previous = assess();
  previous.revisions[0].check.version = "assessment-older-rule";
  const oldRevision = structuredClone(previous.revisions[0]);
  assert.throws(() => save(previous,{...decisionDetails,operation:"decision",action:"no prescription"}), /Check this revision/);
  const refreshed = save(previous, {operation:"check"});
  assert.deepEqual(refreshed.revisions[0],oldRevision);
  assert.equal(refreshed.revisions.length,2);
  assert.deepEqual(refreshed.revisions[1].input,oldRevision.input);
  assert.notEqual(refreshed.revisions[1].check.version,oldRevision.check.version);
  assert.doesNotThrow(() => save(refreshed,{...decisionDetails,operation:"decision",action:"no prescription"}));
});

test("SQLite links decisions and drafts atomically, and protects their lineage", async () => {
  const { PharmacyStore } = await import(compiled("../lib/pharmacy/store.ts", {
    "server-only": "data:text/javascript,export {}", "./validation": validation,
  }));
  const store = new PharmacyStore(":memory:");
  try {
    const checked = assess();
    delete checked.sourceCaseId;
    assert.equal(store.saveWorksheet(checked,0), true);
    const parent = save(checked,{...decisionDetails,operation:"decision",action:"create simulated prescription draft"});
    const child = prescriptionDraftFor(parent);
    assert.throws(() => store.saveWorksheetWithDraft(parent,checked.version,{...child,id:parent.id}));
    assert.deepEqual(store.readWorksheet(parent.id),checked);
    assert.equal(store.saveWorksheetWithDraft(parent,checked.version,child),true);
    assert.equal(store.saveWorksheetWithDraft(parent,checked.version,child),false);
    assert.deepEqual(store.readWorksheet(child.id),child);
    assert.equal(store.deleteWorksheet(parent.id,parent.version),false);
    const updated = save(parent,{operation:"edit",input:{...input,warning:"yes"}});
    assert.equal(store.saveWorksheet(updated,parent.version),true);
    assert.equal(store.saveDraftDecision({...child,version:2},child.version,parent),false);
    assert.equal(store.deleteWorksheet(child.id,child.version),true);
    assert.equal(store.deleteWorksheet(parent.id,updated.version),true);
  } finally { store.close(); }
});
