# Capstone evaluation report

**November 27, 2026.** The frozen prototype matched all 20 assessment outcomes and extracted 114 of 120 prescription fields. It missed the two prescription alert targets. One sentence-form order accounted for all of the extraction and alert errors. The assessment handoff and pharmacist decision both survived reload in browser tests. The remaining usability measure needs three first-time volunteers. [Frozen release](https://github.com/RoyianChow/pharmacy-assistant-capstone/tree/capstone-evaluation-freeze) · [Six-minute demo](capstone-demo.md)

## What the prototype does

### November 29 update

The November 29 application passed all **182 automated tests**, lint and the production build. The local browser rehearsals cover the pharmacist workflows described below. [Tested application revision](https://github.com/RoyianChow/pharmacy-assistant-capstone/commit/09b1374bd00ec02ee0d7c85b1d1805775c7ff1d7)

A pharmacist can now record **no prescription** or open a simulated prescription draft from an eligible assessment. The draft starts with the reviewed ingredient and links to the exact assessment revision. Staff confirm the other five fields and the patient profile, run verification, then record a decision. An incomplete check or a superseded source blocks completion. [Browser rehearsal](evaluation/linked-draft-browser.json)

The dashboard now shows the processing history for newly submitted intakes. In the local guided rehearsal, all 14 original answers and the final result matched 15 signed steps. The reviewer could reopen the case and its decision. Staff can also remove a fictional intake and its review history after deleting linked worksheets. A late retry of the deleted submission cannot recreate it. The PostgreSQL 16 storage check exercised two concurrent draft creations, stale deletion, linked record protection and a submission retry racing with deletion. [Intake browser evidence](evaluation/intake-browser-2026-11-29.json)

A new benchmark used **20 additional fictional prescriptions**, locked before either engine ran. With the same inputs, the November 27 corrected parser improved field extraction from **81/120 to 115/120** and detected **18/20** labelled issues. Of its 23 alerts, **18 were correct (78.3%)**. This falls short of the proposal's 80% precision target. Two orders accounted for all five false alerts and both missed issues. Version `.4` handles their explicit lip-site wording and number-bearing product names. That change has regression coverage. Its precision on an unopened benchmark is unknown. The original 40-case results below still describe the frozen release. [Paired scores and method](../data/followup/README.md) · [Per-order findings](evaluation/prescription-followup.json)

A fictional patient completes conversational intake. Jev can select approved questions with a guided fallback. A staff member reviews the original answers and records explicit observations for the adult Ontario allergic rhinitis or recurrent cold sore pathway. Deterministic rules return a possible option for pharmacist review, a request for information, referral or an outside-scope result. A warning takes precedence over a possible option. The patient-facing chat leaves prescribing decisions to the pharmacist.

In the typed-prescription workspace, the original order stays visible beside six editable fields: medicine, strength, dose, route, frequency and quantity. The three supported references cover Reactine Regular Strength (cetirizine 5 mg), Claritin Allergy 24 Hour (loratadine 10 mg) and Abreva (docosanol 10%). Findings cover missing fields, matches against reported active-ingredient allergies and current medicines, and a narrowly defined adult Claritin tablet-count check. The workspace identifies unsupported checks and shows references for each finding. [Product and pathway sources](../data/capstone/references.json)

```mermaid
flowchart TD
  Patient[Fictional patient intake] --> Intake[Saved answers, details and receipt]
  Intake --> Pathway[Staff pathway observations]
  Original[Original typed prescription] --> Fields[Six editable fields and patient profile]
  Pathway --> Check[Server checks current inputs]
  Fields --> Check
  Check --> Revision[Saved revision with findings and sources]
  Revision --> Decision[Reviewer decision, rationale and follow-up]
  Revision --> Edit[Staff edits input]
  Decision --> Edit
  Edit --> Check
  Decision --> Queue[Reopen from pharmacist dashboard]
```

SQLite stores the local demo and PostgreSQL supports the hosted workspace. Each worksheet retains its original and revised inputs, rule and reference versions, check timestamps and reviewer decisions. The worksheet links back to the submitted assessment when created from an intake. The server checks the current version and the actual inputs before accepting a decision. Worksheet review uses deterministic rules. Since November 29, the intake records verified accepted steps with the screening and reference versions, and the model and prompt metadata for applicable Jev calls. Older intake records display that their processing history was unavailable.

## Frozen evaluation

The Git tag `capstone-evaluation-freeze` points to commit `716f82a1d5ce286083bc672af7a062eb835042f2`. Code, reference catalogue, answer keys and scorer were committed before the first reserved run. Thirty assessments and thirty prescriptions were available for development. Twenty of each were held for final evaluation. The scorer checks for shared template families, duplicated case IDs and the required mix of cases. A separate authoring agent prepared the fictional labels. No pharmacist adjudicated them. [Dataset and scoring method](../data/README.md) · [Per-case results and file hashes](evaluation-results.json)

| Measure | Target | Reserved result |
| --- | --- | --- |
| Assessment outcome | ≥18/20 | **20/20**. Possible option 6/6, referral 5/5, more information 5/5, outside scope 4/4. |
| Designated warnings block options | Every designated warning | **4/4** returned referral with no option. |
| Six prescription fields, before editing | ≥114/120 | **114/120 (95%)**. Nineteen orders had six correct fields each. |
| Labelled prescription issues detected | ≥90% | **15/17 (88.2%)**, two missed. |
| Raised prescription alerts that were correct | ≥80% | **15/21 (71.4%)**, six false alerts. |
| Unsupported products | Manual review indicated | **4/4** identified as outside the supported list. |
| Source mapping | Each option and clinical finding has its expected reference | Zero cases with a citation-mapping failure against the catalogue. |
| Automated staff worksheet timing | ≥18/20 within 20 seconds | **20/20**. Median 0.561 s, slowest 0.677 s. |
| Volunteer usability | ≥2/3 volunteers complete both tasks unaided | **Unmeasured.** No participant observations were supplied. |

In case `P-R10`, a fictional topical order put the product, directions and supply quantity into sentences on one line. The frozen parser returned six blank fields, causing six missing-field alerts. Without a recognized ingredient the checker missed both the recorded allergy and the duplicate current medication. The original text remained available for manual correction. This illustrates how one extraction error can affect multiple findings. The 40 cases measured agreement with the project's fictional labels on structured staff observations and typed orders. They do not establish clinical accuracy or prescription authenticity.

The official OCP source opened from both the patient report and the staff worksheet using the keyboard. The citation check compares a finding with its expected published URL. Both medSask guideline PDFs were indexed and readable through search, but returned HTTP 403 on direct automated access in the test environment. Opening those two PDFs from every browser remains unverified. [Ontario College of Pharmacists](https://ocpinfo.com/pharmacy-professionals/expanded-scope-of-practice/minor-ailments/) · [Allergic rhinitis guideline](https://medsask.usask.ca/sites/medsask/files/2023-04/AllergicRhinitis_algorithm.pdf) · [Cold sore guideline](https://medsask.usask.ca/sites/medsask/files/2023-02/cold_sore_algorithm-2020.pdf)

## What changed after the freeze

The follow-up parser recognizes sentence boundaries before explicit instructions, preserves decimal amounts, transcribes named topical or oral routes and leaves conflicting values for clarification. An omitted route stays blank. Each new check records its rule version so a reviewer can identify which parser accompanied an earlier revision.

Four new fictional prose orders were authored independently before running the changed parser. Its first revision (`.2`, commit `4b1fbd6`) passed 3/4 cases and matched 21/24 fields. It caught both expected issues. One order used the words “a small amount” and produced three false missing-field alerts. Revision `.3` adds that literal wording and the written route “topical”. On rerun, all four examples matched their six fields and expected findings, including the order with an omitted route and the unsupported product. Those reruns establish regression coverage. A new, unopened evaluation set would be needed for a new estimate of precision and recall. [Follow-up cases](../tests/capstone-prose-followup.test.mjs) · [Parser regression tests](../tests/capstone-rx.test.mjs)

In a separate Chrome walkthrough of `.3`, a fresh fictional topical order preserved all six fields through save and reload. Its recorded allergy and current medicine produced exactly two ingredient findings. Reopening showed the `.3` stamp, and deletion was confirmed by a subsequent 404. The final code passed 169/169 automated tests, lint and the production build.

## Workflow and recovery checks

| Exercise | Observed result |
| --- | --- |
| Mobile intake → dashboard → staff worksheet | At 390 × 844 pixels, the patient completed 14 questions in local demo mode, opened an OCP source and submitted. The dashboard showed the expected fictional contact details and all 14 original answers. The linked worksheet retained the staff decision, rationale and follow-up after reload. Changing a warning required a fresh check and produced a referral in revision 2. [Pathway browser evidence](evaluation/pathway-browser.json) |
| Typed prescription → correction → decision | A missing route, reported allergy and duplicate were visible. The test supplied a corrected route and fictional profile, saved a draft, reopened it, ran a fresh check and recorded a decision. History retained the original text and prior findings. Stale-version and changed-input saves both returned HTTP 409. Deletion returned 200 and a subsequent read returned 404. [Prescription browser evidence](evaluation/typed-browser.json) |
| Local PostgreSQL persistence | The production storage adapter ran against disposable PostgreSQL 16. Concurrent saves of one revision yielded one winner. A duplicate create, stale decision and stale deletion were rejected. Reading the stored worksheet returned both revisions and the saved decision. The test then deleted its own worksheet. |
| Provider and reference failures | Tests exercised a timed-out Jev call, invalid provider JSON, unapproved choices and invalid input. Guided intake recovered from provider failures. A missing reference prevented a worksheet check from completing and left the saved draft available. [Jev tests](../tests/jev.test.mjs) · [Review tests](../tests/capstone-review.test.mjs) |
| Build checks on the frozen release | `npm test` passed 161/161. `npm run lint` and `npm run build` exited successfully on Next.js 16.4.6 and Node 22.14.0. |

Browser timing used one local Chromium 158 session with SQLite, from navigation to an empty staff worksheet through input, request, persistence and visible result. Each of the four outcomes was exercised five times. Human deliberation, external PDF loading, hosted database latency and live Jev calls were outside the timing. A 20-run automated pass cannot establish the volunteer target.

## Reproducing the evidence

1. On the frozen tag, run `node scripts/evaluate-capstone.mjs validate`. The reserved command and hash checks are documented in the [data guide](../data/README.md). Choose a new output path for an independent reproduction to preserve the published run.
2. Start the isolated local demo with `npm.cmd run dev:prescriptions`. Set `TYPESAFE_API_KEY` to a single space **in that command's shell environment** before starting to reproduce the guided run without changing the saved environment file. Open `http://localhost:3001`.
3. With `playwright-core` available, set `PLAYWRIGHT_QA_DIR` to its project directory and `CHROME_PATH` to the local Chromium executable if needed. Set `QA_SQLITE_PATH` to the local demo's `data/prescription-demo.sqlite` to include patient handoff and cleanup. Run `node scripts/verify-pathway-browser.mjs` and `node scripts/verify-typed-browser.mjs`. Both scripts accept an optional `--report=path.json`.
4. For the human study, use the same frozen release and the [anonymous volunteer protocol](evaluation/volunteer-usability.md). Record whether each of three people could complete the assessment and open an official source without a hint. December 4 is the proposed demonstration date.
