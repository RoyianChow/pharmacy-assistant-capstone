import { z } from "zod";
import {
  AssessmentResponseSchema,
  IntakeAnswersSchema,
  PrescriptionResponseSchema,
} from "./contracts";

export const CaseIdSchema = z.uuid();
export const ReviewDecisionSchema = z.enum([
  "request-information",
  "verify-prescriber",
  "needs-pharmacist",
]);
export type ReviewDecision = z.infer<typeof ReviewDecisionSchema>;

const caseMetadata = {
  id: CaseIdSchema,
  version: z.literal(1),
  synthetic: z.literal(true),
  createdAt: z.iso.datetime(),
  title: z.string().min(1).max(120),
};

export const SavedAssessmentCaseSchema = z
  .object({
    ...caseMetadata,
    kind: z.literal("assessment"),
    status: AssessmentResponseSchema.shape.status,
    answers: IntakeAnswersSchema,
    result: AssessmentResponseSchema,
  })
  .strict();

export const SavedPrescriptionCaseSchema = z
  .object({
    ...caseMetadata,
    kind: z.literal("prescription"),
    status: ReviewDecisionSchema,
    transcript: z.string().trim().min(1).max(12000),
    result: PrescriptionResponseSchema,
    review: z
      .object({
        decision: ReviewDecisionSchema,
        reason: z.string().trim().min(1).max(2000),
      })
      .strict(),
  })
  .strict();

export const SavedCaseSchema = z.discriminatedUnion("kind", [
  SavedAssessmentCaseSchema,
  SavedPrescriptionCaseSchema,
]);
export type SavedCase = z.infer<typeof SavedCaseSchema>;
export type SavedAssessmentCase = z.infer<typeof SavedAssessmentCaseSchema>;
export type SavedPrescriptionCase = z.infer<typeof SavedPrescriptionCaseSchema>;

export const CaseSummarySchema = z
  .object({
    ...caseMetadata,
    kind: z.enum(["assessment", "prescription"]),
    status: z.enum([
      "review-ready",
      "more-information",
      "referral",
      "outside-scope",
      "request-information",
      "verify-prescriber",
      "needs-pharmacist",
    ]),
  })
  .strict();
export type CaseSummary = z.infer<typeof CaseSummarySchema>;

export const SaveAssessmentCaseRequestSchema = z
  .object({
    synthetic: z.literal(true),
    action: z.literal("save-assessment"),
    id: CaseIdSchema,
    answers: IntakeAnswersSchema,
  })
  .strict();
export const SavePrescriptionCaseRequestSchema = z
  .object({
    synthetic: z.literal(true),
    action: z.literal("save-prescription"),
    id: CaseIdSchema,
    transcript: z.string().trim().min(1).max(12000),
    confirmed: z.literal(true),
    decision: ReviewDecisionSchema,
    reason: z.string().trim().min(1).max(2000),
  })
  .strict();
export const CaseSaveRequestSchema = z.discriminatedUnion("action", [
  SaveAssessmentCaseRequestSchema,
  SavePrescriptionCaseRequestSchema,
]);
export type CaseSaveRequest = z.infer<typeof CaseSaveRequestSchema>;

export const CaseRequestSchema = z.discriminatedUnion("action", [
  z.object({ synthetic: z.literal(true), action: z.literal("list") }).strict(),
  z
    .object({
      synthetic: z.literal(true),
      action: z.literal("get"),
      id: CaseIdSchema,
    })
    .strict(),
  SaveAssessmentCaseRequestSchema,
  SavePrescriptionCaseRequestSchema,
  z
    .object({
      synthetic: z.literal(true),
      action: z.literal("delete"),
      id: CaseIdSchema,
      expectedVersion: z.number().int().positive().max(2147483647),
    })
    .strict(),
]);
export type CaseRequest = z.infer<typeof CaseRequestSchema>;

export const CaseListResponseSchema = z
  .object({ mode: z.literal("demo"), cases: z.array(CaseSummarySchema) })
  .strict();
export const CaseGetResponseSchema = z
  .object({ mode: z.literal("demo"), case: SavedCaseSchema })
  .strict();
export const CaseSaveResponseSchema = z
  .object({
    mode: z.literal("demo"),
    case: SavedCaseSchema,
    replayed: z.boolean(),
  })
  .strict();
export const CaseDeleteResponseSchema = z
  .object({ mode: z.literal("demo"), deletedId: CaseIdSchema })
  .strict();
