// Run against the local demo only. Set PLAYWRIGHT_QA_DIR to the directory with
// playwright-core installed and CHROME_PATH if Chrome is outside its Windows default.
// node scripts/verify-pathway-browser.mjs [--smoke] [--report=path/to/report.json]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const requireQA = createRequire(path.resolve(process.env.PLAYWRIGHT_QA_DIR || ".", "package.json"));
const { chromium } = requireQA("playwright-core");
const base = new URL(process.env.QA_ORIGIN || "http://localhost:3001");
assert.equal(base.protocol, "http:");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const runs = process.argv.includes("--smoke") ? 2 : 20;
const reportFile = process.argv.find(arg => arg.startsWith("--report="))?.slice("--report=".length);
const staffViewport = { width: 1280, height: 900 };
const mobileViewport = { width: 390, height: 844 };
const expectedSource = "https://ocpinfo.com/pharmacy-professionals/expanded-scope-of-practice/minor-ailments/";
const endpoint = "/api/pharmacy/worksheets";

async function pairedResponse(page, method, pathname, act) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === pathname),
    act(),
  ]);
  assert.ok(response.ok(), method + " " + pathname + " returned " + response.status());
  return response;
}

async function checkWidth(page) {
  const sizes = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  assert.ok(sizes.content <= sizes.viewport, "Horizontal overflow: " + JSON.stringify(sizes));
}

// Confirm that activating the real source link by keyboard opens the official
// destination. External site load time is outside the application timing.
async function openSource(page, link) {
  assert.equal(await link.getAttribute("href"), expectedSource);
  await link.focus();
  const [tab] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("Enter")]);
  try {
    await tab.waitForURL(url => url.href === expectedSource, { waitUntil: "commit" });
    return tab.url();
  } finally {
    await tab.close();
  }
}

async function deleteOwnWorksheet(page, id) {
  await page.waitForURL(url => url.searchParams.get("review") === id);
  page.once("dialog", async dialog => {
    if (dialog.type() === "confirm" && dialog.message().startsWith("Delete this fictional worksheet")) await dialog.accept();
    else await dialog.dismiss();
  });
  const deleted = await pairedResponse(page, "DELETE", endpoint, () => page.getByRole("button", { name: "Delete fictional worksheet" }).click());
  assert.deepEqual(await deleted.json(), { deleted: true });
  await page.waitForURL(url => url.pathname === "/pharmacy");
}

