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
const imports = { "./pathways": pathways, "./rx": rx, "../pharmacy/validation": validation };
const { updateWorksheet } = await import(compiled("../lib/capstone/review.ts", imports));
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
    "data:text/javascript,export const isPathwayInput=()=>true,evaluatePathway=()=>({status:'options',reason:'x',options:['x'],sources:[],ruleVersion:'missing-source-test'})";
  const mod = await import(compiled("../lib/capstone/review.ts", { ...imports, "./pathways": absent }));
  const cmd = { kind: "assessment", id: randomUUID(), operation: "edit", input, version: 0 };
  const draft = mod.updateWorksheet(null, cmd, null);
  assert.throws(
    () => mod.updateWorksheet(draft, { ...cmd, operation: "check", version: 1 }, null),
    /reference is unavailable/,
  );
  assert.equal(draft.revisions[0].check, undefined);
});
