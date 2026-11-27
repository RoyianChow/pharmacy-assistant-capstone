export type ReviewKind = "assessment" | "prescription";
export type Decision = {
  action: "request clarification" | "refer" | "finish simulated review";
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
};
export type ReviewListItem = { id: string; kind: ReviewKind; version: number; updated: string };
