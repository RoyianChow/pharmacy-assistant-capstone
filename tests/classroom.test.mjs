import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// Match the repository's TS fixture compiler, exercising the actual classroom
// modules without a server, browser database, account, or external provider.
function compile(path, replacements = {}) {
  let code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [from, to] of Object.entries(replacements)) {
    code = code.replaceAll(`"${from}"`, `"${to}"`);
  }
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
}

const zod = import.meta.resolve("zod");
const contracts = compile("../lib/classroom/contracts.ts", { zod });
const scope = compile("../lib/classroom/ontario-scope.ts");
const agents = compile("../lib/classroom/demo-agents.ts", { "./contracts": contracts, "./ontario-scope": scope });
const caseContracts = compile("../lib/classroom/case-contracts.ts", { zod, "./contracts": contracts });
const records = compile("../lib/classroom/case-records.ts", { "./case-contracts": caseContracts, "./demo-agents": agents });
const { runIntakeAgent, runAssessmentAgent, SYNTHETIC_RHINITIS_ANSWERS } = await import(agents);
const { createCaseRecord, caseInputIdentity, summarizeCase } = await import(records);

test("classroom intake keeps unknown allergies unresolved until corrected", () => {
  assert.equal(runIntakeAgent({}).nextQuestion.id, "complaint");
  const uncertain = { ...SYNTHETIC_RHINITIS_ANSWERS, allergies: "Unknown" };
  assert.equal(runIntakeAgent(uncertain).complete, true);
  const incomplete = runAssessmentAgent(uncertain);
  assert.equal(incomplete.status, "more-information");
  assert.ok(incomplete.missingInformation.includes("allergies: reported as unknown"));
  assert.equal(incomplete.probability, null);

  const corrected = runAssessmentAgent({ ...uncertain, allergies: "None" });
  assert.equal(corrected.status, "review-ready");
  assert.equal(corrected.scope.status, "listed");
  assert.match(corrected.scope.sourceUrl, /^https:\/\/ocpinfo\.com\//);
  assert.equal(corrected.probability, null);
  assert.deepEqual(corrected.treatmentOptions, []);
});

test("a corrected classroom transcript becomes the saved draft without an authenticity claim", () => {
  const transcript = "SYNTHETIC — NOT A VALID PRESCRIPTION\nMedication: Example medicine\nStrength: 10 mg\nDose: 1 tablet\nRoute: Oral\nFrequency: Once daily\nQuantity: 7 tablets";
  const saved = createCaseRecord({
    synthetic: true,
    action: "save-prescription",
    id: "11111111-1111-4111-8111-111111111111",
    transcript,
    confirmed: true,
    decision: "needs-pharmacist",
    reason: "SYNTHETIC review: the corrected transcript still requires pharmacist review.",
  }, "2026-11-27T12:00:00.000Z");
  assert.equal(saved.kind, "prescription");
  assert.equal(saved.transcript, transcript);
  assert.equal(saved.result.sourceText, transcript);
  assert.equal(saved.result.fields.dose, "1 tablet");
  assert.equal(saved.result.fields.quantity, "7 tablets");
  assert.deepEqual(saved.result.missingFields, []);
  assert.equal(saved.result.authenticity, "not-assessed");
  assert.equal(saved.result.status, "needs-review");
  assert.ok(saved.result.checks.every((check) => check.status === "unchecked"));
  assert.equal(saved.review.decision, "needs-pharmacist");
  const summary = summarizeCase(saved);
  assert.equal(summary.id, saved.id);
  assert.equal("transcript" in summary, false);
  assert.equal("result" in summary, false);
});

test("classroom save identity is stable for retries and changes with corrected facts", () => {
  const input = {
    synthetic: true,
    action: "save-assessment",
    id: "22222222-2222-4222-8222-222222222222",
    answers: { ...SYNTHETIC_RHINITIS_ANSWERS },
  };
  const retry = { answers: { ...input.answers, complaint: " Allergic rhinitis " }, id: input.id, action: input.action, synthetic: true };
  assert.equal(caseInputIdentity(input), caseInputIdentity(retry));
  assert.notEqual(caseInputIdentity(input), caseInputIdentity({ ...input, answers: { ...input.answers, allergies: "Unknown" } }));
});
