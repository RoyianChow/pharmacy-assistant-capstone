import {
  AssessmentResponseSchema,
  IntakeAnswersSchema,
  IntakeResponseSchema,
  PrescriptionResponseSchema,
  prescriptionFieldNames,
  questionIds,
  type AssessmentResponse,
  type IntakeAnswers,
  type IntakeQuestion,
  type IntakeResponse,
  type PrescriptionFields,
  type PrescriptionResponse,
} from "./contracts";
import { lookupOntarioScope } from "./ontario-scope";

// TODO: PHARMACIST REVIEW REQUIRED — these are authored educational prompts,
// not approved clinical assessment questions, red-flag rules, or care advice.
export const INTAKE_QUESTIONS: readonly IntakeQuestion[] = [
  { id: "complaint", prompt: "Which synthetic scenario would you like to explore?", placeholder: "Choose a scenario or describe a fictional complaint.", options: ["Allergic rhinitis", "Cold sores", "Another condition"] },
  { id: "duration", prompt: "How long has the fictional person noticed this issue?", placeholder: "For example: 3 days" },
  { id: "severity", prompt: "How would the fictional person describe the severity?", placeholder: "For example: mild", options: ["Mild", "Moderate", "Severe", "Not sure"] },
  { id: "age", prompt: "What is the fictional person's age in years? This prototype demonstrates adult scenarios.", placeholder: "For example: 28" },
  { id: "history", prompt: "What relevant history or previous similar episodes does the fictional person report?", placeholder: "For example: similar seasonal symptoms in the past, or none" },
  { id: "medications", prompt: "What medications or supplements does the fictional person report taking?", placeholder: "Use fictional details only. Enter none if applicable." },
  { id: "allergies", prompt: "What medication allergies does the fictional person report?", placeholder: "Use fictional details only. Enter none if applicable." },
  { id: "concerningSymptoms", prompt: "Does the fictional person report any symptoms they consider concerning, or uncertainty about their symptoms?", placeholder: "Yes, no, or not sure. A yes or unclear answer needs pharmacist review.", options: ["No", "Yes", "Not sure"] },
];

/** Authored synthetic fixture only; no real patient identifiers. */
export const SYNTHETIC_RHINITIS_ANSWERS: IntakeAnswers = {
  complaint: "Allergic rhinitis",
  duration: "3 days",
  severity: "Mild",
  age: "28",
  history: "SYNTHETIC example: similar seasonal symptoms in the past",
  medications: "None",
  allergies: "None",
  concerningSymptoms: "No",
};
export const SYNTHETIC_COLD_SORE_ANSWERS: IntakeAnswers = {
  ...SYNTHETIC_RHINITIS_ANSWERS,
  complaint: "Cold sores",
  history: "SYNTHETIC example: a previous similar episode",
};
export const SYNTHETIC_PRESCRIPTION_TEXT = `SYNTHETIC — NOT A VALID PRESCRIPTION
Medication: Cetirizine
Strength: 10 mg
Dose: 1 tablet
Route: Oral
Frequency: Once daily
Quantity: 7 tablets`;

export function runIntakeAgent(input: IntakeAnswers): IntakeResponse {
  const answers = IntakeAnswersSchema.parse(input);
  const nextQuestion = INTAKE_QUESTIONS.find((question) => !answers[question.id]) ?? null;
  const answeredCount = questionIds.filter((id) => Boolean(answers[id])).length;
  return IntakeResponseSchema.parse({ mode: "demo", complete: nextQuestion === null, nextQuestion, answers, answeredCount, totalQuestions: 8 });
}

function selectedScenario(complaint: string | undefined): AssessmentResponse["condition"] {
  // Exact self-selected labels only. Symptoms do not establish a diagnosis.
  const scope = lookupOntarioScope(complaint);
  if (scope.id !== "allergic-rhinitis" && scope.id !== "cold-sores") return null;
  return { id: scope.id, label: scope.label };
}

function ageInYears(value: string | undefined): number | null {
  const match = /^(\d{1,3})(?:\s*(?:years?|yrs?))?$/i.exec(value?.trim() ?? "");
  if (!match) return null;
  const age = Number(match[1]);
  return age <= 125 ? age : null;
}

