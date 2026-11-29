export type CheckAnswer = "yes" | "no" | "unknown";
export type Condition = "rhinitis" | "cold_sores" | "other" | "unknown";
export type PathwayInput = {
  condition: Condition;
  adult: CheckAnswer;
  ontario: CheckAnswer;
  warning: CheckAnswer;
  typical: CheckAnswer;
  historyClear: CheckAnswer;
};
type Source = { id: string; title: string; url: string; version: string };
export type PathwayStatus = "options" | "incomplete" | "referral" | "outside_scope";
export type PathwayResult = {
  status: PathwayStatus; reason: string; options: string[]; sources: Source[]; ruleVersion: string;
};

const SCHEDULE: Source = {
  id: "ocp-schedule4", title: "Ontario College of Pharmacists · Schedule 4 specified drugs",
  version: "2026-07-01", url: "https://ocpinfo.com/wp-content/uploads/2025/05/minor-ailments-drug-classes-and-specified-drugs.pdf",
};
const PRACTICE: Source = {
  id: "ocp-minor-ailments", title: "Ontario College of Pharmacists · Minor ailments prescribing",
  version: "reviewed 2026-11-27", url: "https://ocpinfo.com/pharmacy-professionals/expanded-scope-of-practice/minor-ailments/",
};
export const PATHWAY_RULE_VERSION = "assessment-2026-11-27.1";
export const PATHWAYS = {
  rhinitis: {
    name: "Allergic rhinitis", ingredient: "Cetirizine",
    typical: "Mild, intermittent sneezing, itching or watery nasal discharge with an identifiable allergen trigger?",
    warning: "Any one-sided nasal symptoms, wheezing, persistent headache, eye or facial pain, or other warning sign?",
    history: "Review asthma control, recurrent sinus disease, pregnancy, medicines, allergies and prior treatments.",
    source: { id: "medsask-rhinitis", title: "medSask · Allergic rhinitis assessment algorithm", version: "accessed 2026-11-27", url: "https://medsask.usask.ca/sites/medsask/files/2023-04/AllergicRhinitis_algorithm.pdf" },
  },
  cold_sores: {
    name: "Recurrent cold sores", ingredient: "Docosanol",
    typical: "Familiar recurrent tingling or blisters at the lip border, with onset less than 48 hours ago?",
    warning: "Any eye or nose involvement, fever, spreading redness or pus, immune suppression, a lesion persisting over 14 days, or another warning sign?",
    history: "Review episode history, immune status, pregnancy, medicines, allergies and response to prior treatment.",
    source: { id: "medsask-cold-sore", title: "medSask · Herpes labialis assessment algorithm", version: "accessed 2026-11-27", url: "https://medsask.usask.ca/sites/medsask/files/2023-02/cold_sore_algorithm-2020.pdf" },
  },
};

export const EMPTY_PATHWAY: PathwayInput = {
  condition: "unknown", adult: "unknown", ontario: "unknown", warning: "unknown", typical: "unknown", historyClear: "unknown",
};
const fields = ["adult", "ontario", "warning", "typical", "historyClear"] as const;

export function isPathwayInput(value: unknown): value is PathwayInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).length === fields.length + 1
    && ["rhinitis", "cold_sores", "other", "unknown"].includes(String(item.condition))
    && typeof item.condition === "string"
    && fields.every(key => item[key] === "yes" || item[key] === "no" || item[key] === "unknown");
}

// These answers are a staff member's structured observations. Free text never clears a warning.
export function evaluatePathway(input: PathwayInput): PathwayResult {
  if (!isPathwayInput(input)) throw new Error("Check the assessment answers before continuing.");
  const pathway = input.condition === "rhinitis" || input.condition === "cold_sores" ? PATHWAYS[input.condition] : undefined;
  const sources = [PRACTICE, ...(pathway ? [pathway.source] : [])];
  function result(status: PathwayStatus, reason: string, options: string[] = []): PathwayResult {
    return { status, reason, options, sources: options.length ? [...sources, SCHEDULE] : sources, ruleVersion: PATHWAY_RULE_VERSION };
  }
  if (input.warning === "yes") return result("referral", "A warning was recorded. Arrange assessment by an appropriate clinician and determine urgency.");
  if (input.adult === "no" || input.ontario === "no" || input.condition === "other") {
    return result("outside_scope", "This worksheet covers adults in Ontario with suspected allergic rhinitis or recurrent cold sores.");
  }
  if (input.historyClear === "no") return result("referral", "The history review identified a concern that needs further clinical assessment.");
  if (pathway && input.typical === "no") return result("referral", "The presentation falls outside this pathway’s defined pattern. Seek further clinical assessment.");
  if (!pathway || fields.some(key => input[key] === "unknown")) {
    const labels = { adult: "age group", ontario: "location", warning: "warning signs", typical: "symptom pattern", historyClear: "health and medication history" };
    const missing = fields.filter(key => input[key] === "unknown").map(key => labels[key]);
    if (!pathway) missing.unshift("presenting condition");
    return result("incomplete", `Clarify ${missing.join(", ")} before considering options.`);
  }
  return result("options", `The documented pattern fits the limited ${pathway.name.toLowerCase()} pathway. A pharmacist must assess suitability and decide between self-care, a medicine and referral.`, [pathway.ingredient]);
}
