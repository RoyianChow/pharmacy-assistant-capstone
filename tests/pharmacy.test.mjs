import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import ts from "typescript";

const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
function compile(path, replacements = {}) {
  let code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const [from, to] of Object.entries({ "server-only": moduleUrl("export {};"), ...replacements })) code = code.replaceAll(`"${from}"`, `"${to}"`);
  return moduleUrl(code);
}

// Exercise actual SQLite storage, validation and routes with isolated on-disk files.
// Staff access is stubbed so these tests focus on storage; factory-selection tests
// use a no-network PostgreSQL constructor. No provider or app database is used.
const questions = compile("../lib/assessment/questions.ts");
const engine = compile("../lib/assessment/engine.ts", { "./questions": questions });
const types = compile("../lib/pharmacy/types.ts");
const provenance = compile("../lib/assessment/provenance.ts");
const validation = compile("../lib/pharmacy/validation.ts", { "../assessment/engine": engine, "../assessment/provenance": provenance, "./types": types });
const postgresStub = moduleUrl(`export class PostgresPharmacyStore {
  constructor(connectionString) { this.connectionString = connectionString; }
  async close() {}
}`);
const staffStub = moduleUrl(`export async function requireStaffApi() {
  return globalThis.__pharmacyTestStaffDenied
    ? Response.json({ error: "Staff sign-in required." }, { status: 401 })
    : null;
}`);
const storeUrl = compile("../lib/pharmacy/store.ts", { "./validation": validation, "./postgres-store": postgresStub });
const http = compile("../lib/pharmacy/http.ts", { "./validation": validation });
const replacements = { "next/server": moduleUrl("export async function connection() {}"), "@/lib/pharmacy/http": http, "@/lib/pharmacy/store": storeUrl, "@/lib/pharmacy/validation": validation, "@/lib/auth/staff": staffStub };
const routes = await import(compile("../app/api/pharmacy/cases/route.ts", replacements));
const detail = await import(compile("../app/api/pharmacy/cases/[id]/route.ts", replacements));
const { PharmacyStore, getPharmacyStore } = await import(storeUrl);
const { PostgresPharmacyStore: FakePostgresStore } = await import(postgresStub);
const { errorResponse } = await import(http);
const { validateSubmission } = await import(validation);
const { issueStepReceipt } = await import(provenance);
const { parseCaseResponse } = await import(compile("../lib/pharmacy/dashboard-response.ts", {
  "./dashboard-request": compile("../lib/pharmacy/dashboard-request.ts"),
}));
const { assess, nextQuestions } = await import(engine);
const environmentKeys = ["PHARMACY_DATABASE_PATH", "DATABASE_URL", "NEON_DB", "POSTGRES_URL", "VERCEL"];
let originalEnvironment;
let directory;