// QA_SQLITE_PATH must identify the disposable database used by this demo server.
// A new receipt ID, receipt reference, unique submission key and name all identify
// the test-owned row before its deletion. No other intake or history is changed.
async function verifyHandoff(patient, answers, summary) {
  const dbPath = process.env.QA_SQLITE_PATH;
  assert.ok(path.isAbsolute(dbPath) && existsSync(dbPath), "Supply an existing isolated demo SQLite database.");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  const fictionalName = "Pathway Demo " + randomUUID().slice(0, 8);
  let receipt, submissionKey, reviewId, reviewer;
  try {
    await patient.getByLabel(/Fictional patient name/).fill(fictionalName);
    await patient.getByLabel("Contact preference").selectOption("email");
    await patient.getByLabel(/Fictional email address/).fill("pathway-demo@example.com");
    await patient.getByRole("checkbox", { name: /Send these fictional details/ }).check();
    const sent = await pairedResponse(patient, "POST", "/api/pharmacy/cases", () => patient.getByRole("button", { name: /Send to pharmacy dashboard/ }).click());
    assert.equal(sent.status(), 201);
    receipt = (await sent.json()).receipt;
    submissionKey = sent.request().postDataJSON().submissionKey;
    await patient.getByRole("heading", { name: "Your assessment is in the demo dashboard." }).waitFor();
    assert.ok(db.prepare("SELECT 1 FROM pharmacy_cases WHERE id=? AND reference=? AND submission_key=? AND display_name=?")
      .get(receipt.id, receipt.reference, submissionKey, fictionalName), "Verify test intake exists in the selected demo database.");
    reviewer = await browser.newPage({ viewport: staffViewport });
    await reviewer.goto(new URL("/pharmacy", base).href);
    await reviewer.getByRole("searchbox", { name: "Search by name, reference or concern" }).fill(receipt.reference);
    await reviewer.getByRole("button", { name: new RegExp(fictionalName) }).click();
    await reviewer.getByRole("heading", { name: fictionalName, exact: true }).waitFor();
    assert.ok((await reviewer.locator(".ph-record-meta").innerText()).includes("Email"));
    assert.equal(await reviewer.locator(".ph-record-meta .ph-contact").innerText(), "pathway-demo@example.com");
    await reviewer.getByRole("tab", { name: /Assessment answers/ }).click();
    const caseAnswers = await reviewer.locator(".ph-answer-section dd").allTextContents();
    assert.deepEqual(caseAnswers.sort(), summary.map(item => item.value).sort());
    const savedCase = await (await reviewer.request.get(new URL("/api/pharmacy/cases/" + receipt.id, base).href)).json();
    assert.deepEqual(Object.fromEntries(savedCase.case.answers.map(a => [a.questionId, a.value])), answers);
    const audit = savedCase.case.intakeProvenance;
    const expected = summary.map(item => item.questionId).concat("result/" + savedCase.case.result.kind);
    assert.deepEqual(audit.verifiedSteps.map(step => step.output), expected);
    assert.ok(audit.verifiedSteps.every(step => step.mode === "demo" && !step.provider));
    await reviewer.getByText("Intake processing history", { exact: true }).click();
    assert.ok(await reviewer.getByText(new RegExp("Verified " + expected.length + " of " + expected.length)).isVisible());
    await reviewer.getByRole("tab", { name: /Review & history/ }).click();
    await reviewer.getByRole("link", { name: "Open pathway worksheet for this intake" }).click();
    const fields = reviewer.getByRole("region", { name: "Staff assessment observations" }).getByRole("combobox");
    await fields.first().waitFor();
    assert.deepEqual(await fields.evaluateAll(els => els.map(el => el.value)), ["rhinitis", "yes", "yes", "unknown", "unknown", "unknown"]);
    assert.deepEqual(await reviewer.locator(".pw-source dd").allTextContents(), summary.map(item => item.value));
    for (const [i, value] of ["no", "yes", "yes"].entries()) await fields.nth(i + 3).selectOption(value);
    const saved = await pairedResponse(reviewer, "POST", endpoint, () => reviewer.getByRole("button", { name: "Save and check" }).click());
    assert.equal(saved.status(), 201);
    const record = await saved.json();
    reviewId = record.id;
    assert.equal(record.sourceCaseId, receipt.id);
    assert.equal(record.revisions.at(-1).check.status, "options");
    const action = "finish simulated review";
    const rationale = "Reviewed the fictional seasonal symptom history and source.";
    const followUp = "Discuss the fictional worksheet findings at follow-up.";
    const decisionForm = reviewer.getByRole("group", { name: "Record your simulated decision" });
    await decisionForm.getByRole("combobox").selectOption(action);
    await decisionForm.getByLabel("Reviewer name").fill("Demo Reviewer");
    await decisionForm.getByLabel("Rationale").fill(rationale);
    await decisionForm.getByLabel("Follow-up").fill(followUp);
    await pairedResponse(reviewer, "POST", endpoint, () => reviewer.getByRole("button", { name: "Save reviewer decision" }).click());
    await reviewer.reload();
    const summaryControl = reviewer.locator(".cap-review summary").filter({ hasText: action });
    await summaryControl.click();
    const historyText = await summaryControl.locator("..").innerText();
    for (const text of ["Demo Reviewer", rationale, followUp]) assert.ok(historyText.includes(text));
    await fields.nth(3).selectOption("yes");
    await reviewer.getByRole("status").filter({ hasText: "Run a fresh check" }).waitFor();
    assert.equal(await reviewer.getByRole("button", { name: "Save reviewer decision" }).count(), 0);
    const rechecked = await pairedResponse(reviewer, "POST", endpoint, () => reviewer.getByRole("button", { name: "Save and check" }).click());
    const revisions = (await rechecked.json()).revisions;
    assert.equal(revisions.length, 2);
    assert.equal(revisions[0].decision.action, action);
    assert.equal(revisions[1].check.status, "referral");
    assert.ok(!revisions[1].decision);
    return { submitted: true, patientFieldsMatched: true, originalAnswersMatched: Object.keys(answers).length,
      verifiedIntakeSteps: audit.verifiedSteps.length, screeningVersion: audit.screeningVersion, referenceVersion: audit.referenceVersion,
      sourceIntakeLinked: true, savedDecisionReloaded: true, warningEditRequiredFreshCheck: true, revisions: 2 };
  } finally {
    try {
      if (reviewId) await deleteOwnWorksheet(reviewer, reviewId);
      if (receipt && submissionKey) {
        assert.ok(db.prepare("SELECT 1 FROM pharmacy_cases WHERE id=? AND reference=? AND submission_key=? AND display_name=?")
          .get(receipt.id, receipt.reference, submissionKey, fictionalName));
        reviewer ??= await browser.newPage({ viewport: staffViewport });
        await reviewer.goto(new URL("/pharmacy?case=" + receipt.id, base).href);
        await reviewer.getByRole("heading", { name: fictionalName, exact: true }).waitFor();
        await reviewer.getByRole("tab", { name: /Review & history/ }).click();
        reviewer.once("dialog", dialog => dialog.type() === "confirm" && dialog.message().includes(receipt.reference)
          ? dialog.accept() : dialog.dismiss());
        await pairedResponse(reviewer, "DELETE", "/api/pharmacy/cases/" + receipt.id,
          () => reviewer.getByRole("button", { name: "Delete fictional intake" }).click());
        const gone = await reviewer.request.get(new URL("/api/pharmacy/cases/" + receipt.id, base).href);
        assert.equal(gone.status(), 404, "Staff deletion removes this fictional intake.");
      }
    } finally {
      await reviewer?.close();
      db.close();
    }
  }
}

