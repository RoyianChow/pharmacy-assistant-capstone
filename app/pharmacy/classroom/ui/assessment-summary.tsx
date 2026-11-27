import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
} from "lucide-react";
import type { AssessmentResponse } from "@/lib/classroom/contracts";

export const assessmentStatusLabels: Record<
  AssessmentResponse["status"],
  string
> = {
  "review-ready": "Draft ready for review",
  "more-information": "More information needed",
  referral: "Professional review required",
  "outside-scope": "Outside this demo's pathways",
};

export default function AssessmentSummary({
  assessment,
}: {
  assessment: AssessmentResponse;
}) {
  return (
    <section className="panel result-panel" data-testid="assessment-summary">
      <div className="result-icon">
        <ClipboardCheck size={22} />
      </div>
      <span className="eyebrow">SYNTHETIC ASSESSMENT SUMMARY</span>
      <h2>{assessment.title}</h2>
      <span
        className={`result-status ${assessment.status === "referral" ? "attention" : ""}`}
      >
        {assessmentStatusLabels[assessment.status]}
      </span>
      <p className="result-summary">{assessment.summary}</p>
      <div className="summary-group">
        <span className="field-label">Ontario scope reference</span>
        <strong>{assessment.scope.label}</strong>
        <span className="scope-status-label">
          {assessment.scope.status === "listed"
            ? "Listed in Ontario scope"
            : assessment.scope.status === "not-listed"
              ? "Not listed in this reference"
              : "Scope not verified"}
        </span>
        <p className="scope-qualification">{assessment.scope.qualification}</p>
        <a href={assessment.scope.sourceUrl} target="_blank" rel="noreferrer">
          View the published reference <ArrowUpRight size={13} />
        </a>
        <small>Reference checked: {assessment.scope.checkedAt}</small>
      </div>
      <div className="summary-group">
        <span className="field-label">Information considered</span>
        <ul>
          {assessment.evidence.map((item, index) => (
            <li key={index}>
              <Check size={13} />
              {item}
            </li>
          ))}
        </ul>
      </div>
      {assessment.missingInformation.length > 0 && (
        <div className="summary-group">
          <span className="field-label">Needs clarification</span>
          <ul>
            {assessment.missingInformation.map((item, index) => (
              <li key={index}>
                <CircleHelp size={13} />
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="summary-group">
        <span className="field-label">Next steps for review</span>
        <ul>
          {assessment.nextSteps.map((item, index) => (
            <li key={index}>
              <ChevronRight size={13} />
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div className="probability-note">
        <Activity size={15} />
        <div>
          <strong>Diagnostic probability: unavailable</strong>
          <span>No calibrated diagnostic model is connected.</span>
        </div>
      </div>
    </section>
  );
}
