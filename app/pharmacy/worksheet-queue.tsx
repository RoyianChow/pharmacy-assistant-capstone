"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { ReviewListItem } from "@/lib/capstone/review-types";
import "../components/capstone-review.css";
export default function WorksheetQueue() {
  const [rows, setRows] = useState<ReviewListItem[] | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/pharmacy/worksheets", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setRows(data);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [refresh]);
  return (
    <section className="cap-queue">
      <h2>Pharmacist worksheets</h2>
      <p>
        <Link href="/pharmacy/pathways">Start an ailment pathway</Link> ·{" "}
        <Link href="/prescriptions#typed-prescription">Enter a typed prescription</Link>
      </p>
      {error ? (
        <p role="alert">
          Could not load worksheets. <button onClick={() => setRefresh((x) => x + 1)}>Retry</button>
        </p>
      ) : !rows ? (
        <p>Loading worksheets…</p>
      ) : rows.length === 0 ? (
        <p>No saved worksheets yet.</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={
                  (r.kind === "assessment" ? "/pharmacy/pathways" : "/prescriptions") +
                  "?review=" +
                  r.id +
                  (r.kind === "prescription" ? "#typed-prescription" : "")
                }
              >
                {r.kind === "assessment" ? "Assessment" : "Prescription"} · {r.id.slice(0, 8)}
              </Link>{" "}
              · {new Date(r.updated).toLocaleString()}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
