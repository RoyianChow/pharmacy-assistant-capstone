import { isDeepStrictEqual } from "node:util";
import { PharmacyError } from "../pharmacy/validation";
import { evaluatePathway, isPathwayInput } from "./pathways";
import { verifyRx, isRxInput } from "./rx";
import type { Check, Decision, ReviewRecord } from "./review-types";

export const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const actions: Decision["action"][] = ["request clarification", "refer", "finish simulated review"];

function requiredText(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new PharmacyError("Enter a reviewer, rationale and follow-up within the field limits.");
  return value.trim();
}

function runCheck(kind: string, input: unknown, at: string): Check {
  const engine = "Deterministic rules (no model or prompt)";
  if (kind === "assessment" && isPathwayInput(input)) {
    const r = evaluatePathway(input);
    return {
      status: r.status,
      findings: [r.reason, ...r.options],
      sources: r.sources,
      unchecked: [],
      version: r.ruleVersion,
      engine,
      at,
    };
  }
  if (kind === "prescription" && isRxInput(input)) {
    const r = verifyRx(input.fields, input.allergies, input.medications);
    return {
      status: r.status,
      findings: r.findings.map((f) => f.message),
      sources: r.references.map((s) => ({ ...s, version: r.sourceDate })),
      unchecked: r.unchecked,
      version: r.ruleVersion,
      engine,
      at,
    };
  }
  throw new PharmacyError("The worksheet contains invalid inputs.");
}

function checkWithReferences(kind: string, input: unknown, at: string) {
  const check = runCheck(kind, input, at);
  if (!check.sources.length || check.sources.some((s) => !s.title || !s.url?.startsWith("https://"))) {
    throw new PharmacyError(
      "A supporting reference is unavailable. Restore the source before recording this check.",
      503,
    );
  }
  return check;
}

export function updateWorksheet(
  current: ReviewRecord | null,
  body: Record<string, unknown>,
  reviewer: string | null,
): ReviewRecord {
  const { id, kind, input, operation, version } = body;
  if (
    !validId(id) ||
    (kind !== "prescription" && kind !== "assessment") ||
    !Number.isSafeInteger(version)
  )
    throw new PharmacyError("Invalid worksheet.");
  if ((current?.version ?? 0) !== version || (current && current.kind !== kind))
    throw new PharmacyError(
      "A newer version exists. Reopen the saved worksheet before making another change.",
      409,
    );
  if (!(kind === "assessment" ? isPathwayInput(input) : isRxInput(input)))
    throw new PharmacyError("Check the worksheet input.");
  if (body.sourceCaseId != null && (kind !== "assessment" || !validId(body.sourceCaseId)))
    throw new PharmacyError("Invalid linked intake.");
  const record: ReviewRecord = current
    ? structuredClone(current)
    : {
        id,
        kind,
        version: 0,
        revisions: [],
        ...(validId(body.sourceCaseId) && { sourceCaseId: body.sourceCaseId }),
      };
  const now = new Date().toISOString();
  let revision = record.revisions.at(-1);
  const changed = !revision || !isDeepStrictEqual(revision.input, input);
  if (operation === "decision") {
    if (changed || !revision?.check || revision.decision)
      throw new PharmacyError("Check this revision before recording a decision.", 409);
    if (!actions.includes(body.action as Decision["action"]))
      throw new PharmacyError("Choose a reviewer decision.");
    revision.decision = {
      action: body.action as Decision["action"],
      reviewer: reviewer || requiredText(body.reviewer, 100),
      rationale: requiredText(body.rationale, 2000),
      followUp: requiredText(body.followUp, 2000),
      at: now,
    };
  } else if (operation === "check" || operation === "edit") {
    if (changed) {
      revision = { number: record.revisions.length + 1, at: now, input };
      record.revisions.push(revision);
    }
    if (!revision) throw new PharmacyError("Missing revision.");
    if (operation === "check" && !revision.check) revision.check = checkWithReferences(kind, input, now);
    else if (!changed) throw new PharmacyError("This revision has already been saved.", 409);
  } else throw new PharmacyError("Unknown worksheet action.");
  record.version++;
  return record;
}
