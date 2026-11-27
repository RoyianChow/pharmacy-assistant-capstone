"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  ClipboardCheck,
  FlaskConical,
  LoaderCircle,
  MessageCircle,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  AssessmentResponseSchema,
  IntakeResponseSchema,
  questionIds,
  type AssessmentResponse,
  type IntakeAnswers,
  type IntakeQuestion,
  type IntakeResponse,
  type QuestionId,
} from "@/lib/classroom/contracts";
import { CaseSaveResponseSchema } from "@/lib/classroom/case-contracts";
import { demoFetch } from "@/lib/classroom/client-demo";
import AssessmentSummary from "./assessment-summary";
import Dialog from "./dialog";

type Message = { id: number; role: "agent" | "user"; text: string };
const labels: Record<QuestionId, string> = {
  complaint: "Selected concern",
  duration: "Duration",
  severity: "Severity",
  age: "Age in years",
  history: "Relevant history",
  medications: "Medications or supplements",
  allergies: "Medication allergies",
  concerningSymptoms: "Concerning symptoms or uncertainty",
};
const sampleAnswers: IntakeAnswers = {
  complaint: "Allergic rhinitis",
  duration: "3 days",
  severity: "Mild",
  age: "28",
  history: "SYNTHETIC example: similar seasonal symptoms previously",
  medications: "None",
  allergies: "None",
  concerningSymptoms: "No",
};

export default function PatientIntake({
  onSaved,
  intakeVersion,
}: {
  onSaved: () => void;
  intakeVersion: number;
}) {
  const [revision, setRevision] = useState(0);
  return (
    <IntakeDraft
      key={`${intakeVersion}:${revision}`}
      onSaved={onSaved}
      onNewDraft={() => setRevision((value) => value + 1)}
    />
  );
}

