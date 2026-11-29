"use client";

import { useCallback, useMemo, useState } from "react";
import ReviewPanel from "@/app/components/capstone-review";
import { unresolvedDraftInputs } from "@/lib/capstone/draft";
import type { ReviewRecord } from "@/lib/capstone/review-types";
import { EMPTY_RX, RX_KEYS, RX_PRODUCTS, extractRx, isRxInput, verifyRx, type RxFields } from "@/lib/capstone/rx";
import "./typed-prescription.css";

const EXAMPLE = [
  "Medicine: Claritin Allergy 24 Hour", "Strength: 10 mg", "Dose: 1 tablet",
  "Frequency: once daily", "Quantity: 10 tablets",
].join("\n");
const fieldLabels = { medicine: "Medicine", strength: "Strength", dose: "Dose", route: "Route", frequency: "Frequency", quantity: "Quantity" };
const statuses = { incomplete: "Clarification needed", unsupported: "Manual product review needed", flagged: "Findings to review", review: "Ready for reviewer assessment" };

function list(text: string) {
  return text.split(/[,;\n]/).map(value => value.trim()).filter(Boolean);
}

export default function TypedPrescription() {
  const [original, setOriginal] = useState("");
  const [parsedText, setParsedText] = useState<string | null>(null);
  const [fields, setFields] = useState<RxFields>({ ...EMPTY_RX });
  const [allergies, setAllergies] = useState("");
  const [source, setSource] = useState<ReviewRecord["sourceAssessment"]>();
  const [medications, setMedications] = useState("");
  const input = useMemo(() => ({ original, fields, allergies: list(allergies), medications: list(medications) }), [original, fields, allergies, medications]);
  const extracted = parsedText !== null && original === parsedText;
  const valid = isRxInput(input);
  const result = extracted && valid ? verifyRx(fields, input.allergies, input.medications) : null;
  const draftFindings = source && extracted && valid ? unresolvedDraftInputs(source.ingredient, input) : [];
  const restore = useCallback((saved: unknown, record: ReviewRecord) => {
    if (!isRxInput(saved)) return;
    setSource(record.sourceAssessment);
    setOriginal(saved.original); setParsedText(saved.original); setFields(saved.fields);
    setAllergies(saved.allergies.join("\n")); setMedications(saved.medications.join("\n"));
  }, []);

  function extract() {
    setFields(extractRx(original)); setParsedText(original);
  }

  return <section id="typed-prescription" className="typed-rx" aria-labelledby="typed-heading">
    <header><h2 id="typed-heading">Typed prescription review</h2><p>Enter the original fictional prescription, then compare the six fields before recording your review.</p></header>
    <div className="typed-rx-columns">
      <div className="typed-rx-source">
        <label htmlFor="rx-original">Original prescription text</label>
        <textarea id="rx-original" value={original} onChange={e => setOriginal(e.target.value)} maxLength={5000} rows={7} placeholder={"Medicine: …\nStrength: …\nDose: …\nRoute: …\nFrequency: …\nQuantity: …"} />
        <div className="typed-rx-actions">
          <button type="button" disabled={!original.trim() || extracted} onClick={extract}>Extract six fields</button>
          {!original && <button type="button" onClick={() => setOriginal(EXAMPLE)}>Load missing-route example</button>}
        </div>
        {parsedText !== null && !extracted && <p role="status">The original text changed. Extract the fields again to review this version.</p>}
        <details><summary>Supported products and references</summary><ul>
          {RX_PRODUCTS.map(product => <li key={product.name}><a href={product.source} target="_blank" rel="noreferrer">{product.name} · {product.strength} {product.form}</a></li>)}
        </ul></details>
      </div>
      <div>
        <fieldset disabled={!extracted}><legend>Editable prescription fields</legend>
          <div className="typed-rx-grid">{RX_KEYS.map(key => <label key={key} htmlFor={"rx-typed-" + key}>{fieldLabels[key]}
            <input id={"rx-typed-" + key} value={fields[key]} maxLength={160} placeholder={extracted ? "Clarify with source" : undefined}
              onChange={event => setFields({ ...fields, [key]: event.target.value })} />
          </label>)}</div>
        </fieldset>
        <fieldset disabled={!extracted}><legend>Recorded patient profile</legend>
          <p>Enter one ingredient or product per line. Enter “None reported” if the fictional record explicitly says so.</p>
          <div className="typed-rx-grid">
            <label htmlFor="rx-allergies">Recorded allergies<textarea id="rx-allergies" rows={2} maxLength={3200} value={allergies} onChange={event => setAllergies(event.target.value)} /></label>
            <label htmlFor="rx-current-meds">Current medications<textarea id="rx-current-meds" rows={2} maxLength={3200} value={medications} onChange={event => setMedications(event.target.value)} /></label>
          </div>
        </fieldset>
      </div>
    </div>
    {extracted && !valid && <p role="alert">Use up to 20 entries per profile list, with a maximum of 160 characters per entry.</p>}
    {result && <section className="typed-rx-findings" aria-label="Current prescription findings">
      <h3>{statuses[draftFindings.length ? "incomplete" : result.status]}</h3>
      {draftFindings.length > 0 && <ul>{draftFindings.map(message => <li key={message}>{message}</li>)}</ul>}
      {result.findings.length > 0 && <ul>{result.findings.map(finding => <li key={finding.code}>
        {finding.message} <a href={finding.source} target="_blank" rel="noreferrer">Reference</a>
      </li>)}</ul>}
      <h4>Checks requiring manual review</h4><ul>{result.unchecked.map(message => <li key={message}>{message}</li>)}</ul>
      <p>Rules {result.ruleVersion} · References checked {result.sourceDate}</p>
    </section>}
    <ReviewPanel kind="prescription" input={input} onRestore={restore} enabled={extracted && valid} />
  </section>;
}
