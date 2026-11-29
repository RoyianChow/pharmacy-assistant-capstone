"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Check, Decision, ReviewKind, ReviewRecord } from "@/lib/capstone/review-types";
import { decisionActions } from "@/lib/capstone/review-types";
import { PATHWAY_RULE_VERSION } from "@/lib/capstone/pathways";
import { RX_RULE_VERSION } from "@/lib/capstone/rx";
import "./capstone-review.css";

const endpoint = "/api/pharmacy/worksheets";
type Props = {
  kind: ReviewKind;
  input: unknown;
  enabled?: boolean;
  onRestore: (input: unknown, record: ReviewRecord) => void;
  sourceCaseId?: string;
};
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}
function Findings({ check }: { check: Check }) {
  return (
    <div>
      <strong>{check.status.replaceAll("_", " ")}</strong>
      <ul>
        {check.findings.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {check.unchecked.length > 0 && <p>Unchecked: {check.unchecked.join(" · ")}</p>}
      <div aria-label="Supporting references">
        {check.sources.map((s, i) => (
          <p key={i}>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.title}
            </a>
            {s.version && <small> · {s.version}</small>}
          </p>
        ))}
      </div>
      <small>
        {check.engine} · {check.version} · {new Date(check.at).toLocaleString()}
      </small>
    </div>
  );
}
export default function ReviewPanel({ kind, input, enabled = true, onRestore, sourceCaseId }: Props) {
  const router = useRouter();
  const [record, setRecord] = useState<ReviewRecord | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [decision, setDecision] = useState<Decision["action"] | "">("");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [follow, setFollow] = useState("");
  const restore = useRef(onRestore);
  useEffect(() => {
    restore.current = onRestore;
  }, [onRestore]);
  const id = useRef("");
  useEffect(() => {
    const controller = new AbortController();
    const saved = new URLSearchParams(location.search).get("review");
    id.current = saved || crypto.randomUUID();
    async function load() {
      try {
        if (saved) {
          const response = await fetch(endpoint + "?id=" + encodeURIComponent(saved), {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Could not reopen this worksheet.");
          const data: ReviewRecord = await response.json();
          if (data.kind !== kind || !data.revisions.length)
            throw new Error("This link belongs to a different worksheet.");
          if (!controller.signal.aborted) {
            restore.current(data.revisions[data.revisions.length - 1].input, data);
            setRecord(data);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not reopen worksheet.");
          setLoadFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [kind]);

  const latest = record?.revisions.at(-1);
  const changed = !latest || canonical(input) !== canonical(latest.input);
  const outdated = !!latest?.check && latest.check.version !== (kind === "assessment" ? PATHWAY_RULE_VERSION : RX_RULE_VERSION);
  const checked = enabled && !changed && !outdated && !!latest?.check;
  async function save(operation: "edit" | "check" | "decision" | "delete") {
    if (busy || loadFailed) return;
    if (
      operation === "delete" &&
      !window.confirm("Delete this fictional worksheet and all its revisions?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: operation === "delete" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: id.current,
          kind,
          version: record?.version ?? 0,
          sourceCaseId: record?.sourceCaseId ?? sourceCaseId,
          input,
          operation,
          action: decision,
          reviewer: name,
          rationale: reason,
          followUp: follow,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save worksheet.");
      if (operation === "delete") {
        router.push("/pharmacy");
        return;
      }
      setRecord(data);
      const draftId = data.revisions.at(-1)?.decision?.draftId;
      if (operation === "decision" && decision === "create simulated prescription draft" && draftId) {
        router.push("/prescriptions?review=" + encodeURIComponent(draftId) + "#typed-prescription");
        return;
      }
      const url = new URL(location.href);
      url.searchParams.set("review", id.current);
      url.searchParams.delete("case");
      history.replaceState(history.state, "", url);
      setDecision("");
      setReason("");
      setFollow("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Save could not be confirmed. Reopen the worksheet from the dashboard.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cap-review" aria-label="Versioned pharmacist review">
      <h3>Pharmacist decision record</h3>
      {record?.sourceAssessment && (
        <p>Simulated prescription draft for {record.sourceAssessment.ingredient}. Confirm the directions and patient profile, then run verification.
          {" "}<Link href={"/pharmacy/pathways?review=" + encodeURIComponent(record.sourceAssessment.id) + "#revision-" + record.sourceAssessment.revision}>
            Source assessment · revision {record.sourceAssessment.revision}
          </Link>
        </p>
      )}
      {record?.sourceCaseId && (
        <p>
          <Link href={"/pharmacy?case=" + encodeURIComponent(record.sourceCaseId)}>
            Linked assessment intake · {record.sourceCaseId}
          </Link>
        </p>
      )}
      {record && (
        <p>
          Worksheet {record.id.slice(0, 8)} · Revision {latest?.number} ·{" "}
          {latest?.decision ? "Decision recorded" : outdated ? "Recheck required" : latest?.check ? "Checked" : "Awaiting check"}
        </p>
      )}
      {record && (changed || !enabled) && (
        <p role="status">Inputs have changed. Run a fresh check before recording a decision.</p>
      )}
      {outdated && <p role="status">The rules have changed. Run a fresh check to review this input with the current version.</p>}
      <div className="cap-actions">
        <button
          type="button"
          disabled={busy || loadFailed || !enabled || !changed}
          onClick={() => save("edit")}
        >
          Save draft revision
        </button>
        <button
          type="button"
          disabled={busy || loadFailed || !enabled || checked}
          onClick={() => save("check")}
        >
          Save and check
        </button>
      </div>
      {error && (
        <p role="alert">
          {error} <a href="/pharmacy">Open dashboard</a>
        </p>
      )}
      {checked && latest?.check && <Findings check={latest.check} />}
      {checked && !latest?.decision && (
        <fieldset disabled={busy}>
          <legend>Record your simulated decision</legend>
          <label>
            Decision
            <select value={decision} onChange={(e) => setDecision(e.target.value as Decision["action"])}>
              <option value="">Choose a decision</option>
              {latest?.check && decisionActions(kind, latest.check, !!record?.sourceAssessment).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Reviewer name
            <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Rationale
            <textarea maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <label>
            Follow-up
            <textarea maxLength={2000} value={follow} onChange={(e) => setFollow(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!decision || !name.trim() || !reason.trim() || !follow.trim()}
            onClick={() => save("decision")}
          >
            Save reviewer decision
          </button>
        </fieldset>
      )}
      {record && (
        <>
          <h4>Revision history</h4>
          {record.revisions
            .slice()
            .reverse()
            .map((r) => (
              <details key={r.number} id={"revision-" + r.number}>
                <summary>
                  Revision {r.number} ·{" "}
                  {r.number !== latest?.number ? "Superseded" : outdated ? "Checked with earlier rules" : r.check ? "Checked" : "Awaiting check"}
                  {r.decision ? " · " + r.decision.action : ""}
                </summary>
                <pre>{JSON.stringify(r.input, null, 2)}</pre>
                {r.check && <Findings check={r.check} />}
                {r.decision && (
                  <p>
                    {r.decision.reviewer} · {new Date(r.decision.at).toLocaleString()}
                    <br />
                    Decision: {r.decision.action}
                    <br />
                    Rationale: {r.decision.rationale}
                    <br />
                    Follow-up: {r.decision.followUp}
                    {r.decision.draftId && <><br/><Link href={"/prescriptions?review=" + encodeURIComponent(r.decision.draftId) + "#typed-prescription"}>Open linked prescription draft</Link></>}
                  </p>
                )}
              </details>
            ))}
          <p>
            <button type="button" disabled={busy} onClick={() => save("delete")}>
              Delete fictional worksheet
            </button>{" "}
            · <a href="/pharmacy">Dashboard</a>
          </p>
        </>
      )}
    </section>
  );
}