beforeEach(() => {
  originalEnvironment = Object.fromEntries(environmentKeys.map(key => [key, process.env[key]]));
  for (const key of environmentKeys) delete process.env[key];
  directory = mkdtempSync(join(tmpdir(), "pharmacy-api-"));
  process.env.PHARMACY_DATABASE_PATH = join(directory, "nested", "cases.sqlite");
});
afterEach(async () => {
  for (const store of globalThis.pharmacyStores?.values() ?? []) store.close();
  globalThis.pharmacyStores?.clear();
  for (const store of globalThis.pharmacyPostgresStores?.values() ?? []) await store.close();
  globalThis.pharmacyPostgresStores?.clear();
  for (const key of environmentKeys) {
    if (originalEnvironment[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnvironment[key];
  }
  delete globalThis.__pharmacyTestStaffDenied;
  rmSync(directory, { recursive: true, force: true });
});

const defaults = { emergency: "no", age: "18to64", ontario: "yes", concern: "allergies", symptoms: "Sneezing and an itchy nose", duration: "Three days, staying the same", severity: "mild", warnings: "no", details: "Happens around pollen", pregnancy: "no", medicines: "None", allergies: "None known", conditions: "None", tried: "Nothing yet" };
function answers(overrides = {}) {
  const values = { ...defaults, ...overrides };
  const result = [];
  while (!assess(result)) {
    const question = nextQuestions(result)[0];
    if (!question || result.length >= 32) break;
    result.push({ questionId: question.id, value: values[question.id] ?? "no" });
  }
  return result;
}
function submission(overrides = {}) {
  return { submissionKey: randomUUID(), patient: { displayName: "Fictional Patient A", contactPreference: "in_person", contact: "" }, answers: answers(), consentToShare: true, ...overrides };
}
function request(body, options = {}) {
  const { method = "POST", path = "", headers = {} } = options;
  return new Request(`https://pharmacy.example/api/pharmacy/cases${path}`, { method, headers: { "Content-Type": "application/json", Origin: "https://pharmacy.example", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const context = id => ({ params: Promise.resolve({ id }) });
const getQueue = suffix => routes.GET(request(undefined, { method: "GET", path: suffix ?? "" }));
async function create(body = submission()) {
  const response = await routes.POST(request(body));
  assert.equal(response.status, 201);
  return (await response.json()).receipt;
}
const review = overrides => ({ status: "in_review", reviewerName: "Demo Pharmacist", reviewNotes: "Review started.", version: 1, ...overrides });
function privateResponse(response) {
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
}

test("a submitted case preserves authenticated steps for its own answers, including the deterministic final screen", async () => {
  const body = submission();
  const outcome = assess(body.answers);
  body.stepReceipts = body.answers.map((answer, i) => issueStepReceipt(body.submissionKey, body.answers.slice(0, i), {
    mode: "guided", question: { id: answer.questionId },
  }));
  body.stepReceipts.push(issueStepReceipt(body.submissionKey, body.answers, { mode: "demo", result: outcome }));
  const receipt = await create(body);
  const { case: saved } = await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json();
  const audit = saved.intakeProvenance;
  assert.deepEqual(parseCaseResponse({case:saved}).case.intakeProvenance, audit);
  assert.doesNotThrow(() => parseCaseResponse({case:{ ...saved, intakeProvenance:undefined }}));
  for (const malformed of [null, { ...audit, verifiedSteps:"unknown" }, { ...audit, verifiedSteps:[{ ...audit.verifiedSteps[0], at:"unknown" }] }]) {
    assert.throws(() => parseCaseResponse({case:{ ...saved, intakeProvenance:malformed }}), /unexpected information/);
  }
  assert.equal(audit.expectedSteps, body.answers.length + 1);
  assert.deepEqual(audit.verifiedSteps.map(step => step.output), [...body.answers.map(a => a.questionId), "result/" + outcome.kind]);
  assert.ok(audit.screeningVersion && audit.referenceVersion);
  assert.ok(audit.verifiedSteps.every(step => !step.provider));
  assert.equal(JSON.stringify(audit).includes(body.answers.find(a => a.questionId === "symptoms").value), false);
  // Older clients, unrelated receipts, and modified answers cannot fabricate a recorded run.
  assert.equal(validateSubmission({ ...body, submissionKey: randomUUID() }).intakeProvenance.verifiedSteps.length, 0);
  assert.equal(validateSubmission({ ...body, stepReceipts: undefined }).intakeProvenance.verifiedSteps.length, 0);
  const edit = body.answers.findIndex(a => a.questionId === "symptoms");
  const edited = body.answers.map((a, i) => i === edit ? { ...a, value: "Different fictional description" } : a);
  assert.equal(validateSubmission({ ...body, answers: edited }).intakeProvenance.verifiedSteps.length, edit + 1);
  const partial = body.stepReceipts.map((r,i) => i === 1 ? "unverified" : r);
  assert.equal(validateSubmission({ ...body, stepReceipts: partial }).intakeProvenance.verifiedSteps.length, audit.expectedSteps - 1);
  const repeated = await routes.POST(request({ ...body, stepReceipts: [] }));
  assert.equal(repeated.status, 200);
  const reopened = await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json();
  assert.deepEqual(reopened.case.intakeProvenance, audit);
});

test("store import is lazy and a submitted case survives closing and reopening SQLite", () => {
  const path = process.env.PHARMACY_DATABASE_PATH;
  assert.equal(existsSync(path), false);
  let store = new PharmacyStore(path);
  let id;
  try { id = store.submit(validateSubmission(submission())).receipt.id; }
  finally { store.close(); }
  store = new PharmacyStore(path);
  try {
    const loaded = store.get(id);
    assert.equal(loaded.patient.displayName, "Fictional Patient A");
    assert.equal(loaded.answers.length, 14);
    assert.equal(loaded.result.kind, "pharmacist");
    assert.deepEqual(loaded.reviewHistory, []);
    assert.equal(store.list({ q: "" }).total, 1);
  } finally { store.close(); }
});

test("staff removal checks the case version, protects linked worksheets and rejects a deleted intake retry", async () => {
  const body = submission();
  const saved = await create(body);
  const other = await create();
  const store = await getPharmacyStore();
  const remove = (version, headers) => detail.DELETE(request({version}, {method: "DELETE", headers}), context(saved.id));
  globalThis.__pharmacyTestStaffDenied = true;
  assert.equal((await remove(1)).status, 401);
  delete globalThis.__pharmacyTestStaffDenied;
  assert.equal((await remove(1, {Origin: "https://elsewhere.example"})).status, 403);
  assert.equal((await remove(0)).status, 400);
  await store.review(saved.id, review());
  assert.equal((await remove(1)).status, 409);
  const sheet = {id: randomUUID(), kind:"assessment", version:1, sourceCaseId:saved.id, revisions:[]};
  assert.ok(store.saveWorksheet(sheet,0));
  const blocked = await remove(2);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.headers.get("X-Linked-Worksheet"), "worksheet/assessment/" + sheet.id);
  assert.equal(store.get(saved.id).reviewHistory.length, 1);
  assert.ok(store.deleteWorksheet(sheet.id, 1));
  const response = await remove(2);
  privateResponse(response);
  assert.deepEqual(await response.json(), {deleted:true});
  assert.equal((await remove(2)).status, 404);
  assert.throws(() => store.get(saved.id), /not found/);
  assert.throws(() => store.saveWorksheet(sheet,0), /removed/);
  assert.equal((await routes.POST(request(body))).status, 410);
  assert.equal(store.get(other.id).id, other.id);
  assert.equal(store.list({q:""}).total, 1);
});

test("async storage factory selects and reuses SQLite only outside Vercel without hosted configuration", async () => {
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
  const first = await getPharmacyStore();
  assert.ok(first instanceof PharmacyStore);
  assert.equal(await getPharmacyStore(), first);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), true);
  assert.equal(globalThis.pharmacyPostgresStores?.size ?? 0, 0);
});

test("hosted storage selection honours URL precedence, whitespace and shared pools without making connections", async () => {
  const primary = "postgresql://demo:synthetic@primary.invalid/pharmacy";
  const neon = "postgres://demo:synthetic@neon.invalid/pharmacy";
  const fallback = "postgresql://demo:synthetic@fallback.invalid/pharmacy";
  process.env.VERCEL = "1";
  process.env.DATABASE_URL = `  ${primary}  `;
  process.env.NEON_DB = neon;
  process.env.POSTGRES_URL = fallback;
  const first = await getPharmacyStore();
  assert.ok(first instanceof FakePostgresStore);
  assert.equal(first.connectionString, primary);
  assert.equal(await getPharmacyStore(), first);
  process.env.DATABASE_URL = "  ";
  assert.equal((await getPharmacyStore()).connectionString, neon);
  delete process.env.NEON_DB;
  assert.equal((await getPharmacyStore()).connectionString, fallback);
  assert.equal(globalThis.pharmacyPostgresStores.size, 3);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("Vercel without a database rejects submissions with a safe 503 and never falls back to a file", async t => {
  process.env.VERCEL = "1";
  const logging = t.mock.method(console, "error", () => {});
  const response = await routes.POST(request(submission()));
  assert.equal(response.status, 503);
  privateResponse(response);
  assert.deepEqual(await response.json(), { error: "The pharmacy dashboard is not configured yet. Please contact the site owner." });
  assert.deepEqual(logging.mock.calls.map(call => call.arguments), [["[pharmacy-storage]", "database_not_configured"]]);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
  assert.equal(globalThis.pharmacyPostgresStores?.size ?? 0, 0);
});

test("invalid database URLs reject before importing a driver and never expose credentials in errors or logs", async t => {
  const logging = t.mock.method(console, "error", () => {});
  for (const key of ["DATABASE_URL", "NEON_DB", "POSTGRES_URL"]) {
    process.env[key] = "https://sensitive-user:synthetic-password@private-host.invalid/db?token=synthetic-token";
    const response = await routes.POST(request(submission()));
    assert.equal(response.status, 503);
    privateResponse(response);
    assert.deepEqual(await response.json(), { error: "The pharmacy dashboard connection needs to be configured by the site owner." });
    delete process.env[key];
  }
  assert.deepEqual(logging.mock.calls.map(call => call.arguments), Array.from({ length: 3 }, () => ["[pharmacy-storage]", "database_configuration_invalid"]));
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
  assert.equal(globalThis.pharmacyPostgresStores?.size ?? 0, 0);
});

test("database failures expose only allowlisted log categories and a generic response", async t => {
  const logging = t.mock.method(console, "error", () => {});
  for (const [code, expected] of [["28P01", "database_authentication_failed"], ["ECONNREFUSED", "database_connection_refused"], ["private-secret-code", "database_operation_failed"], ["__proto__", "database_operation_failed"]]) {
    const failure = Object.assign(new Error("postgresql://private:synthetic-secret@host.invalid; private patient details"), { code });
    const response = errorResponse(failure);
    assert.equal(response.status, 503);
    privateResponse(response);
    assert.deepEqual(await response.json(), { error: "The pharmacy service is unavailable. Please try again." });
    assert.deepEqual(logging.mock.calls.at(-1).arguments, ["[pharmacy-storage]", expected]);
  }
});

test("staff access denial blocks queue reads, detail reads and updates before accessing storage", async () => {
  globalThis.__pharmacyTestStaffDenied = true;
  process.env.DATABASE_URL = "invalid-database-url";
  assert.equal((await getQueue()).status, 401);
  assert.equal((await detail.GET(request(undefined, { method: "GET" }), context(randomUUID()))).status, 401);
  assert.equal((await detail.PATCH(request(review(), { method: "PATCH" }), context(randomUUID()))).status, 401);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("patient submission remains available without a staff session", async () => {
  globalThis.__pharmacyTestStaffDenied = true;
  const receipt = await create();
  assert.match(receipt.reference, /^MA-[0-9A-F]{12}$/);
});

test("submission recomputes the result and summary and exposes only a receipt", async () => {
  const input = submission({ result: { kind: "prescribed" }, summary: [{ value: "forged" }], concern: "forged" });
  const response = await routes.POST(request(input));
  assert.equal(response.status, 201);
  privateResponse(response);
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["receipt"]);
  assert.deepEqual(Object.keys(body.receipt).sort(), ["createdAt", "id", "reference", "status"]);
  assert.match(body.receipt.reference, /^MA-[0-9A-F]{12}$/);
  const fetched = await detail.GET(request(undefined, { method: "GET" }), context(body.receipt.id));
  privateResponse(fetched);
  const stored = (await fetched.json()).case;
  assert.equal(stored.result.kind, "pharmacist");
  assert.match(stored.concern, /Seasonal allergies/);
  assert.equal(stored.summary.length, 14);
  assert.equal(JSON.stringify(stored).includes("forged"), false);
});

test("every submitted field, labeled answer and adaptive history order survive the dashboard round trip and reopening", async () => {
  const values = {
    symptoms: "Sneezing after gardening.\nNo eye pain; the nose is itchy.",
    duration: "Three days — about the same each morning.",
    details: "Pollen and the neighbour’s cat seem to trigger it.",
    medicines: "Vitamin D 1,000 IU daily\nSaline spray: one use yesterday",
    allergies: "Penicillin: a rash as a child; no recent reaction.",
    conditions: "Similar episodes each spring. No other ongoing conditions.",
    tried: "A cool cloth helped briefly.\nNothing else tried.",
  };
  const intake = answers(values);
  const historyOrder = ["allergies", "conditions", "medicines", "tried", "pregnancy"];
  const reordered = [
    ...intake.filter(item => !historyOrder.includes(item.questionId)),
    ...historyOrder.map(questionId => intake.find(item => item.questionId === questionId)),
  ];
  const patient = { displayName: "Fictional Zoë O’Connor", contactPreference: "email", contact: "fictional.zoe+roundtrip@example.test" };
  const input = submission({ patient, answers: reordered });
  const receipt = await create(input);
  const readCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const stored = await readCase();
  const expectedLabels = {
    emergency: "Emergency symptoms", age: "Age group", ontario: "Currently in Ontario",
    concern: "Selected concern", symptoms: "Symptoms", urgent_symptoms: "Safety clarification",
    duration: "Duration and changes", severity: "Severity", warnings: "Warning signs",
    details: "Additional details", pregnancy: "Pregnancy / breastfeeding", medicines: "Medicines and supplements",
    allergies: "Allergies and reactions", conditions: "Health history", tried: "Treatments tried",
  };
  const expectedChoices = {
    emergency: "No", age: "18–64", ontario: "Yes", concern: "Seasonal allergies / allergic rhinitis",
    urgent_symptoms: "No", severity: "Mild · daily activities are manageable", warnings: "No",
    pregnancy: "No / not applicable",
  };
  assert.deepEqual(stored.patient, patient);
  assert.deepEqual(stored.answers, reordered);
  assert.equal(stored.answers.length, 15);
  assert.deepEqual(stored.summary, reordered.map(item => ({
    questionId: item.questionId,
    label: expectedLabels[item.questionId],
    value: expectedChoices[item.questionId] ?? values[item.questionId],
  })));
  assert.deepEqual(stored.summary.slice(-5).map(item => item.questionId), historyOrder);
  assert.equal(stored.concern, expectedChoices.concern);
  assert.deepEqual(stored.result, assess(reordered));
  assert.equal(stored.result.kind, "pharmacist");
  assert.equal(stored.outcome, "pharmacist");
  assert.equal(stored.reference, receipt.reference);
  assert.equal(stored.createdAt, receipt.createdAt);
  assert.equal(stored.updatedAt, receipt.createdAt);
  assert.equal(stored.status, "new");
  assert.equal(stored.version, 1);
  assert.equal(stored.reviewerName, "");
  assert.equal(stored.reviewNotes, "");
  assert.deepEqual(stored.reviewHistory, []);
  for (const store of globalThis.pharmacyStores.values()) store.close();
  globalThis.pharmacyStores.clear();
  assert.deepEqual(await readCase(), stored);
  const queue = await (await getQueue("?q=" + encodeURIComponent(receipt.reference))).json();
  assert.equal(queue.cases.length, 1);
  for (const key of ["id", "reference", "patient", "concern", "outcome", "status", "createdAt", "updatedAt", "version"]) {
    assert.deepEqual(queue.cases[0][key], stored[key]);
  }
  assert.equal(Object.hasOwn(queue.cases[0], "answers"), false);
  assert.equal(Object.hasOwn(queue.cases[0], "summary"), false);
});

test("retrying the same submission returns the existing receipt without duplicates", async () => {
  const input = submission();
  const first = await create(input);
  const retry = await routes.POST(request(input));
  assert.equal(retry.status, 200);
  assert.deepEqual((await retry.json()).receipt, first);
  assert.equal((await (await getQueue()).json()).total, 1);
});

test("simultaneous identical submissions create one record and return matching receipts", async () => {
  const input = submission({ patient: { displayName: "Fictional double-click", contactPreference: "phone", contact: "+1 (416) 555-0101" } });
  const responses = await Promise.all(Array.from({ length: 4 }, () => routes.POST(request(input))));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 200, 200, 201]);
  const receipts = await Promise.all(responses.map(async response => (await response.json()).receipt));
  for (const receipt of receipts) assert.deepEqual(receipt, receipts[0]);
  const queue = await (await getQueue()).json();
  assert.equal(queue.total, 1);
  assert.deepEqual(queue.counts, { new: 1, in_review: 0, completed: 0 });
  const stored = (await (await detail.GET(request(undefined, { method: "GET" }), context(receipts[0].id))).json()).case;
  assert.deepEqual(stored.patient, input.patient);
  assert.deepEqual(stored.answers, input.answers);
});

test("reusing a submission key with different accepted details returns a conflict", async () => {
  const input = submission();
  await create(input);
  input.patient.displayName = "Different fictional patient";
  const conflict = await routes.POST(request(input));
  assert.equal(conflict.status, 409);
  privateResponse(conflict);
  assert.equal((await (await getQueue()).json()).total, 1);
});

test("retry conflicts cannot silently overwrite contact preferences, contacts or assessment answers", async () => {
  const input = submission({ patient: { displayName: "Fictional unchanged record", contactPreference: "email", contact: "original@example.test" } });
  const receipt = await create(input);
  const readCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const original = await readCase();
  const variations = [
    { ...input, patient: { ...input.patient, contact: "changed@example.test" } },
    { ...input, patient: { ...input.patient, contactPreference: "phone", contact: "416-555-0102" } },
    { ...input, patient: { ...input.patient, contactPreference: "in_person", contact: "" } },
    { ...input, answers: input.answers.map(item => item.questionId === "medicines" ? { ...item, value: "Vitamin D daily" } : item) },
  ];
  for (const changed of variations) {
    const response = await routes.POST(request(changed));
    assert.equal(response.status, 409);
    assert.deepEqual(await readCase(), original);
  }
  assert.equal((await (await getQueue()).json()).total, 1);
});

test("incomplete intake and emergency, urgent, child and outside-Ontario pathways cannot be submitted", async () => {
  const disallowed = [[], answers().slice(0, -1), answers({ emergency: "yes" }), answers({ severity: "severe" }), answers({ symptoms: "I have eye pain", urgent_symptoms: "yes" }), answers({ symptoms: "I have eye pain", urgent_symptoms: "yes" }).slice(0, -1), answers({ age: "under18" }), answers({ ontario: "no" }), answers({ ontario: "unsure" })];
  for (const value of disallowed) {
    const response = await routes.POST(request(submission({ answers: value })));
    assert.equal(response.status, 400);
    privateResponse(response);
  }
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("terminal uncertainty and unmatched concerns remain available for professional review", async () => {
  for (const value of [answers({ warnings: "unsure" }), answers({ concern: "other" })]) await create(submission({ answers: value }));
  const body = await (await getQueue()).json();
  assert.equal(body.total, 2);
  assert.deepEqual(new Set(body.cases.map(item => item.outcome)), new Set(["incomplete", "outside_scope"]));
});

test("consent, patient details, answer ordering and submission keys are validated", async () => {
  const invalid = [null, { consentToShare: false }, { consentToShare: "true" }, { submissionKey: "bad-key" }, { answers: [{ questionId: "concern", value: "allergies" }] }, { patient: { displayName: " ", contactPreference: "in_person" } }, { patient: { displayName: "A".repeat(81), contactPreference: "in_person" } }, { patient: { displayName: "Demo", contactPreference: "sms", contact: "5555555555" } }, { patient: { displayName: "Demo", contactPreference: "email", contact: "invalid" } }, { patient: { displayName: "Demo", contactPreference: "phone", contact: "12" } }];
  for (const changes of invalid) {
    const response = await routes.POST(request(changes === null ? null : submission(changes)));
    assert.equal(response.status, 400);
  }
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("in-person preference discards stale contact details while selected email and phone persist", async () => {
  for (const [contactPreference, contact] of [["in_person", "discard@example.test"], ["email", "fictional@example.test"], ["phone", "(416) 555-0100"]]) {
    const patient = { displayName: `Fictional ${contactPreference} contact`, contactPreference, contact };
    const item = await create(submission({ patient }));
    const stored = (await (await detail.GET(request(undefined, { method: "GET" }), context(item.id))).json()).case;
    const expectedPatient = { ...patient, contact: contactPreference === "in_person" ? "" : contact };
    assert.deepEqual(stored.patient, expectedPatient);
    const queued = (await (await getQueue("?q=" + encodeURIComponent(item.reference))).json()).cases;
    assert.equal(queued.length, 1);
    assert.deepEqual(queued[0].patient, expectedPatient);
  }
});

test("review saves append audit history without altering the submitted snapshot", async () => {
  const receipt = await create();
  const fetchCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const original = await fetchCase();
  const first = await detail.PATCH(request(review(), { method: "PATCH" }), context(receipt.id));
  assert.equal(first.status, 200);
  privateResponse(first);
  const reviewed = (await first.json()).case;
  assert.equal(reviewed.status, "in_review");
  assert.equal(reviewed.version, 2);
  const complete = await detail.PATCH(request(review({ status: "completed", reviewNotes: "Demo review completed; follow-up discussed.", version: 2 }), { method: "PATCH" }), context(receipt.id));
  assert.equal(complete.status, 200);
  const reopened = await detail.PATCH(request(review({ status: "new", reviewNotes: "Reopened for additional review.", version: 3 }), { method: "PATCH" }), context(receipt.id));
  assert.equal(reopened.status, 200);
  const final = await fetchCase();
  for (const field of ["patient", "answers", "summary", "result", "concern", "createdAt"]) assert.deepEqual(final[field], original[field]);
  assert.equal(final.version, 4);
  assert.deepEqual(final.reviewHistory.map(item => item.status), ["in_review", "completed", "new"]);
  assert.equal(final.reviewHistory[1].notes, "Demo review completed; follow-up discussed.");
});

test("stale review versions cannot overwrite saved notes or append an audit event", async () => {
  const receipt = await create();
  await detail.PATCH(request(review(), { method: "PATCH" }), context(receipt.id));
  const response = await detail.PATCH(request(review({ reviewNotes: "Stale overwrite" }), { method: "PATCH" }), context(receipt.id));
  assert.equal(response.status, 409);
  const saved = (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  assert.equal(saved.reviewNotes, "Review started.");
  assert.equal(saved.reviewHistory.length, 1);
});

test("multiline review notes and named audit events survive reopening without changing patient information", async () => {
  const receipt = await create();
  const fetchCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const original = await fetchCase();
  const reviewerName = "Demo Zoë O’Connor";
  const reviewNotes = "Fictional review only — no treatment provided.\n\nFollow-up questions:\n\t• Confirm the reported allergy.\n\t• Discuss the next visit.\nLiteral text: <script>alert('demo')</script>";
  const response = await detail.PATCH(request(review({ reviewerName: `  ${reviewerName}  `, reviewNotes: `\n${reviewNotes}\n` }), { method: "PATCH" }), context(receipt.id));
  assert.equal(response.status, 200);
  privateResponse(response);
  const saved = (await response.json()).case;
  assert.equal(saved.reviewerName, reviewerName);
  assert.equal(saved.reviewNotes, reviewNotes);
  assert.equal(saved.version, 2);
  assert.equal(saved.status, "in_review");
  assert.ok(Date.parse(saved.updatedAt) >= Date.parse(original.updatedAt));
  assert.deepEqual(saved.reviewHistory, [{ status: "in_review", reviewerName, notes: reviewNotes, createdAt: saved.updatedAt }]);
  for (const field of ["id", "reference", "patient", "answers", "summary", "result", "concern", "outcome", "createdAt"]) assert.deepEqual(saved[field], original[field]);
  for (const store of globalThis.pharmacyStores.values()) store.close();
  globalThis.pharmacyStores.clear();
  assert.deepEqual(await fetchCase(), saved);
});

test("status transitions, same-status note edits and clearing optional notes keep history and queue counts consistent", async () => {
  const receipt = await create();
  const edits = [
    review({ status: "in_review", reviewNotes: "First fictional review.", version: 1 }),
    review({ status: "in_review", reviewNotes: "Amended fictional review.\nSecond line preserved.", version: 2 }),
    review({ status: "in_review", reviewNotes: "", version: 3 }),
    review({ status: "completed", reviewerName: "Second Demo Reviewer", reviewNotes: "Fictional review completed.", version: 4 }),
    review({ status: "new", reviewerName: "Second Demo Reviewer", reviewNotes: "Reopened for a fictional follow-up.", version: 5 }),
  ];
  const expectedHistory = [];
  for (const edit of edits) {
    const response = await detail.PATCH(request(edit, { method: "PATCH" }), context(receipt.id));
    assert.equal(response.status, 200);
    const saved = (await response.json()).case;
    expectedHistory.push({ status: edit.status, reviewerName: edit.reviewerName, notes: edit.reviewNotes, createdAt: saved.updatedAt });
    assert.equal(saved.version, edit.version + 1);
    assert.equal(saved.status, edit.status);
    assert.equal(saved.reviewNotes, edit.reviewNotes);
    assert.equal(saved.reviewerName, edit.reviewerName);
    assert.deepEqual(saved.reviewHistory, expectedHistory);
    for (const status of ["new", "in_review", "completed"]) {
      const queue = await (await getQueue(`?status=${status}`)).json();
      assert.equal(queue.total, 1);
      assert.deepEqual(queue.counts, { new: Number(edit.status === "new"), in_review: Number(edit.status === "in_review"), completed: Number(edit.status === "completed") });
      assert.equal(queue.cases.length, Number(edit.status === status));
      if (queue.cases.length) {
        assert.equal(queue.cases[0].id, receipt.id);
        assert.equal(queue.cases[0].version, saved.version);
        assert.equal(queue.cases[0].updatedAt, saved.updatedAt);
      }
    }
  }
});

test("simultaneous reviews accept one version and a conflicted reviewer can reload then save without losing history", async () => {
  const receipt = await create();
  const drafts = [
    review({ reviewerName: "Demo Reviewer A", reviewNotes: "First concurrent fictional draft." }),
    review({ reviewerName: "Demo Reviewer B", reviewNotes: "Second concurrent fictional draft.", status: "completed" }),
  ];
  const responses = await Promise.all(drafts.map(draft => detail.PATCH(request(draft, { method: "PATCH" }), context(receipt.id))));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  for (const response of responses) privateResponse(response);
  const winner = responses.findIndex(response => response.status === 200);
  const saved = (await responses[winner].json()).case;
  assert.equal(saved.reviewNotes, drafts[winner].reviewNotes);
  assert.equal(saved.reviewerName, drafts[winner].reviewerName);
  assert.equal(saved.version, 2);
  assert.equal(saved.reviewHistory.length, 1);
  const read = await detail.GET(request(undefined, { method: "GET" }), context(receipt.id));
  assert.deepEqual((await read.json()).case, saved);
  const recoveredDraft = { ...drafts[1 - winner], version: saved.version };
  const recovered = await detail.PATCH(request(recoveredDraft, { method: "PATCH" }), context(receipt.id));
  assert.equal(recovered.status, 200);
  const final = (await recovered.json()).case;
  assert.equal(final.version, 3);
  assert.equal(final.reviewNotes, recoveredDraft.reviewNotes);
  assert.equal(final.status, recoveredDraft.status);
  assert.deepEqual(final.reviewHistory.map(event => event.notes), [drafts[winner].reviewNotes, recoveredDraft.reviewNotes]);
  assert.deepEqual(final.reviewHistory.map(event => event.reviewerName), [drafts[winner].reviewerName, recoveredDraft.reviewerName]);
});

test("review text limits accept the exact boundary and reject invalid changes without mutating a saved review", async () => {
  const receipt = await create();
  const fetchCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const response = await detail.PATCH(request(review({ reviewerName: "R".repeat(80), reviewNotes: "N".repeat(4000), status: "completed" }), { method: "PATCH" }), context(receipt.id));
  assert.equal(response.status, 200);
  const saved = (await response.json()).case;
  assert.equal(saved.reviewNotes.length, 4000);
  assert.equal(saved.reviewerName.length, 80);
  for (const invalid of [
    { reviewerName: "R".repeat(81) }, { reviewNotes: "N".repeat(4001) },
    { reviewerName: "Name\u0000" }, { reviewNotes: "Notes\u0007" },
    { reviewNotes: null }, { reviewerName: 123 }, { version: Number.MAX_SAFE_INTEGER + 1 },
    { status: "completed", reviewNotes: "\n\t " },
  ]) {
    const rejected = await detail.PATCH(request(review({ version: saved.version, ...invalid }), { method: "PATCH" }), context(receipt.id));
    assert.equal(rejected.status, 400);
    privateResponse(rejected);
    assert.deepEqual(await fetchCase(), saved);
  }
});

test("cross-origin review updates and spoofed patient fields cannot alter the submitted snapshot", async () => {
  const receipt = await create();
  const fetchCase = async () => (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  const original = await fetchCase();
  for (const headers of [{ Origin: "https://elsewhere.example" }, { "Sec-Fetch-Site": "cross-site" }, { "Content-Type": "text/plain" }]) {
    const rejected = await detail.PATCH(request(review(), { method: "PATCH", headers }), context(receipt.id));
    assert.equal(rejected.status, headers["Content-Type"] ? 415 : 403);
    assert.deepEqual(await fetchCase(), original);
  }
  const response = await detail.PATCH(request({ ...review(), patient: { displayName: "Spoofed name" }, answers: [], summary: [], result: { kind: "prescribed" }, createdAt: "changed" }, { method: "PATCH" }), context(receipt.id));
  assert.equal(response.status, 200);
  const saved = (await response.json()).case;
  for (const field of ["patient", "answers", "summary", "result", "createdAt"]) assert.deepEqual(saved[field], original[field]);
  assert.equal(saved.reviewNotes, "Review started.");
});

test("invalid statuses, unnamed reviewers, unversioned updates and empty completion notes are rejected", async () => {
  const receipt = await create();
  for (const changes of [{ status: "prescribed" }, { reviewerName: "  " }, { reviewerName: "A".repeat(81) }, { reviewNotes: "A".repeat(4001) }, { status: "completed", reviewNotes: " " }, { version: 0 }, { version: "1" }]) {
    const response = await detail.PATCH(request(review(changes), { method: "PATCH" }), context(receipt.id));
    assert.equal(response.status, 400);
  }
  const item = (await (await detail.GET(request(undefined, { method: "GET" }), context(receipt.id))).json()).case;
  assert.equal(item.version, 1);
  assert.equal(item.reviewHistory.length, 0);
});

test("search and status filters use literal parameters and counts reflect the whole queue", async () => {
  const first = await create(submission({ patient: { displayName: "Demo_100%", contactPreference: "in_person", contact: "" } }));
  await create(submission({ patient: { displayName: "Other patient", contactPreference: "in_person", contact: "" } }));
  await detail.PATCH(request(review(), { method: "PATCH" }), context(first.id));
  let queue = await (await getQueue("?status=new")).json();
  assert.equal(queue.cases.length, 1);
  assert.equal(queue.total, 2);
  assert.deepEqual(queue.counts, { new: 1, in_review: 1, completed: 0 });
  queue = await (await getQueue("?q=" + encodeURIComponent("_100%"))).json();
  assert.equal(queue.cases[0].id, first.id);
  assert.equal(queue.cases.length, 1);
  assert.equal((await (await getQueue("?q=" + encodeURIComponent("' OR 1=1 --"))).json()).cases.length, 0);
  assert.equal((await getQueue("?status=bad")).status, 400);
  assert.equal((await getQueue("?q=" + "a".repeat(121))).status, 400);
});

test("queue pages cover every case once and clamp beyond the final page even when timestamps tie", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-01T10:00:00.000Z") });
  const receipts = [];
  for (let index = 0; index < 45; index += 1) {
    receipts.push(await create(submission({ patient: { displayName: `Fictional Page Patient ${index}`, contactPreference: "in_person", contact: "" } })));
  }
  assert.equal(new Set(receipts.map(item => item.createdAt)).size, 1);
  const expectedIds = receipts.map(item => item.id).sort().reverse();
  const allIds = [];
  let lastPage;
  for (const page of [1, 2, 3]) {
    const response = await getQueue(`?page=${page}`);
    assert.equal(response.status, 200);
    privateResponse(response);
    const queue = await response.json();
    assert.equal(queue.total, 45);
    assert.equal(queue.matchedTotal, 45);
    assert.equal(queue.pageSize, 20);
    assert.equal(queue.page, page);
    assert.deepEqual(queue.counts, { new: 45, in_review: 0, completed: 0 });
    const ids = queue.cases.map(item => item.id);
    assert.deepEqual(ids, expectedIds.slice((page - 1) * 20, page * 20));
    allIds.push(...ids);
    lastPage = queue;
  }
  assert.equal(new Set(allIds).size, 45);
  assert.deepEqual(allIds, expectedIds);
  assert.deepEqual(await (await getQueue("?page=100000")).json(), lastPage);
});

test("newest, oldest and updated queue orders respect timestamps and stable ID tie-breaks", async t => {
  const startedAt = Date.parse("2026-01-01T10:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: startedAt });
  const first = await create();
  const second = await create();
  t.mock.timers.tick(1000);
  const third = await create();
  assert.equal(first.createdAt, second.createdAt);
  assert.ok(third.createdAt > first.createdAt);
  const tiedIds = [first.id, second.id].sort();
  const newestIds = [third.id, ...tiedIds.toReversed()];
  const oldestIds = [...tiedIds, third.id];
  for (const [query, expected] of [["", newestIds], ["?sort=newest", newestIds], ["?sort=oldest", oldestIds]]) {
    assert.deepEqual((await (await getQueue(query)).json()).cases.map(item => item.id), expected);
  }
  t.mock.timers.tick(1000);
  for (const item of [first, second]) {
    const saved = await detail.PATCH(request(review(), { method: "PATCH" }), context(item.id));
    assert.equal(saved.status, 200);
  }
  const updated = await (await getQueue("?sort=updated")).json();
  assert.deepEqual(updated.cases.map(item => item.id), [...tiedIds.toReversed(), third.id]);
  assert.equal(updated.cases[0].updatedAt, updated.cases[1].updatedAt);
  assert.ok(updated.cases[1].updatedAt > updated.cases[2].updatedAt);
  // Reviewing older cases does not change their position in creation-time ordering.
  assert.deepEqual((await (await getQueue("?sort=newest")).json()).cases.map(item => item.id), newestIds);
  assert.deepEqual((await (await getQueue("?sort=oldest")).json()).cases.map(item => item.id), oldestIds);
});

test("combined queue filters report matching totals while preserving global counts and clamp empty results", async () => {
  const fixtures = [
    { name: "Fictional Cohort_100% A", status: "in_review", concern: "allergies" },
    { name: "Fictional Cohort_100% B", status: "in_review", concern: "allergies" },
    { name: "Fictional Cohort_100% New", status: "new", concern: "allergies" },
    { name: "Fictional Cohort_100% Other concern", status: "in_review", concern: "other" },
    { name: "Fictional CohortX100anything", status: "in_review", concern: "allergies" },
    { name: "Fictional Cohort_100% Completed", status: "completed", concern: "allergies" },
  ];
  const receipts = [];
  for (const fixture of fixtures) {
    const receipt = await create(submission({ patient: { displayName: fixture.name, contactPreference: "in_person", contact: "" }, answers: answers({ concern: fixture.concern }) }));
    receipts.push(receipt);
    if (fixture.status !== "new") {
      assert.equal((await detail.PATCH(request(review({ status: fixture.status }), { method: "PATCH" }), context(receipt.id))).status, 200);
    }
  }
  const query = new URLSearchParams({ q: "Cohort_100%", status: "in_review", outcome: "pharmacist", page: "99999" });
  const filtered = await (await getQueue(`?${query}`)).json();
  assert.equal(filtered.total, 6);
  assert.equal(filtered.matchedTotal, 2);
  assert.equal(filtered.page, 1);
  assert.equal(filtered.pageSize, 20);
  assert.deepEqual(filtered.counts, { new: 1, in_review: 4, completed: 1 });
  assert.deepEqual(new Set(filtered.cases.map(item => item.id)), new Set(receipts.slice(0, 2).map(item => item.id)));
  query.set("outcome", "outside_scope");
  const outside = await (await getQueue(`?${query}`)).json();
  assert.equal(outside.matchedTotal, 1);
  assert.deepEqual(outside.cases.map(item => item.id), [receipts[3].id]);
  query.set("outcome", "urgent");
  const empty = await (await getQueue(`?${query}`)).json();
  assert.deepEqual(empty.cases, []);
  assert.equal(empty.matchedTotal, 0);
  assert.equal(empty.page, 1);
  assert.equal(empty.total, 6);
  assert.deepEqual(empty.counts, filtered.counts);
  const all = await (await getQueue("?status=all&outcome=all")).json();
  assert.equal(all.matchedTotal, 6);
  assert.equal(all.cases.length, 6);
});

test("invalid page, sort and outcome filters reject before opening storage", async () => {
  const invalidPages = ["", "0", "-1", "1.5", "1e2", "Infinity", "NaN", "01", "100001", "999999999999999999999", "1; SELECT 1"];
  const invalidSorts = ["", "NEWEST", "created_at", "newest; SELECT 1"];
  const invalidOutcomes = ["prescribed", "PHARMACIST", "pharmacist' OR 1=1 --"];
  for (const [key, values] of [["page", invalidPages], ["sort", invalidSorts], ["outcome", invalidOutcomes]]) {
    for (const value of values) {
      const response = await getQueue(`?${new URLSearchParams({ [key]: value })}`);
      assert.equal(response.status, 400, `${key}=${value}`);
      privateResponse(response);
    }
  }
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("missing and malformed identifiers return 404 for reads and updates", async () => {
  for (const id of [randomUUID(), "../secret"]) {
    assert.equal((await detail.GET(request(undefined, { method: "GET" }), context(id))).status, 404);
    assert.equal((await detail.PATCH(request(review(), { method: "PATCH" }), context(id))).status, 404);
  }
});

test("cross-origin and non-JSON mutations are rejected before creating storage", async () => {
  assert.equal((await routes.POST(request(submission(), { headers: { Origin: "https://elsewhere.example" } }))).status, 403);
  assert.equal((await routes.POST(request(submission(), { headers: { "Sec-Fetch-Site": "cross-site" } }))).status, 403);
  assert.equal((await routes.POST(request(submission(), { headers: { "Content-Type": "text/plain" } }))).status, 415);
  assert.equal((await routes.GET(request(undefined, { method: "GET", headers: { Origin: "https://elsewhere.example" } }))).status, 403);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});

test("malformed and oversized streamed bodies are bounded without exposing health details", async () => {
  const malformed = await routes.POST(new Request("https://pharmacy.example/api/pharmacy/cases", { method: "POST", headers: { "Content-Type": "application/json" }, body: "private health text {" }));
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.text()).includes("private health text"), false);
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(24_000)); controller.enqueue(new Uint8Array(24_001)); }, cancel() { cancelled = true; } });
  const oversized = await routes.POST(new Request("https://pharmacy.example/api/pharmacy/cases", { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "1" }, body, duplex: "half" }));
  assert.equal(oversized.status, 413);
  privateResponse(oversized);
  assert.equal(cancelled, true);
  assert.equal(existsSync(process.env.PHARMACY_DATABASE_PATH), false);
});
