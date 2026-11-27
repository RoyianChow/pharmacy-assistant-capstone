"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  ClipboardCheck,
  FileText,
  FlaskConical,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  CaseDeleteResponseSchema,
  CaseGetResponseSchema,
  type CaseSummary,
  type SavedCase,
} from "@/lib/classroom/case-contracts";
import { demoFetch } from "@/lib/classroom/client-demo";
import { questionIds } from "@/lib/classroom/contracts";
import AssessmentSummary from "./assessment-summary";
import Dialog from "./dialog";

const hostedDemo = true;

export type SampleCase = {
  id: string;
  patient: string;
  initials: string;
  title: string;
  category: "Intake" | "Prescription";
  status: "Awaiting review" | "Intake in progress" | "Review ready";
  time: string;
  color: string;
  note: string;
};
export const savedStatusLabels: Record<CaseSummary["status"], string> = {
  "review-ready": "Draft ready for review",
  "more-information": "More information needed",
  referral: "Professional review required",
  "outside-scope": "Outside demo pathways",
  "request-information": "Request more information",
  "verify-prescriber": "Verify with prescriber",
  "needs-pharmacist": "Pharmacist review needed",
};
export function formatSavedDate(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Toronto",
  }).format(new Date(value));
}

export function SavedCaseTable({
  cases,
  onOpen,
  compact = false,
}: {
  cases: CaseSummary[];
  onOpen: (id: string) => void;
  compact?: boolean;
}) {
  return (
    <div className="table-wrap">
      <table
        className="case-table saved-case-table"
        data-testid="saved-case-table"
      >
        <thead>
          <tr>
            <th>Saved case</th>
            {!compact && <th>Workflow</th>}
            <th>Recorded status</th>
            {!compact && <th>Saved · Ontario time</th>}
            <th>
              <span className="sr-only">Open saved case</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cases.length ? (
            cases.map((item) => (
              <tr key={item.id} onClick={() => onOpen(item.id)}>
                <td>
                  <button
                    className="patient-cell"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(item.id);
                    }}
                    aria-label={`Open saved case ${item.id}`}
                  >
                    <span
                      className={`patient-avatar ${item.kind === "assessment" ? "sage" : "lavender"}`}
                    >
                      {item.kind === "assessment" ? (
                        <MessageCircle size={15} />
                      ) : (
                        <FileText size={15} />
                      )}
                    </span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.id.slice(0, 8)} · SAVED SYNTHETIC</small>
                    </span>
                  </button>
                </td>
                {!compact && (
                  <td className="case-kind">
                    {item.kind === "assessment"
                      ? "Intake assessment"
                      : "Prescription review"}
                  </td>
                )}
                <td>
                  <span
                    className={`status-badge ${item.status === "review-ready" ? "ready" : "awaiting"}`}
                  >
                    <span />
                    {savedStatusLabels[item.status]}
                  </span>
                </td>
                {!compact && (
                  <td className="time-cell">
                    {formatSavedDate(item.createdAt)}
                  </td>
                )}
                <td>
                  <button
                    className="icon-button row-arrow"
                    aria-label={`View saved case ${item.id}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(item.id);
                    }}
                  >
                    <ChevronRight size={17} />
                  </button>
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={compact ? 3 : 5}>
                <div className="empty-search">
                  <ClipboardCheck size={25} />
                  <strong>No saved cases yet</strong>
                  <span>
                    Save an intake assessment or prescription review to see it
                    here.
                  </span>
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function CaseRecords({
  cases,
  samples,
  query,
  setQuery,
  onOpen,
  onSample,
  loading,
  error,
  onRefresh,
}: {
  cases: CaseSummary[];
  samples: SampleCase[];
  query: string;
  setQuery: (value: string) => void;
  onOpen: (id: string) => void;
  onSample: (item: SampleCase) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<"All cases" | "Intake" | "Prescription">(
    "All cases",
  );
  const filtered = cases.filter(
    (item) =>
      (filter === "All cases" ||
        (filter === "Intake"
          ? item.kind === "assessment"
          : item.kind === "prescription")) &&
      `${item.id} ${item.title} ${savedStatusLabels[item.status]}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="workflow-page">
      <div className="page-intro with-action">
        <div>
          <span className="eyebrow">CASE RECORDS</span>
          <h1>Your work, ready to revisit.</h1>
          <p>
            Locally saved synthetic snapshots, separate from the sample cases
            below.
          </p>
        </div>
        <button
          className="button secondary"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
          Refresh records
        </button>
      </div>
      <section className="panel records-panel">
        <div className="records-toolbar">
          <div className="filter-tabs">
            {(["All cases", "Intake", "Prescription"] as const).map((item) => (
              <button
                key={item}
                className={filter === item ? "selected" : ""}
                onClick={() => setFilter(item)}
              >
                {item}
                {item === "All cases" && <span>{cases.length}</span>}
              </button>
            ))}
          </div>
          <label className="record-search">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search saved cases…"
              aria-label="Search saved case records"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                aria-label="Clear record search"
              >
                <X size={14} />
              </button>
            )}
          </label>
        </div>
        {error ? (
          <div className="inline-error records-error" role="alert">
            <span>{error}</span>
            <button onClick={onRefresh}>Retry</button>
          </div>
        ) : loading && !cases.length ? (
          <div className="records-loading">
            <LoaderCircle size={20} className="spin" />
            <span>Loading saved demo records…</span>
          </div>
        ) : !filtered.length && cases.length ? (
          <div className="empty-search">
            <Search size={23} />
            <strong>No saved cases match</strong>
            <span>Try another concern, status, or case ID.</span>
          </div>
        ) : (
          <SavedCaseTable cases={filtered} onOpen={onOpen} />
        )}
        <div className="records-footer">
          <span>
            {filtered.length} of {cases.length} saved synthetic cases
          </span>
          <span>
            <ShieldCheck size={13} />
            {hostedDemo ? "Stored in this browser · survives reloads" : "Stored on this computer · survives reloads"}
          </span>
        </div>
      </section>
      <details className="panel samples-section">
        <summary>
          <span>
            <FlaskConical size={17} />
            <strong>Sample cases</strong>
            <small>
              {samples.length} authored fixtures · never saved records
            </small>
          </span>
          <ChevronRight size={16} />
        </summary>
        <p>
          These fixed examples illustrate the workflow. Starting one creates a
          new draft; it does not reopen a patient record.
        </p>
        <div className="sample-case-grid">
          {samples.map((item) => (
            <button key={item.id} onClick={() => onSample(item)}>
              <span className={`patient-avatar ${item.color}`}>
                {item.initials}
              </span>
              <span>
                <strong>{item.title}</strong>
                <small>{item.id} · SAMPLE</small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))}
        </div>
      </details>
      <div className="records-note">
        <ShieldCheck size={18} />
        <div>
          <strong>Immutable demo snapshots, with explicit deletion.</strong>
          <p>
            Saved intake answers and prescription review decisions can be
            reopened in full. A saved workflow status does not represent a
            completed clinical assessment, an issued prescription, or an
            authenticity decision.
          </p>
        </div>
      </div>
    </div>
  );
}

