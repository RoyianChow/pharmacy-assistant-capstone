export type ReviewKind = "assessment" | "prescription";
export type Decision = {
  action: "request clarification" | "refer" | "finish simulated review" | "no prescription" | "create simulated prescription draft";
  draftId?: string;
  rationale: string;
  followUp: string;
  reviewer: string;
  at: string;
};
export type Check = {
  status: string;
  findings: string[];
  sources: { title: string; url: string; version?: string }[];
  unchecked: string[];
  version: string;
  engine: string;
  at: string;
};
export type Revision = {
  number: number;
  input: unknown;
  at: string;
  check?: Check;
  decision?: Decision;
};
export type ReviewRecord = {
  id: string;
  kind: ReviewKind;
  version: number;
  revisions: Revision[];
  sourceCaseId?: string;
  sourceAssessment?: { id: string; revision: number; ingredient: string; sources: Check["sources"] };
};
export function decisionActions(kind: ReviewKind, check: Check, linkedDraft = false): Decision["action"][] {
  const actions: Decision["action"][] = ["request clarification", "refer"];
  if (check.status === "incomplete") return actions;
  if (kind === "assessment") {
    actions.push("no prescription");
    if (check.status === "options") actions.push("create simulated prescription draft");
  }
  if (!linkedDraft || check.status === "review") actions.push("finish simulated review");
  return actions;
}
export type ReviewListItem = { id: string; kind: ReviewKind; version: number; updated: string };
