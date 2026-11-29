import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { PharmacyError } from "../pharmacy/validation";
import { evaluatePathway, isPathwayInput, PATHWAY_RULE_VERSION } from "./pathways";
import { verifyRx, isRxInput, EMPTY_RX, RX_RULE_VERSION } from "./rx";
import { unresolvedDraftInputs } from "./draft";
import { decisionActions } from "./review-types";
import type { Check, Decision, ReviewRecord } from "./review-types";

export const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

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

export function prescriptionDraftFor(record: ReviewRecord): ReviewRecord {
  const revision = record.revisions.at(-1);
  const draftId = revision?.decision?.draftId;
  if (record.kind !== "assessment" || !draftId || !revision || !isPathwayInput(revision.input))
    throw new PharmacyError("Check the eligible assessment before creating a simulated draft.", 409);
  const result = evaluatePathway(revision.input);
  if (revision.check?.version !== result.ruleVersion || result.status !== "options" || result.options.length !== 1)
    throw new PharmacyError("Run the current pathway check before creating a simulated draft.", 409);
  const ingredient = result.options[0];
  return {
    id: draftId, kind: "prescription", version: 1,
    ...(record.sourceCaseId && { sourceCaseId: record.sourceCaseId }),
    sourceAssessment: { id: record.id, revision: revision.number, ingredient, sources: revision.check.sources },
    revisions: [{ number: 1, at: revision.decision!.at, input: {
      original: "Medicine: " + ingredient, fields: { ...EMPTY_RX, medicine: ingredient }, allergies: [], medications: [],
    } }],
  };
}

export function requireCurrentDraftSource(draft: ReviewRecord, parent: ReviewRecord | null) {
  const latest = parent?.revisions.at(-1);
  if (!draft.sourceAssessment || parent?.id !== draft.sourceAssessment.id ||
      !latest || latest.number !== draft.sourceAssessment.revision || latest.decision?.draftId !== draft.id ||
      latest.check?.version !== PATHWAY_RULE_VERSION || latest.check.status !== "options")
    throw new PharmacyError("The source assessment has changed. Reopen it and review its current revision before finishing a new draft.", 409);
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
  if (body.sourceAssessment != null) throw new PharmacyError("A simulated prescription draft must start from its assessed pathway.");
  if (body.sourceCaseId != null && (!validId(body.sourceCaseId) || (kind !== "assessment" && current?.sourceCaseId !== body.sourceCaseId)))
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
  const currentRuleVersion = kind === "assessment" ? PATHWAY_RULE_VERSION : RX_RULE_VERSION;
  const outdated = !!revision?.check && revision.check.version !== currentRuleVersion;
  if (operation === "decision") {
    if (changed || outdated || !revision?.check || revision.decision)
      throw new PharmacyError("Check this revision before recording a decision.", 409);
    if (!decisionActions(kind, revision.check, !!record.sourceAssessment).includes(body.action as Decision["action"]))
      throw new PharmacyError("Choose a decision available for this check. Resolve incomplete information before finishing.", 409);
    revision.decision = {
      action: body.action as Decision["action"],
      ...(body.action === "create simulated prescription draft" && { draftId: randomUUID() }),
      reviewer: reviewer || requiredText(body.reviewer, 100),
      rationale: requiredText(body.rationale, 2000),
      followUp: requiredText(body.followUp, 2000),
      at: now,
    };
  } else if (operation === "check" || operation === "edit") {
    if (changed || (operation === "check" && outdated)) {
      revision = { number: record.revisions.length + 1, at: now, input };
      record.revisions.push(revision);
    }
    if (!revision) throw new PharmacyError("Missing revision.");
    if (operation === "check" && !revision.check) {
      revision.check = checkWithReferences(kind, input, now);
      const source = record.sourceAssessment;
      if (source && isRxInput(input)) {
        const unresolved = unresolvedDraftInputs(source.ingredient, input);
        if (unresolved.length) revision.check.status = "incomplete";
        revision.check.findings.push(...unresolved);
        revision.check.sources.push(...source.sources.filter(s => !revision!.check!.sources.some(existing => existing.url === s.url)));
      }
    } else if (!changed) throw new PharmacyError("This revision has already been saved.", 409);
  } else throw new PharmacyError("Unknown worksheet action.");
  record.version++;
  return record;
}
