// Run against an isolated local demo: node scripts/verify-typed-browser.mjs [--report=path.json]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const requireQA = createRequire(path.resolve(process.env.PLAYWRIGHT_QA_DIR || ".", "package.json"));
const { chromium } = requireQA("playwright-core");
const base = new URL(process.env.QA_ORIGIN || "http://localhost:3001");
assert.equal(base.protocol, "http:");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const endpoint = new URL("/api/pharmacy/worksheets", base).href;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await context.newPage();
const button = name => page.getByRole("button", { name, exact: true });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
let ownedId;

async function save(name, expectedStatus = 200) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === endpoint && r.request().method() === "POST"),
    button(name).click(),
  ]);
  assert.equal(response.status(), expectedStatus, name);
  return response.json();
}

try {
  await page.goto(new URL("/prescriptions", base).href);
  await button("Load missing-route example").click();
  await button("Extract six fields").click();
  assert.equal(await page.locator("#rx-typed-route").inputValue(), "");
  assert.equal(await page.locator("#rx-typed-medicine").inputValue(), "Claritin Allergy 24 Hour");
  assert.match(await page.locator(".typed-rx-findings").innerText(), /Clarify the route/);
  await page.locator("#rx-allergies").fill("loratadine");
  await page.locator("#rx-current-meds").fill("Claritin");
  const first = await save("Save and check", 201);
  ownedId = first.id;
  const firstCheck = first.revisions[0].check;
  assert.equal(firstCheck.status, "incomplete");
  for (const term of ["route", "allergy", "current medication"]) {
    assert.ok(firstCheck.findings.some(message => message.includes(term)));
  }
  await page.locator("#rx-typed-route").fill("oral");
  await page.locator("#rx-allergies").fill("None reported");
  await page.locator("#rx-current-meds").fill("None reported");
  assert.equal(await button("Save reviewer decision").count(), 0);
  const draft = await save("Save draft revision");
  assert.equal(draft.revisions.length, 2);
  assert.ok(!draft.revisions[1].check);
  await page.reload();
  await page.getByText(/Revision 2 · Awaiting check/).first().waitFor();
  assert.equal(await page.locator("#rx-typed-route").inputValue(), "oral");
  assert.equal(await button("Save reviewer decision").count(), 0);
  const checked = await save("Save and check");
  assert.equal(checked.revisions.length, 2);
  assert.equal(checked.revisions[1].check.status, "review");
  assert.equal(checked.revisions[1].check.findings.length, 0);
  await page.getByRole("combobox").selectOption("finish simulated review");
  await page.getByLabel("Reviewer name", { exact: true }).fill("Fictional reviewer QA");
  await page.getByLabel("Rationale", { exact: true }).fill("Fictional source correction and profile confirmed.");
  await page.getByLabel("Follow-up", { exact: true }).fill("Document the simulated clarification.");
  const final = await save("Save reviewer decision");
  const second = final.revisions[1];
  assert.equal(second.decision.action, "finish simulated review");
  assert.equal(second.input.original, final.revisions[0].input.original);
  assert.ok(!second.input.original.includes("Route:"));

  const request = { id: ownedId, version: final.version, kind: "prescription", input: second.input };
  const stale = await context.request.post(endpoint, { data: { ...request, operation: "edit", version: final.version - 1 } });
  assert.equal(stale.status(), 409);
  const changed = await context.request.post(endpoint, { data: {
    ...request, operation: "decision", input: { ...second.input, medications: ["Claritin"] },
    action: "finish simulated review", reviewer: "Fictional QA", rationale: "Example", followUp: "Example",
  } });
  assert.equal(changed.status(), 409);
  await page.goto(new URL("/pharmacy", base).href);
  await page.getByRole("link", { name: "Prescription · " + ownedId.slice(0, 8), exact: true }).click();
  await page.getByText(/Revision 2 · Decision recorded/).first().waitFor();
  assert.equal(await page.locator("#rx-typed-route").inputValue(), "oral");
  const review = page.getByRole("region", { name: "Versioned pharmacist review" });
  await review.getByText("Revision 1 · Superseded", { exact: true }).click();
  assert.match(await review.innerText(), /Clarify the route/);
  await review.getByText("Revision 2 · Checked · finish simulated review", { exact: true }).click();
  assert.match(await review.innerText(), /Document the simulated clarification/);
  await page.waitForURL(url => url.searchParams.get("review") === ownedId);
  page.once("dialog", async dialog => {
    if (dialog.type() === "confirm" && dialog.message().startsWith("Delete this fictional worksheet")) await dialog.accept();
    else await dialog.dismiss();
  });
  const [deleted] = await Promise.all([
    page.waitForResponse(r => r.url() === endpoint && r.request().method() === "DELETE"),
    button("Delete fictional worksheet").click(),
  ]);
  assert.equal(deleted.status(), 200);
  const gone = await context.request.get(endpoint + "?id=" + ownedId);
  assert.equal(gone.status(), 404);
  ownedId = undefined;
  assert.deepEqual(errors, []);
  const report = {
    at: new Date().toISOString(), commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    browser: browser.version(), method: "Automated staff workflow with a fictional record in the isolated local demo.",
    firstRevision: { status: firstCheck.status, findings: firstCheck.findings },
    secondRevision: { status: second.check.status, originalRetained: true, reopenedFromDashboard: true, decision: second.decision.action },
    staleWriteStatus: stale.status(), changedInputDecisionStatus: changed.status(), deletionStatus: deleted.status(), afterDeletion: gone.status(),
  };
  const reportFile = process.argv.find(arg => arg.startsWith("--report="))?.slice("--report=".length);
  if (reportFile) {
    await mkdir(path.dirname(path.resolve(reportFile)), { recursive: true });
    await writeFile(reportFile, JSON.stringify(report, null, 2) + "\n");
  }
  console.log(JSON.stringify(report));
} finally {
  try {
    if (ownedId) {
      const response = await context.request.get(endpoint + "?id=" + ownedId);
      if (response.ok()) {
        const record = await response.json();
        assert.equal(record.id, ownedId);
        await context.request.delete(endpoint, { data: { id: ownedId, version: record.version } });
      }
    }
  } finally {
    await browser.close();
  }
}
