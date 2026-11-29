// Use the same isolated local Chromium environment as verify-typed-browser.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const requireQA = createRequire(path.resolve(process.env.PLAYWRIGHT_QA_DIR || ".", "package.json"));
const { chromium } = requireQA("playwright-core");
const base = new URL(process.env.QA_ORIGIN || "http://localhost:3001");
assert.equal(base.protocol, "http:");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const api = new URL("/api/pharmacy/worksheets", base).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const page = await browser.newPage();
const owned = [];
const button = name => page.getByRole("button", {name, exact: true});
const reportPath = process.argv.find(arg => arg.startsWith("--report="))?.slice("--report=".length);
const sourceFiles = [
  "app/api/pharmacy/worksheets/route.ts", "app/components/capstone-review.tsx", "app/prescriptions/typed-prescription.tsx",
  "lib/capstone/draft.ts", "lib/capstone/pathways.ts", "lib/capstone/review-types.ts", "lib/capstone/review.ts",
  "lib/capstone/rx.ts", "lib/pharmacy/store.ts", "lib/pharmacy/postgres-store.ts", "scripts/verify-linked-draft-browser.mjs",
];
const hashes = Object.fromEntries(sourceFiles.map(file => [
  file, createHash("sha256").update(readFileSync(file, "utf8").replaceAll("\r\n", "\n")).digest("hex"),
]));
let evidence;

async function submit(label, expected) {
  const result = page.waitForResponse(r => r.url() === api && r.request().method() === "POST");
  await button(label).click();
  const response = await result;
  assert.equal(response.status(), expected, await response.text());
  return response.json();
}
async function decide(action) {
  const form = page.getByRole("region", {name: "Versioned pharmacist review"});
  await form.getByRole("combobox").selectOption(action);
  await form.getByLabel("Reviewer name").fill("Fictional workflow tester");
  await form.getByLabel("Rationale").fill("Reviewed the synthetic scenario for this exercise.");
  await form.getByLabel("Follow-up").fill("Document the simulated follow-up.");
  return submit("Save reviewer decision", 200);
}
async function openEligible() {
  await page.goto(new URL("/pharmacy/pathways",base).href);
  const fields = page.getByRole("region", {name: "Staff assessment observations"}).getByRole("combobox");
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(el => el.textContent === "Save and check" && !el.disabled));
  for (const [i, value] of ["rhinitis", "yes", "yes", "no", "yes", "yes"].entries()) await fields.nth(i).selectOption(value);
  const record = await submit("Save and check", 201);
  owned.unshift(record.id);
  assert.equal(record.revisions[0].check.status, "options");
  return record;
}

try {
  const parent = await openEligible();
  const decided = await decide("create simulated prescription draft");
  const draftId = decided.revisions[0].decision.draftId;
  owned.unshift(draftId);
  await page.waitForURL(url => url.pathname === "/prescriptions" && url.searchParams.get("review") === draftId);
  const medicine = page.locator("#rx-typed-medicine");
  await page.waitForFunction(() => document.querySelector("#rx-typed-medicine")?.value === "Cetirizine");
  for (const key of ["strength", "dose", "route", "frequency", "quantity"]) assert.equal(await page.locator("#rx-typed-"+key).inputValue(), "");
  assert.equal(await button("Save reviewer decision").count(), 0);
  assert.equal(await page.getByRole("link", {name: "Source assessment · revision 1"}).getAttribute("href"), "/pharmacy/pathways?review="+parent.id+"#revision-1");
  const pending = await submit("Save and check", 200);
  assert.equal(pending.revisions[0].check.status, "incomplete");
  const choices = page.getByRole("region", {name: "Versioned pharmacist review"}).getByRole("combobox").locator("option");
  assert.equal(await choices.filter({hasText: "finish simulated review"}).count(), 0);

  await medicine.fill("Reactine");
  for (const [key,value] of Object.entries({strength:"5 mg", dose:"1 tablet", route:"oral", frequency:"once daily", quantity:"7 tablets"}))
    await page.locator("#rx-typed-"+key).fill(value);
  await page.locator("#rx-allergies").fill("None reported");
  await page.locator("#rx-current-meds").fill("None reported");
  const checked = await submit("Save and check", 200);
  assert.equal(checked.revisions.at(-1).check.status, "review");
  const result = await decide("finish simulated review");
  assert.equal(result.id, draftId);
  await page.reload();
  await page.getByText(/Revision 2 · Checked · finish simulated review/).waitFor();
  assert.equal(await medicine.inputValue(), "Reactine");
  const conflict = await page.request.delete(api, {data: {id: parent.id, version: decided.version}});
  assert.equal(conflict.status(), 409);
  await openEligible();
  const noRx = await decide("no prescription");
  assert.equal(noRx.revisions.at(-1).decision.draftId, undefined);
  evidence = {
    checkedAt:new Date().toISOString(), baseCommit:execFileSync("git", ["rev-parse","HEAD"], {encoding:"utf8"}).trim(),
    versionMethod:"Post-freeze working tree. SHA-256 hashes use LF-normalized source text.", sourceSha256:hashes,
    browser:browser.version(), storage:"local SQLite", pathwayRule:parent.revisions[0].check.version,
    prescriptionRule:checked.revisions.at(-1).check.version,
    sourceRevision:result.sourceAssessment.revision, draftRevision:result.revisions.at(-1).number,
    emptyDirectionsOnCreation:true, incompleteCompletionBlocked:true, reloadedReviewedDraft:true,
    blockedParentDeletion:conflict.status(), noPrescriptionCreatedNoDraft:true,
  };
  console.log("PASS: eligible assessment → linked draft, incomplete completion blocked, verified decision survives reload, parent deletion protected, no-prescription path produces no draft.");
} finally {
  try {
    for (const id of owned) {
      const response = await page.request.get(api+"?id="+id);
      if (response.status() === 404) continue;
      const record = await response.json();
      const deleted = await page.request.delete(api, {data: {id, version: record.version}});
      assert.equal(deleted.status(), 200, "Cleanup failed for the locally created worksheet "+id);
      assert.equal((await page.request.get(api+"?id="+id)).status(), 404);
    }
    if (reportPath && evidence) writeFileSync(reportPath, JSON.stringify({...evidence, ownWorksheetsRemoved:owned.length}, null, 2)+"\n");
  } finally { await browser.close(); }
}
