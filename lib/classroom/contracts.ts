import { z } from "zod";

export const questionIds = [
  "complaint",
  "duration",
  "severity",
  "age",
  "history",
  "medications",
  "allergies",
  "concerningSymptoms",
] as const;

export const QuestionIdSchema = z.enum(questionIds);
export type QuestionId = z.infer<typeof QuestionIdSchema>;
export const IntakeAnswersSchema = z.object({
  complaint: z.string().trim().min(1).max(1000).optional(),
  duration: z.string().trim().min(1).max(1000).optional(),
  severity: z.string().trim().min(1).max(1000).optional(),
  age: z.string().trim().min(1).max(1000).optional(),
  history: z.string().trim().min(1).max(1000).optional(),
  medications: z.string().trim().min(1).max(1000).optional(),
  allergies: z.string().trim().min(1).max(1000).optional(),
  concerningSymptoms: z.string().trim().min(1).max(1000).optional(),
}).strict();
export type IntakeAnswers = z.infer<typeof IntakeAnswersSchema>;

export const DemoSessionRequestSchema = z.object({ synthetic: z.literal(true) }).strict();
export const DemoSessionResponseSchema = z.object({
  mode: z.literal("demo"),
  expiresAt: z.string(),
}).strict();
export const IntakeRequestSchema = z.object({
  synthetic: z.literal(true),
  answers: IntakeAnswersSchema,
}).strict();
export const IntakeQuestionSchema = z.object({
  id: QuestionIdSchema,
  prompt: z.string(),
  placeholder: z.string(),
  options: z.array(z.string()).optional(),
}).strict();
export type IntakeQuestion = z.infer<typeof IntakeQuestionSchema>;
export const IntakeResponseSchema = z.object({
  mode: z.literal("demo"),
  complete: z.boolean(),
  nextQuestion: IntakeQuestionSchema.nullable(),
  answers: IntakeAnswersSchema,
  answeredCount: z.number().int().min(0).max(questionIds.length),
  totalQuestions: z.literal(8),
}).strict();
export type IntakeResponse = z.infer<typeof IntakeResponseSchema>;

export const OntarioScopeSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["listed", "not-listed", "not-verified"]),
  sourceUrl: z.string().url(),
  sourceUrls: z.array(z.string().url()),
  checkedAt: z.string(),
  qualification: z.string(),
}).strict();
export const AssessmentResponseSchema = z.object({
  mode: z.literal("demo"),
  status: z.enum(["review-ready", "more-information", "referral", "outside-scope"]),
  title: z.string(),
  summary: z.string(),
  probability: z.null(),
  condition: z.object({ id: z.enum(["allergic-rhinitis", "cold-sores"]), label: z.string() }).strict().nullable(),
  scope: OntarioScopeSchema,
  evidence: z.array(z.string()),
  missingInformation: z.array(z.string()),
  nextSteps: z.array(z.string()),
  treatmentOptions: z.array(z.never()),
}).strict();
export type AssessmentResponse = z.infer<typeof AssessmentResponseSchema>;

export const prescriptionFieldNames = ["medication", "strength", "dose", "route", "frequency", "quantity"] as const;
export const PrescriptionFieldsSchema = z.object({
  medication: z.string().nullable(),
  strength: z.string().nullable(),
  dose: z.string().nullable(),
  route: z.string().nullable(),
  frequency: z.string().nullable(),
  quantity: z.string().nullable(),
}).strict();
export type PrescriptionFields = z.infer<typeof PrescriptionFieldsSchema>;
export const PrescriptionRequestSchema = z.object({
  synthetic: z.literal(true),
  text: z.string().trim().min(1).max(30000),
}).strict();
export const PrescriptionResponseSchema = z.object({
  mode: z.literal("demo"),
  status: z.literal("needs-review"),
  authenticity: z.literal("not-assessed"),
  extraction: z.enum(["text-extracted", "ocr-draft", "ocr-pending", "no-text"]),
  sourceText: z.string().max(12000),
  fields: PrescriptionFieldsSchema,
  missingFields: z.array(z.enum(prescriptionFieldNames)),
  checks: z.array(z.object({ label: z.string(), status: z.literal("unchecked") }).strict()),
  notes: z.array(z.string()),
}).strict();
export type PrescriptionResponse = z.infer<typeof PrescriptionResponseSchema>;
