import {
  CaseSaveRequestSchema,
  CaseSummarySchema,
  SavedCaseSchema,
  type CaseSaveRequest,
  type CaseSummary,
  type SavedCase,
} from "./case-contracts";
import { runAssessmentAgent, runPrescriptionAgent } from "./demo-agents";

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Identical normalized input identity for SQLite and browser-only storage. */
export function caseInputIdentity(raw: CaseSaveRequest): string {
  const input = CaseSaveRequestSchema.parse(raw);
  return canonicalJson({ schemaVersion: 1, input });
}

/** Rebuild every draft from the confirmed input, never a caller-supplied result. */
export function createCaseRecord(raw: CaseSaveRequest, createdAt = new Date().toISOString()): SavedCase {
  const input = CaseSaveRequestSchema.parse(raw);
  const metadata = { id: input.id, version: 1, synthetic: true, createdAt };
  if (input.action === "save-assessment") {
    const result = runAssessmentAgent(input.answers);
    return SavedCaseSchema.parse({ ...metadata, kind: "assessment", title: result.condition?.label ?? "Synthetic assessment draft", status: result.status, answers: input.answers, result });
  }
  const result = runPrescriptionAgent(input.transcript);
  const title = `Prescription review · ${result.fields.medication ?? "unresolved medication"}`.slice(0, 120);
  return SavedCaseSchema.parse({ ...metadata, kind: "prescription", title, status: input.decision, transcript: input.transcript, result, review: { decision: input.decision, reason: input.reason } });
}

/** Lists expose metadata only; answers and transcript stay in the full record. */
export function summarizeCase(record: SavedCase): CaseSummary {
  return CaseSummarySchema.parse({ id: record.id, version: record.version, synthetic: true, createdAt: record.createdAt, title: record.title, kind: record.kind, status: record.status });
}
