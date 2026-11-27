"use client";

import { useCallback, useState } from "react";
import ReviewPanel from "@/app/components/capstone-review";
import { EMPTY_PATHWAY, isPathwayInput, PATHWAYS, type CheckAnswer, type Condition, type PathwayInput } from "@/lib/capstone/pathways";
import type { PharmacyCase } from "@/lib/pharmacy/types";

type Intake = Pick<PharmacyCase, "id" | "reference" | "summary" | "answers" | "outcome">;
function fromIntake(intake?: Intake): PathwayInput {
  if (!intake) return { ...EMPTY_PATHWAY };
  const answers = Object.fromEntries(intake.answers.map(({ questionId, value }) => [questionId, value]));
  const condition = answers.concern === "allergies" ? "rhinitis" : answers.concern === "cold_sores" ? "cold_sores"
    : answers.concern && answers.concern !== "other" ? "other" : "unknown";
  const flagged = intake.outcome === "emergency" || intake.outcome === "urgent" || answers.warnings === "yes" || answers.severity === "severe";
  return {
    ...EMPTY_PATHWAY, condition,
    adult: answers.age === "18to64" || answers.age === "65plus" ? "yes" : answers.age === "under18" ? "no" : "unknown",
    ontario: answers.ontario === "yes" || answers.ontario === "no" ? answers.ontario : "unknown",
    warning: flagged ? "yes" : "unknown",
  };
}

export default function PathwayWorksheet({ intake }: { intake?: Intake }) {
  const [input, setInput] = useState<PathwayInput>(() => fromIntake(intake));
  const restore = useCallback((value: unknown) => {
    if (isPathwayInput(value)) setInput(value);
  }, []);
  const pathway = input.condition === "rhinitis" || input.condition === "cold_sores" ? PATHWAYS[input.condition] : undefined;
  function changeCondition(condition: Condition) {
    setInput(current => ({ ...current, condition, typical: "unknown", historyClear: "unknown", warning: current.warning === "yes" ? "yes" : "unknown" }));
  }
  const questions: Array<{ field: Exclude<keyof PathwayInput, "condition">; label: string; hint?: string }> = [
    { field: "adult", label: "Is the person 18 or older?" },
    { field: "ontario", label: "Is the person in Ontario?" },
    { field: "warning", label: pathway?.warning ?? "Has a warning sign been identified?" },
    { field: "typical", label: pathway?.typical ?? "Does the presentation fit a supported symptom pattern?" },
    { field: "historyClear", label: "Has the history review cleared concerns about the proposed option?", hint: pathway?.history },
  ];

  return <>
    {intake && <details className="pw-source" open><summary>Submitted intake · {intake.reference}</summary>
      <dl>{intake.summary.map(item => <div key={item.questionId}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
    </details>}
    <section className="pw-form" aria-label="Staff assessment observations">
      <label>Presenting concern
        <select value={input.condition} onChange={e => changeCondition(e.target.value as Condition)}>
          <option value="unknown">Unconfirmed</option><option value="rhinitis">Allergic rhinitis</option>
          <option value="cold_sores">Recurrent cold sores</option><option value="other">Another concern</option>
        </select>
      </label>
      {questions.map(({ field, label, hint }) => <label key={field}>{label}
        {hint && <small>{hint}</small>}
        <select value={input[field]} onChange={e => setInput(current => ({ ...current, [field]: e.target.value as CheckAnswer }))}>
          <option value="unknown">Unknown / needs clarification</option><option value="yes">Yes</option><option value="no">No</option>
        </select>
      </label>)}
    </section>
    <ReviewPanel kind="assessment" input={input} onRestore={restore} enabled={true} sourceCaseId={intake?.id} />
  </>;
}