export function SavedCaseDialog({
  id,
  onClose,
  onDeleted,
}: {
  id: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  return <SavedCaseDetail key={id} id={id} onClose={onClose} onDeleted={onDeleted} />;
}

function SavedCaseDetail({
  id,
  onClose,
  onDeleted,
}: {
  id: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [record, setRecord] = useState<SavedCase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    let active = true;
    demoFetch("/api/cases", { action: "get", id }, CaseGetResponseSchema)
      .then((response) => {
        if (active) setRecord(response.case);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "This record could not be opened.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retry]);
  async function deleteRecord() {
    if (!record || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await demoFetch(
        "/api/cases",
        { action: "delete", id: record.id, expectedVersion: record.version },
        CaseDeleteResponseSchema,
      );
      onDeleted();
      onClose();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The record could not be deleted. Retry the deletion.",
      );
    } finally {
      setDeleting(false);
    }
  }
  return (
    <Dialog
      title={record?.title ?? "Saved case"}
      onClose={() => {
        if (!deleting) onClose();
      }}
      wide
      testId="case-detail-dialog"
    >
      {loading ? (
        <div className="records-loading">
          <LoaderCircle size={22} className="spin" />
          Opening saved case…
        </div>
      ) : (
        <>
          {error && (
            <div className="inline-error records-error" role="alert">
              <span>{error}</span>
              {!record && (
                <button onClick={() => {
                  setLoading(true);
                  setError(null);
                  setRetry((value) => value + 1);
                }}>
                  Retry
                </button>
              )}
            </div>
          )}
          {record && (
            <>
              <div className="saved-case-meta">
                <span className="eyebrow">
                  SAVED SYNTHETIC SNAPSHOT · VERSION {record.version}
                </span>
                <span>{formatSavedDate(record.createdAt)} · Ontario time</span>
                <code>{record.id}</code>
              </div>
              <div className="saved-case-detail">
                {record.kind === "assessment" ? (
                  <>
                    <section className="saved-answers">
                      <h3>Reviewed intake answers</h3>
                      <dl>
                        {questionIds.map((key) => (
                          <div key={key}>
                            <dt>{key.replace(/([A-Z])/g, " $1")}</dt>
                            <dd>{record.answers[key] ?? "Not supplied"}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                    <AssessmentSummary assessment={record.result} />
                  </>
                ) : (
                  <>
                    <section className="saved-rx-review">
                      <h3>Recorded review decision</h3>
                      <span className="status-badge awaiting">
                        <span />
                        {savedStatusLabels[record.review.decision]}
                      </span>
                      <h4>Operator&apos;s reason</h4>
                      <p>{record.review.reason}</p>
                      <h4>Reviewed prescription transcript</h4>
                      <pre>{record.transcript}</pre>
                      <div className="modal-note">
                        <ShieldCheck size={16} />
                        Authenticity not assessed. This records a review step.
                      </div>
                    </section>
                    <section className="saved-rx-extraction">
                      <h3>Parsed fields</h3>
                      <dl>
                        {Object.entries(record.result.fields).map(
                          ([key, value]) => (
                            <div key={key}>
                              <dt>{key}</dt>
                              <dd>{value ?? "Not identified"}</dd>
                            </div>
                          ),
                        )}
                      </dl>
                      <h4>Checks still requiring independent review</h4>
                      <ul>
                        {record.result.checks.map((check) => (
                          <li key={check.label}>
                            {check.label} — {check.status}
                          </li>
                        ))}
                      </ul>
                      <h4>Extraction notes</h4>
                      {record.result.notes.map((note, index) => (
                        <p key={index}>{note}</p>
                      ))}
                    </section>
                  </>
                )}
              </div>
              {confirmDelete ? (
                <div className="delete-confirmation">
                  <div>
                    <strong>Delete this saved case?</strong>
                    <p>
                      This removes only this snapshot from local records. Sample
                      fixtures and other cases stay available.
                    </p>
                  </div>
                  <div>
                    <button
                      className="button secondary"
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                    >
                      Keep case
                    </button>
                    <button
                      data-testid="confirm-delete-case"
                      className="button danger"
                      onClick={() => void deleteRecord()}
                      disabled={deleting}
                    >
                      {deleting ? (
                        <LoaderCircle size={15} className="spin" />
                      ) : (
                        <Trash2 size={15} />
                      )}
                      Delete permanently
                    </button>
                  </div>
                </div>
              ) : (
                <div className="saved-detail-actions">
                  <span>Saved snapshots cannot be edited.</span>
                  <button
                    data-testid="delete-case"
                    className="button danger-outline"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={15} />
                    Delete saved case
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </Dialog>
  );
}