export function runAssessmentAgent(input: IntakeAnswers): AssessmentResponse {
  const answers = IntakeAnswersSchema.parse(input);
  const condition = selectedScenario(answers.complaint);
  const missingInformation = questionIds.filter((id) => !answers[id]).map((id) => id as string);
  // Unknown answers remain unresolved; they never mean "none" or "normal".
  for (const id of ["duration", "severity", "history", "medications", "allergies"] as const) {
    const value = answers[id]?.trim().toLowerCase();
    if (value && /^(unknown|not sure|unsure|not known|don['’]?t know|do not know|i (?:don['’]?t|do not) know)\.?$/.test(value)) {
      missingInformation.push(`${id}: reported as unknown`);
    }
  }
  if (answers.age && ageInYears(answers.age) === null) missingInformation.push("age: a numeric age in years is needed");
  const evidence = questionIds.flatMap((id) => answers[id] ? [`${id}: ${answers[id]}`] : []);
  const scopeEntry = lookupOntarioScope(condition?.id);
  const base = {
    mode: "demo" as const,
    probability: null,
    condition,
    scope: { ...scopeEntry, sourceUrls: [...scopeEntry.sourceUrls] },
    evidence,
    missingInformation,
    treatmentOptions: [],
  };
  let result: AssessmentResponse;

  // TODO: PHARMACIST REVIEW REQUIRED — conservative demonstration branch only.
  // A clear "no" is the sole negative answer. Any yes/unclear narrative is
  // held for professional review. This is not a validated clinical red-flag rule.
  const concerning = answers.concerningSymptoms?.trim().toLowerCase();
  const clearNegative = concerning !== undefined && /^(no|none|no concerning symptoms|none reported)$/.test(concerning);
  if ((concerning !== undefined && !clearNegative) || answers.severity?.trim().toLowerCase() === "severe") {
    result = { ...base, status: "referral", title: "Pharmacist review required", summary: "The fictional answers include concerning, unclear, or severe symptoms. The demo stops its routine pathway for professional review; it does not determine urgency or make a clinical referral.", nextSteps: ["Have a pharmacist assess the reported concerns and decide the appropriate next step.", "No diagnosis, probability, treatment, or prescribing decision has been generated."] };
  } else if (missingInformation.length > 0) {
    result = { ...base, status: "more-information", title: "More information needed", summary: "The scripted intake is incomplete. Missing answers stay unknown instead of being filled in by the agent.", nextSteps: ["Complete the remaining synthetic intake questions.", "A pharmacist must review the final draft."] };
  } else if (!condition || (ageInYears(answers.age) ?? 0) < 18) {
    result = { ...base, status: "outside-scope", title: "Outside this demo's pathways", summary: !condition ? "This prototype demonstrates only adult allergic rhinitis and cold sore scenarios. Other complaints remain unassessed; this does not mean Ontario pharmacists lack prescribing authority." : "This educational prototype demonstrates adult scenarios only. It has no approved pathway for this fictional age.", nextSteps: ["Request pharmacist review rather than interpreting this demo as a scope or suitability decision.", "Consult current Ontario reference material for any unverified ailment."] };
  } else {
    result = { ...base, status: "review-ready", title: "Draft ready for pharmacist review", summary: `The fictional intake is complete for the selected ${condition.label.toLowerCase()} scenario. This is a structured summary of answers, not a diagnosis or authorization to prescribe.`, nextSteps: ["A pharmacist must verify the history, reported symptoms, and suitability.", "Review current Ontario ailment and drug restrictions before any prescribing decision.", "Condition probability is not available: no validated model or calibration study is connected."] };
  }
  return AssessmentResponseSchema.parse(result);
}

const uncheckedChecks = [
  "Prescriber identity, registration, and prescribing authority",
  "Signature and document provenance",
  "Prescription validity and confirmation with the prescriber",
  "Clinical appropriateness, dose, allergies, and interactions",
];

/** A transparent labelled-line parser; it cannot determine authenticity. */
export function runPrescriptionAgent(text: string, extraction: PrescriptionResponse["extraction"] = "text-extracted", extraNotes: string[] = []): PrescriptionResponse {
  const sourceText = text.slice(0, 12000);
  const fields: PrescriptionFields = { medication: null, strength: null, dose: null, route: null, frequency: null, quantity: null };
  const conflicts = new Set<keyof PrescriptionFields>();
  for (const line of sourceText.split(/\r?\n/)) {
    const match = /^\s*(medication|drug|strength|dose|route|frequency|quantity)\s*:\s*(.*?)\s*$/i.exec(line);
    if (!match || !match[2]) continue;
    const key = (match[1].toLowerCase() === "drug" ? "medication" : match[1].toLowerCase()) as keyof PrescriptionFields;
    if (fields[key] !== null && fields[key] !== match[2]) conflicts.add(key);
    if (!conflicts.has(key)) fields[key] = match[2];
  }
  for (const key of conflicts) fields[key] = null;
  return PrescriptionResponseSchema.parse({
    mode: "demo",
    status: "needs-review",
    authenticity: "not-assessed",
    extraction,
    sourceText,
    fields,
    missingFields: prescriptionFieldNames.filter((key) => fields[key] === null),
    checks: uncheckedChecks.map((label) => ({ label, status: "unchecked" })),
    notes: [
      "Only explicitly labelled source fields are copied. Missing or conflicting values are not invented.",
      "OCR and text extraction cannot prove that a prescription is genuine. A pharmacist must verify it using appropriate professional processes.",
      ...(text.length > sourceText.length ? ["The extracted transcript exceeds the demo limit and was truncated to 12,000 characters. Review the original source."] : []),
      ...(conflicts.size ? [`Conflicting source labels need manual review: ${[...conflicts].join(", ")}.`] : []),
      ...extraNotes,
    ],
  });
}