async function patientIntake() {
  const context = await browser.newContext({ viewport: mobileViewport, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const answers = {
    emergency: "no", age: "18to64", ontario: "yes", concern: "allergies",
    symptoms: "Sneezing and an itchy nose", duration: "Three days and staying the same",
    severity: "mild", warnings: "no", details: "Mild seasonal sneezing after pollen exposure",
    pregnancy: "no", medicines: "None", allergies: "None known", conditions: "None", tried: "Nothing yet",
  };
  try {
    const config = await pairedResponse(page, "GET", "/api/assessment", () => page.goto(new URL("/assessment", base).href));
    assert.equal((await config.json()).mode, "demo", "Use an isolated local demo with the Jev API key disabled.");
    await checkWidth(page);
    const consent = page.getByRole("checkbox").first();
    await consent.focus();
    await page.keyboard.press("Space");
    assert.equal(await consent.isChecked(), true);
    await page.keyboard.press("Tab");
    const start = page.getByRole("button", { name: "Start my assessment" });
    assert.ok(await start.evaluate(el => el === document.activeElement), "Tab moves from consent to start.");
    const turn = async act => (await pairedResponse(page, "POST", "/api/assessment", act)).json();
    let reply = await turn(() => page.keyboard.press("Enter"));
    const completed = [];
    while (reply.question) {
      const { id, kind, options } = reply.question;
      assert.ok(Object.hasOwn(answers, id) && !completed.includes(id), "Unexpected or repeated question: " + id);
      if (id === "concern") await page.getByRole("searchbox", { name: "Find a concern" }).fill("allerg");
      if (kind === "choice") {
        const label = options.find(option => option.value === answers[id]).label;
        const control = page.locator(".assessment-current-message").getByRole("button", { name: label, exact: true });
        await control.focus();
        reply = await turn(() => page.keyboard.press("Enter"));
      } else {
        const control = page.locator("#assessment-answer");
        if (id === "symptoms") {
          await control.fill("???");
          const retry = await turn(() => control.press("Enter"));
          assert.equal(retry.retryAnswer, true);
          assert.equal(retry.question.id, id);
          await control.fill("Sneezing in the garden before correcting this answer");
          await turn(() => control.press("Enter"));
          await page.getByRole("button", { name: "Change my previous answer" }).click();
          assert.equal(await control.inputValue(), "Sneezing in the garden before correcting this answer");
        }
        await control.fill(answers[id]);
        reply = await turn(() => control.press("Enter"));
      }
      completed.push(id);
    }
    assert.equal(reply.result.kind, "pharmacist");
    assert.deepEqual(completed.slice().sort(), Object.keys(answers).sort());
    await page.getByRole("heading", { name: reply.result.title, exact: true }).waitFor();
    await page.getByRole("heading", { name: "Learn more from official sources" }).waitFor();
    await checkWidth(page);
    const source = await openSource(page, page.locator(".assessment-sources a").first());
    const handoff = process.env.QA_SQLITE_PATH ? await verifyHandoff(page, answers, reply.summary) : { submitted: false };
    return { viewport: mobileViewport, questionsAnswered: completed.length, engineMode: reply.mode, outcome: reply.result.kind, reachedSource: source, horizontalOverflow: false, consentAndStartKeyboard: true, clarifiedAndCorrectedAnswer: true, handoff };
  } finally {
    await context.close();
  }
}

const variants = [
  { warning: "no", history: "yes", adult: "yes", expected: "options" },
  { warning: "no", history: "unknown", adult: "yes", expected: "incomplete" },
  { warning: "yes", history: "yes", adult: "yes", expected: "referral" },
  { warning: "no", history: "yes", adult: "no", expected: "outside_scope" },
];
async function staffCheck(page, index) {
  const scenario = variants[index % variants.length];
  const condition = (index + Math.floor(index / variants.length)) % 2 ? "cold_sores" : "rhinitis";
  const values = [condition, scenario.adult, "yes", scenario.warning, "yes", scenario.history];
  const mobile = index === 0;
  await page.setViewportSize(mobile ? mobileViewport : staffViewport);
  const start = performance.now();
  await page.goto(new URL("/pharmacy/pathways", base).href);
  const form = page.getByRole("region", { name: "Staff assessment observations" });
  const fields = form.getByRole("combobox");
  await fields.first().waitFor();
  assert.equal(await fields.count(), values.length);
  const save = page.getByRole("button", { name: "Save and check" });
  // Hydration enables the actions after the page assigns a fresh worksheet ID.
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(el => el.textContent === "Save and check" && !el.disabled));
  if (mobile) {
    await fields.first().focus();
    for (const [i, value] of values.entries()) {
      const field = fields.nth(i);
      assert.ok(await field.evaluate(el => el === document.activeElement));
      const selectedLabel = await field.locator('option[value="' + value + '"]').innerText();
      await page.keyboard.press("Home");
      if (value !== "unknown") await page.keyboard.type(selectedLabel);
      assert.equal(await field.inputValue(), value);
      await page.keyboard.press("Tab");
    }
    await page.keyboard.press("Tab"); // Skip the optional draft action.
    assert.ok(await save.evaluate(el => el === document.activeElement));
  } else {
    for (const [i, value] of values.entries()) await fields.nth(i).selectOption(value);
  }
  const response = await pairedResponse(page, "POST", endpoint, () => mobile ? page.keyboard.press("Enter") : save.click());
  assert.equal(response.status(), 201, "Cleanup is limited to a new worksheet.");
  const record = await response.json();
  const checked = page.locator(".cap-review > div > strong").first();
  try {
    await checked.waitFor();
    assert.equal(await checked.innerText(), scenario.expected.replaceAll("_", " "));
    const durationMs = Math.round(performance.now() - start);
    assert.deepEqual(record.revisions.at(-1).input, {
      condition, adult: scenario.adult, ontario: "yes", warning: scenario.warning, typical: "yes", historyClear: scenario.history,
    });
    assert.equal(record.revisions.at(-1).check.status, scenario.expected);
    await checkWidth(page);
    let source;
    if (mobile) source = await openSource(page, page.locator('.cap-review [aria-label="Supporting references"] a').first());
    return { run: index + 1, condition, expectedStatus: scenario.expected, durationMs, viewport: mobile ? "390x844" : "1280x900", ...(source && { keyboardEntryAndSubmit: true, reachedSource: source }) };
  } finally {
    await deleteOwnWorksheet(page, record.id);
  }
}

try {
  const patient = await patientIntake();
  const staff = await browser.newPage({ viewport: staffViewport });
  const timings = [];
  for (let i = 0; i < runs; i++) timings.push(await staffCheck(staff, i));
  const sorted = timings.map(run => run.durationMs).sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const report = {
    at: new Date().toISOString(), commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    sourceChangesAtRun: Boolean(execFileSync("git", ["status", "--porcelain", "--", "app", "lib", "scripts"], { encoding: "utf8" }).trim()),
    browser: browser.version(), patient, staff: {
      method: "One headless Chromium session against the local Next.js demo. Each sequential run starts with navigation to an empty staff worksheet and ends when its server-checked result appears. Includes UI entry, submission, local storage and rendering. Excludes human think time, source navigation and worksheet deletion. These timings measure automation, not participant usability.",
      count: runs, within20Seconds: sorted.filter(ms => ms <= 20_000).length,
      medianMs: (sorted[middle - 1] + sorted[middle]) / 2, maxMs: sorted.at(-1),
      deletedNewWorksheets: timings.length, timings,
    },
  };
  if (reportFile) {
    await mkdir(path.dirname(path.resolve(reportFile)), { recursive: true });
    await writeFile(reportFile, JSON.stringify(report, null, 2) + "\n");
  }
  console.log(JSON.stringify({ patient, count: runs, medianMs: report.staff.medianMs, maxMs: report.staff.maxMs, deleted: timings.length }));
} finally {
  await browser.close();
}