function IntakeDraft({
  onSaved,
  onNewDraft,
}: {
  onSaved: () => void;
  onNewDraft: () => void;
}) {
  const [answers, setAnswers] = useState<IntakeAnswers>({});
  const [question, setQuestion] = useState<IntakeQuestion | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<
    "loading" | "answer" | "assessment" | "save" | null
  >("loading");
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const counter = useRef(0);
  const draftId = useRef<string | null>(null);
  const saveAttempted = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    let active = true;
    const currentGeneration = generation.current + 1;
    generation.current = currentGeneration;
    draftId.current = crypto.randomUUID();
    saveAttempted.current = false;
    demoFetch<IntakeResponse>(
      "/api/intake",
      { answers: {} },
      IntakeResponseSchema,
    )
      .then((response) => {
        if (!active) return;
        setQuestion(response.nextQuestion);
        setMessages(
          response.nextQuestion
            ? [
                {
                  id: ++counter.current,
                  role: "agent",
                  text: response.nextQuestion.prompt,
                },
              ]
            : [],
        );
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to start the intake.",
          );
      })
      .finally(() => {
        if (active) setBusy(null);
      });
    return () => {
      active = false;
      generation.current = currentGeneration + 1;
    };
  }, []);
  useEffect(() => {
    if (!reviewing)
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, busy, reviewing]);

  function invalidateResult() {
    setAssessment(null);
    setSavedId(null);
    setError(null);
    if (saveAttempted.current) {
      draftId.current = crypto.randomUUID();
      saveAttempted.current = false;
    }
  }
  function changeAnswer(id: QuestionId, value: string) {
    invalidateResult();
    const updated = { ...answers };
    if (value.trim()) updated[id] = value;
    else delete updated[id];
    setAnswers(updated);
    setCount(
      questionIds.filter((item) => Boolean(updated[item]?.trim())).length,
    );
  }
  async function sendAnswer(value: string) {
    if (!question || busy || !value.trim()) return;
    const currentGeneration = generation.current;
    setBusy("answer");
    setError(null);
    try {
      const response = await demoFetch(
        "/api/intake",
        { answers: { ...answers, [question.id]: value.trim() } },
        IntakeResponseSchema,
      );
      if (currentGeneration !== generation.current) return;
      setAnswers(response.answers);
      setCount(response.answeredCount);
      setQuestion(response.nextQuestion);
      setInput("");
      setMessages((previous) => [
        ...previous,
        { id: ++counter.current, role: "user", text: value.trim() },
        ...(response.nextQuestion
          ? [
              {
                id: ++counter.current,
                role: "agent" as const,
                text: response.nextQuestion.prompt,
              },
            ]
          : [
              {
                id: ++counter.current,
                role: "agent" as const,
                text: "The eight answers are collected. Review and correct them before running the assessment. Nothing has been saved yet.",
              },
            ]),
      ]);
      if (response.complete) setReviewing(true);
    } catch (reason: unknown) {
      if (currentGeneration !== generation.current) return;
      setError(
        reason instanceof Error
          ? reason.message
          : "The response could not be submitted.",
      );
      setInput(value);
    } finally {
      if (currentGeneration === generation.current) setBusy(null);
    }
  }
  async function runAssessment() {
    if (busy) return;
    const currentGeneration = generation.current;
    setBusy("assessment");
    setError(null);
    setAssessment(null);
    setSavedId(null);
    try {
      const result = await demoFetch(
        "/api/assessment",
        { answers },
        AssessmentResponseSchema,
      );
      if (currentGeneration === generation.current) setAssessment(result);
    } catch (reason: unknown) {
      if (currentGeneration !== generation.current) return;
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to prepare the assessment. Your answers are retained; try again.",
      );
    } finally {
      if (currentGeneration === generation.current) setBusy(null);
    }
  }
  async function saveCase() {
    if (!assessment || busy || savedId) return;
    const currentGeneration = generation.current;
    setBusy("save");
    setError(null);
    saveAttempted.current = true;
    draftId.current ??= crypto.randomUUID();
    try {
      const response = await demoFetch(
        "/api/cases",
        { action: "save-assessment", id: draftId.current, answers },
        CaseSaveResponseSchema,
      );
      if (response.case.kind !== "assessment") {
        throw new Error("The saved record did not match the intake. Please retry.");
      }
      onSaved();
      if (currentGeneration !== generation.current) return;
      setSavedId(response.case.id);
      setAssessment(response.case.result);
      setAnswers(response.case.answers);
    } catch (reason: unknown) {
      if (currentGeneration !== generation.current) return;
      setError(
        reason instanceof Error
          ? reason.message
          : "The save could not be confirmed. Retry uses the same case ID.",
      );
    } finally {
      if (currentGeneration === generation.current) setBusy(null);
    }
  }
  function loadSample(complaint: string) {
    invalidateResult();
    setAnswers({ ...sampleAnswers, complaint });
    setCount(8);
    setQuestion(null);
    setReviewing(true);
  }
  function newCase() {
    if (Object.keys(answers).length > 0 && !savedId) setConfirmNew(true);
    else onNewDraft();
  }

  return (
    <div className="workflow-page">
      <div className="page-intro with-action">
        <div>
          <span className="eyebrow">PATIENT INTAKE</span>
          <h1>A conversation with purpose.</h1>
          <p>
            Collect fictional answers, correct the draft, then choose when to
            assess and save.
          </p>
        </div>
        <button
          data-testid="new-intake"
          className="button secondary"
          onClick={newCase}
          disabled={Boolean(busy)}
        >
          <Plus size={15} />
          New case
        </button>
      </div>
      <div className="intake-layout">
        <section className="panel conversation-panel">
          <div className="conversation-header">
            <div className="conversation-avatar">
              <MessageCircle size={21} />
              <span />
            </div>
            <div>
              <strong>
                {reviewing ? "Review the intake draft" : "Intake assistant"}
              </strong>
              <span>Scripted questions · synthetic responses only</span>
            </div>
            <span className="small-pill">
              {savedId ? "Saved snapshot" : "Unsaved draft"}
            </span>
          </div>
          <div className="conversation-progress">
            <span>
              {reviewing
                ? "Answers ready for your review"
                : "Conversation progress"}
            </span>
            <strong>{count} / 8 answers</strong>
            <div>
              <i style={{ width: `${(count / 8) * 100}%` }} />
            </div>
          </div>
          {reviewing ? (
            <div className="intake-review" data-testid="intake-review">
              <div className="intake-review-intro">
                <ClipboardCheck size={20} />
                <div>
                  <strong>Check the answers before you continue.</strong>
                  <p>
                    Edits remove the previous result. Run the assessment again
                    to use the revised information.
                  </p>
                </div>
              </div>
              <div className="intake-fields">
                {questionIds.map((id) => (
                  <label key={id}>
                    <span>{labels[id]}</span>
                    <textarea
                      data-testid={`answer-${id}`}
                      rows={id === "history" || id === "medications" ? 2 : 1}
                      value={answers[id] ?? ""}
                      onChange={(event) => changeAnswer(id, event.target.value)}
                      disabled={Boolean(busy)}
                      maxLength={1000}
                    />
                  </label>
                ))}
              </div>
              <div className="intake-review-actions">
                <button
                  data-testid="run-assessment"
                  className="button primary"
                  onClick={() => void runAssessment()}
                  disabled={Boolean(busy) || count < 8}
                >
                  {busy === "assessment" ? (
                    <LoaderCircle className="spin" size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  {assessment ? "Run assessment again" : "Run assessment"}
                </button>
                <span>Draft only · no clinical decision</span>
              </div>
              {count < 8 && (
                <p className="intake-missing">
                  Complete all eight answers before running the assessment.
                </p>
              )}
              {assessment && (
                <div className="intake-save">
                  <div>
                    <Check size={17} />
                    <div>
                      <strong>
                        {savedId
                          ? "Saved to local case records"
                          : "Assessment prepared — not yet saved"}
                      </strong>
                      <p>
                        {savedId
                          ? "This snapshot can be reopened in Case records after a reload."
                          : "Save a snapshot of the answers and the assessment result."}
                      </p>
                    </div>
                  </div>
                  <button
                    data-testid="save-assessment"
                    className="button secondary"
                    disabled={Boolean(busy) || Boolean(savedId)}
                    onClick={() => void saveCase()}
                  >
                    {busy === "save" ? (
                      <LoaderCircle className="spin" size={15} />
                    ) : (
                      <Save size={15} />
                    )}
                    {savedId ? "Saved" : "Save case"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="chat-messages">
                <div className="chat-context">
                  <FlaskConical size={14} />
                  Allergic rhinitis and cold sores are the available fictional
                  pathways.
                </div>
                {messages.map((message) => (
                  <div
                    className={`chat-message ${message.role}`}
                    key={message.id}
                  >
                    {message.role === "agent" && (
                      <span className="message-avatar">
                        <Sparkles size={14} />
                      </span>
                    )}
                    <div>
                      {message.role === "agent" && (
                        <small>Intake assistant</small>
                      )}
                      <p>{message.text}</p>
                      {message.role === "user" && (
                        <span className="message-check">
                          <CheckCheck size={12} />
                          Synthetic answer
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {busy && (
                  <div className="chat-message agent">
                    <span className="message-avatar">
                      <Sparkles size={14} />
                    </span>
                    <div className="typing-indicator">
                      <i />
                      <i />
                      <i />
                      <span className="sr-only">Loading the next question</span>
                    </div>
                  </div>
                )}
                <div ref={endRef} />
              </div>
              <form
                className="chat-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendAnswer(input);
                }}
              >
                {question?.options?.length ? (
                  <div className="answer-options">
                    {question.options.map((option) => (
                      <button
                        type="button"
                        key={option}
                        disabled={Boolean(busy)}
                        onClick={() => void sendAnswer(option)}
                      >
                        {option}
                        <ArrowUpRight size={12} />
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="composer-input">
                  <textarea
                    rows={2}
                    aria-label="Synthetic patient response"
                    placeholder={
                      question?.placeholder ?? "Loading the next question…"
                    }
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void sendAnswer(input);
                      }
                    }}
                    disabled={Boolean(busy) || !question}
                    maxLength={1000}
                  />
                  <button
                    className="send-button"
                    type="submit"
                    disabled={Boolean(busy) || !question || !input.trim()}
                    aria-label="Send synthetic response"
                  >
                    {busy ? (
                      <LoaderCircle size={17} className="spin" />
                    ) : (
                      <ArrowUpRight size={19} />
                    )}
                  </button>
                </div>
                <div className="composer-footer">
                  <span>
                    Use invented details. Do not enter patient information.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (question)
                        setInput(
                          sampleAnswers[question.id] ?? "Synthetic example",
                        );
                    }}
                    disabled={Boolean(busy) || !question}
                  >
                    <Sparkles size={12} />
                    Use a sample answer
                  </button>
                </div>
              </form>
            </>
          )}
          {error && (
            <div className="inline-error" role="alert">
              <span>{error}</span>
              {!question && !reviewing && (
                <button onClick={onNewDraft}>
                  Retry
                </button>
              )}
            </div>
          )}
        </section>
        <aside className="intake-sidebar">
          {assessment ? (
            <AssessmentSummary assessment={assessment} />
          ) : (
            <>
              <section className="panel context-panel">
                <div className="context-icon">
                  <ClipboardCheck size={21} />
                </div>
                <span className="eyebrow">INTAKE WORKFLOW</span>
                <h2>
                  Review before
                  <br />
                  assessment.
                </h2>
                <div className="step-list">
                  <div>
                    <span>1</span>
                    <section>
                      <strong>Have a conversation</strong>
                      <p>
                        A fixed script collects eight structured fictional
                        answers.
                      </p>
                    </section>
                  </div>
                  <div>
                    <span>2</span>
                    <section>
                      <strong>Correct the draft</strong>
                      <p>
                        Review every answer before explicitly running the
                        reference-based assessment.
                      </p>
                    </section>
                  </div>
                  <div>
                    <span>3</span>
                    <section>
                      <strong>Save a snapshot</strong>
                      <p>
                        Keep the answers and summary in local demo records.
                        Saved cases can be reopened or deleted.
                      </p>
                    </section>
                  </div>
                </div>
                <div className="sample-shortcuts">
                  <strong>Or begin with a complete sample</strong>
                  <button
                    onClick={() => loadSample("Allergic rhinitis")}
                    disabled={Boolean(busy)}
                  >
                    Load allergy sample
                    <ArrowRight size={14} />
                  </button>
                  <button
                    onClick={() => loadSample("Cold sores")}
                    disabled={Boolean(busy)}
                  >
                    Load cold sore sample
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
              <section className="scope-note">
                <ShieldCheck size={19} />
                <h3>Scope is a starting point</h3>
                <p>
                  A listed condition does not establish that a particular
                  patient can be treated or that a prescription should be
                  issued.
                </p>
                <span>Clinical assessment remains with the pharmacist.</span>
              </section>
              <section className="model-state">
                <div>
                  <span className="quiet-dot" />
                  <strong>No diagnostic model connected</strong>
                </div>
                <p>
                  The local demo applies scripted rules. It does not calculate
                  diagnostic probabilities.
                </p>
              </section>
            </>
          )}
        </aside>
      </div>
      {confirmNew && (
        <Dialog
          title="Start a new intake?"
          onClose={() => setConfirmNew(false)}
        >
          <p className="dialog-description">
            Your current unsaved draft will be cleared. Saved case records will
            stay available.
          </p>
          <div className="dialog-actions">
            <button
              className="button secondary"
              onClick={() => setConfirmNew(false)}
            >
              Keep this draft
            </button>
            <button
              className="button primary"
              onClick={() => {
                setConfirmNew(false);
                onNewDraft();
              }}
            >
              Start new case
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
