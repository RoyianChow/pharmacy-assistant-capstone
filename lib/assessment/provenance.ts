import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Answer, AssessmentResult, ChatResponse, IntakeProvenance, IntakeStep, ProviderRun } from "./types";

const screeningVersion = "intake-2026-11-29.1";
const referenceVersion = "intake-sources-2026-11-29.1";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const localProcess = process as NodeJS.Process & { pharmacyDemoReceiptKey?: Buffer };

function signingKey() {
  // Derive a purpose-specific key from the existing shared, server-only deployment secret.
  const secret = process.env.NEON_AUTH_COOKIE_SECRET?.trim();
  if (secret && secret.length >= 32) return createHmac("sha256", secret).update("pharmacy/intake-receipt/v1").digest();
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return undefined;
  return localProcess.pharmacyDemoReceiptKey ??= randomBytes(32);
}

function signature(key: Buffer, session: string, answers: Answer[], payload: string) {
  // Bind the receipt to this submission, exact ordered answer prefix, and emitted step.
  const sequence = answers.map(({ questionId, value }) => [questionId, value]);
  return createHmac("sha256", key).update(JSON.stringify([session.toLowerCase(), sequence, payload])).digest();
}

export function issueStepReceipt(session: unknown, answers: Answer[], response: ChatResponse, provider?: ProviderRun) {
  if (typeof session !== "string" || !uuid.test(session) || response.retryAnswer) return undefined;
  const key = signingKey();
  const output = response.question ? response.question.id : response.result && "result/" + response.result.kind;
  if (!key || !output) return undefined;
  const step: IntakeStep = {
    index: answers.length, output, mode: response.mode, at: new Date().toISOString(), intakeVersion: screeningVersion,
    ...(provider && { provider }),
  };
  const payload = Buffer.from(JSON.stringify(step)).toString("base64url");
  return payload + "." + signature(key, session, answers, payload).toString("base64url");
}

export function intakeProvenance(session: string, answers: Answer[], result: AssessmentResult, receipts: unknown): IntakeProvenance {
  const verifiedSteps: IntakeStep[] = [];
  const expectedSteps = answers.length + 1;
  const key = signingKey();
  if (key && Array.isArray(receipts) && receipts.length === expectedSteps) {
    for (const [index, receipt] of receipts.entries()) {
      if (typeof receipt !== "string" || receipt.length > 1024) continue;
      const parts = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(receipt);
      if (!parts) continue;
      const expected = signature(key, session, answers.slice(0, index), parts[1]);
      if (!timingSafeEqual(expected, Buffer.from(parts[2], "base64url"))) continue;
      // The signature authenticates our own serialized object before parsing.
      const step = JSON.parse(Buffer.from(parts[1], "base64url").toString()) as IntakeStep;
      const output = index === answers.length ? "result/" + result.kind : answers[index].questionId;
      if (step.index === index && step.output === output) verifiedSteps.push(step);
    }
  }
  return { screeningVersion, referenceVersion, expectedSteps, verifiedSteps };
}
