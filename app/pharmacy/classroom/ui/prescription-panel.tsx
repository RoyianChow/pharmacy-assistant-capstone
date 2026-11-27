"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Check,
  ClipboardList,
  FileText,
  LoaderCircle,
  ScanLine,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { demoFetch } from "@/lib/classroom/client-demo";
import {
  PrescriptionResponseSchema,
  type PrescriptionResponse,
} from "@/lib/classroom/contracts";
import { CaseSaveResponseSchema } from "@/lib/classroom/case-contracts";

const SAMPLE = [
  "SYNTHETIC DEMO — NOT FOR PATIENT CARE",
  "Medication: Example medicine A",
  "Strength: 10 mg",
  "Dose: 1 tablet",
  "Route: oral",
  "Frequency: once daily",
  "Quantity: 14 tablets",
].join("\n");

const FIELD_LABELS = {
  medication: "Medication",
  strength: "Strength",
  dose: "Dose",
  route: "Route",
  frequency: "Frequency",
  quantity: "Quantity",
} as const;
const FIELD_KEYS = Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[];

export default function PrescriptionPanel({
  onSaved,
}: {
  onSaved?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [text, setText] = useState("");
  const [result, setResult] = useState<PrescriptionResponse | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [drag, setDrag] = useState(false);
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const requestId = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  function clearReview() {
    setResult(null);
    setSaved(false);
    setConfirmed(false);
    setDecision("");
    setReason("");
    setError("");
    setSaveError("");
    requestId.current = "";
  }

  function chooseFile(candidate?: File) {
    if (!candidate) return;
    if (
      !["application/pdf", "image/png", "image/jpeg"].includes(candidate.type)
    ) {
      setError("Choose a PDF, JPG or PNG file.");
      return;
    }
    if (!candidate.size || candidate.size > 10 * 1024 * 1024) {
      setError("Choose a non-empty file up to 10 MB.");
      return;
    }
    clearReview();
    setFile(candidate);
    setPreview(URL.createObjectURL(candidate));
    setDraftMessage("");
    setText("");
  }

  function startNew() {
    clearReview();
    setFile(null);
    setPreview("");
    setDraftMessage("");
    setText("");
    if (fileInput.current) fileInput.current.value = "";
  }

  async function loadSampleImage() {
    setBusy(true);
    try {
      const response = await fetch("/demo/classroom/sample-prescription.png");
      if (!response.ok) throw new Error("Could not open the example image.");
      chooseFile(
        new File([await response.blob()], "sample-prescription.png", {
          type: "image/png",
        }),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not open the example image.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function extract() {
    if (!file) return;
    clearReview();
    setBusy(true);
    setDraftMessage("");
    try {
      const upload = new FormData();
      upload.set("synthetic", "true");
      upload.set("file", file);
      const draft = await demoFetch(
        "/api/prescription",
        upload,
        PrescriptionResponseSchema,
      );
      setText(draft.sourceText);
      if (draft.sourceText.trim()) {
        const limitNotice = draft.notes.find((note) =>
          note.includes("truncated"),
        );
        setDraftMessage(
          limitNotice ??
            "Compare the extracted text with your document. Correct any errors, then prepare the review.",
        );
      } else {
        setDraftMessage(
          file.type === "application/pdf"
            ? "No embedded text was found. Upload a page as a PNG or JPG, or type the transcript below."
            : "No readable text was found. Try a clearer image or type the transcript below.",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Document extraction failed.");
    } finally {
      setBusy(false);
    }
  }

  async function prepareReview() {
    clearReview();
    setBusy(true);
    try {
      const parsed = await demoFetch(
        "/api/prescription",
        { text },
        PrescriptionResponseSchema,
      );
      setResult(parsed);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not prepare the review.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveReview() {
    if (!result || !confirmed || !decision || !reason.trim() || saved || busy)
      return;
    setBusy(true);
    setSaveError("");
    requestId.current ||= crypto.randomUUID();
    try {
      await demoFetch(
        "/api/cases",
        {
          action: "save-prescription",
          id: requestId.current,
          confirmed: true,
          transcript: result.sourceText,
          decision,
          reason: reason.trim(),
        },
        CaseSaveResponseSchema,
      );
      setSaved(true);
      onSaved?.();
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : "Could not save this review.",
      );
    } finally {
      setBusy(false);
    }
  }

  const locked = busy || saved;

  return (
    <div className="rx-workspace">
      <div className="rx-heading">
        <div>
          <span className="eyebrow">PRESCRIPTION REVIEW</span>
          <h1>Review a prescription</h1>
          <p>
            Extract a fictional prescription, check its fields and record a
            decision.
          </p>
        </div>
      </div>
      <div className="rx-grid">
        <section className="rx-card">
          <div className="rx-card-title">
            <div className="rx-icon">
              <UploadCloud size={20} />
            </div>
            <div>
              <h2>Prescription input</h2>
              <p>Use synthetic documents and text only.</p>
            </div>
          </div>
          <input
            ref={fileInput}
            type="file"
            hidden
            aria-label="Upload synthetic prescription"
            accept="application/pdf,image/png,image/jpeg"
            disabled={locked}
            onChange={(e) => {
              chooseFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            className={`rx-drop ${drag ? "is-dragging" : ""}`}
            disabled={locked}
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!locked) chooseFile(e.dataTransfer.files[0]);
            }}
          >
            <ScanLine size={30} />
            <strong>
              {file
                ? "Choose a different document"
                : "Choose or drop a document"}
            </strong>
            <small>PDF, JPG or PNG · up to 10 MB</small>
          </button>
          <div className="rx-input-actions">
            <button
              className="rx-text-button"
              disabled={locked}
              onClick={loadSampleImage}
            >
              Try a sample image <ArrowRight size={14} />
            </button>
          </div>
          {file && (
            <div className="rx-file">
              <FileText size={18} />
              <span>
                <strong>{file.name}</strong>
              </span>
              <button
                disabled={locked}
                className="rx-icon-button"
                aria-label="Remove document"
                onClick={startNew}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {file &&
            preview &&
            (file.type.startsWith("image/") ? (
              <div className="rx-preview">
                <a href={preview} target="_blank" rel="noreferrer">
                  <Image
                    src={preview}
                    alt="Open the original synthetic document image"
                    width={900}
                    height={1200}
                    unoptimized
                    style={{ width: "auto", height: "auto" }}
                  />
                </a>
              </div>
            ) : (
              <div className="rx-pdf-preview">
                <a href={preview} target="_blank" rel="noreferrer">
                  Open original PDF <ArrowRight size={14} />
                </a>
              </div>
            ))}
          {file && (
            <button
              className="rx-secondary"
              disabled={locked || !!result || !!text.trim()}
              onClick={extract}
            >
              {busy && !result && !text && (
                <LoaderCircle className="spin" size={16} />
              )}
              Extract text from document
            </button>
          )}
          <div className="rx-divider">
            <span>Transcript</span>
          </div>
          {draftMessage && (
            <p className="rx-draft-note" role="status">
              {draftMessage}
            </p>
          )}
          <label className="rx-label" htmlFor="prescription-text">
            Original / corrected transcript
          </label>
          <textarea
            id="prescription-text"
            className="rx-textarea"
            rows={8}
            maxLength={12000}
            disabled={locked}
            placeholder={
              "Medication: …\nStrength: …\nDose: …\nRoute: …\nFrequency: …\nQuantity: …"
            }
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              clearReview();
            }}
          />
          <div className="rx-input-actions">
            <button
              className="rx-text-button"
              disabled={locked}
              onClick={() => {
                startNew();
                setText(SAMPLE);
              }}
            >
              Use a synthetic text example <ArrowRight size={14} />
            </button>
            <span>{text.length} / 12,000</span>
          </div>
          {error && (
            <p className="rx-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="rx-primary"
            disabled={locked || !text.trim() || !!result}
            onClick={prepareReview}
          >
            <ClipboardList size={16} />
            Prepare review
            <ArrowRight size={16} />
          </button>
        </section>
        <div className="rx-results-stack">
          <section className="rx-card">
            <div className="rx-card-title">
              <div className="rx-icon teal">
                <ClipboardList size={20} />
              </div>
              <div>
                <h2>Structured details</h2>
                <p>Medication and directions copied from labelled text</p>
              </div>
            </div>
            {!result ? (
              <div className="rx-empty">
                <FileText size={32} />
                <h3>Awaiting transcript review</h3>
                <p>
                  Check the text, then select Prepare review to inspect the six
                  fields.
                </p>
              </div>
            ) : (
              <>
                <div className="rx-fields">
                  {FIELD_KEYS.map((key) => (
                    <div key={key}>
                      <span>{FIELD_LABELS[key]}</span>
                      <strong
                        className={result.fields[key] ? "" : "rx-missing"}
                      >
                        {result.fields[key] ?? "Not provided"}
                      </strong>
                    </div>
                  ))}
                </div>
                {result.missingFields.length > 0 && (
                  <p className="rx-missing-notice">
                    {result.missingFields.length} missing field
                    {result.missingFields.length !== 1 && "s"}. Correct the
                    transcript or record a follow-up request.
                  </p>
                )}
                {result.notes
                  .filter((note) => note.startsWith("Conflicting"))
                  .map((note) => (
                    <p className="rx-missing-notice" key={note}>
                      {note}
                    </p>
                  ))}
              </>
            )}
          </section>
          <section className="rx-card">
            <div className="rx-card-title">
              <div className="rx-icon">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h2>Verification checklist</h2>
                <p>Field presence is checked when you prepare a review.</p>
              </div>
            </div>
            <div className="rx-check-row">
              <span>Required fields</span>
              <span className="rx-tag">
                {!result
                  ? "Awaiting input"
                  : result.missingFields.length
                    ? "Incomplete"
                    : "All six present"}
              </span>
            </div>
            <div className="rx-check-row">
              <span>Dose, allergies and interactions</span>
              <span className="rx-tag">Not checked</span>
            </div>
            <div className="rx-check-row">
              <span>Prescriber identity and authenticity</span>
              <span className="rx-tag">Not assessed</span>
            </div>
          </section>
          {result && (
            <section className="rx-card rx-review-card">
              <h2>Simulated reviewer decision</h2>
              <p>
                Save the confirmed transcript and your next step to local case
                records.
              </p>
              <label className="rx-label" htmlFor="review-decision">
                Decision
              </label>
              <select
                id="review-decision"
                disabled={locked}
                value={decision}
                onChange={(e) => {
                  setDecision(e.target.value);
                  requestId.current = "";
                }}
              >
                <option value="">Select a next step</option>
                <option value="request-information">
                  Request missing information
                </option>
                <option value="verify-prescriber">
                  Verify with the prescriber
                </option>
                <option value="needs-pharmacist">
                  Refer for pharmacist review
                </option>
              </select>
              <label className="rx-label" htmlFor="review-notes">
                Reason / follow-up notes
              </label>
              <textarea
                id="review-notes"
                className="rx-textarea"
                rows={3}
                maxLength={2000}
                disabled={locked}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  requestId.current = "";
                }}
              />
              <label className="rx-confirm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={locked}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                I checked this synthetic transcript and its extracted fields.
              </label>
              {saveError && (
                <p className="rx-error" role="alert">
                  {saveError}
                </p>
              )}
              {saved ? (
                <>
                  <p className="rx-status" role="status">
                    <Check size={16} />
                    Saved to case records.
                  </p>
                  <button className="rx-secondary" onClick={startNew}>
                    Start a new prescription review
                  </button>
                </>
              ) : (
                <button
                  className="rx-primary"
                  disabled={busy || !confirmed || !decision || !reason.trim()}
                  onClick={saveReview}
                >
                  <ClipboardList size={16} />
                  Save prescription review
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
