/**
 * A small, manually checked reference snapshot for this capstone's two pathways.
 * It reports regulatory list membership only; it does not diagnose a person,
 * approve a drug, or authorize prescribing. Unknown input stays unverified.
 */
export type OntarioScopeStatus = "listed" | "not-listed" | "not-verified";

export interface OntarioScopeEntry {
  readonly id: string;
  readonly label: string;
  readonly status: OntarioScopeStatus;
  readonly sourceUrl: string;
  readonly sourceUrls: readonly string[];
  readonly checkedAt: string;
  readonly qualification: string;
}

export const ONTARIO_SCOPE_CHECKED_AT = "2026-10-05";
export const ONTARIO_MINOR_AILMENTS_SOURCE_URL =
  "https://ocpinfo.com/pharmacy-professionals/expanded-scope-of-practice/minor-ailments/";
export const ONTARIO_SCHEDULE_4_SOURCE_URL =
  "https://www.ontario.ca/laws/regulation/240256";

const sourceUrls = [
  ONTARIO_MINOR_AILMENTS_SOURCE_URL,
  ONTARIO_SCHEDULE_4_SOURCE_URL,
] as const;

const qualification =
  "Listed in Ontario minor ailment prescribing scope. Only the specified drugs for this ailment in Schedule 4 may be prescribed, subject to the applicable legal and professional requirements. Patient suitability and any prescription require a pharmacist's assessment. This snapshot is not a patient-specific authorization.";

export const ONTARIO_SCOPE_REFERENCE: readonly OntarioScopeEntry[] = [
  {
    id: "allergic-rhinitis",
    label: "Allergic rhinitis",
    status: "listed",
    sourceUrl: ONTARIO_MINOR_AILMENTS_SOURCE_URL,
    sourceUrls,
    checkedAt: ONTARIO_SCOPE_CHECKED_AT,
    qualification,
  },
  {
    id: "cold-sores",
    label: "Herpes labialis (cold sores)",
    status: "listed",
    sourceUrl: ONTARIO_MINOR_AILMENTS_SOURCE_URL,
    sourceUrls,
    checkedAt: ONTARIO_SCOPE_CHECKED_AT,
    qualification,
  },
];

const aliases: Readonly<Record<string, string>> = {
  "allergic rhinitis": "allergic-rhinitis",
  "cold sores": "cold-sores",
  "cold sore": "cold-sores",
  "herpes labialis": "cold-sores",
  "herpes labialis (cold sores)": "cold-sores",
};

/** Exact names and explicit aliases only. Symptoms must never become a legal lookup. */
export function lookupOntarioScope(
  ailment: string | null | undefined,
): OntarioScopeEntry {
  const normalized = (ailment ?? "").trim().toLowerCase();
  const id = aliases[normalized] ?? normalized;
  const entry = ONTARIO_SCOPE_REFERENCE.find((item) => item.id === id);
  if (entry) return entry;

  return {
    id: id || "unknown",
    label: "Ontario scope not verified in this prototype",
    status: "not-verified",
    sourceUrl: ONTARIO_MINOR_AILMENTS_SOURCE_URL,
    sourceUrls,
    checkedAt: ONTARIO_SCOPE_CHECKED_AT,
    qualification:
      "This prototype checks only allergic rhinitis and cold sores. An unmatched ailment is not verified here; it is not a finding that Ontario pharmacists lack authority. Check current official sources and obtain pharmacist review. Existing prescriptions may also come from other authorized prescribers.",
  };
}
