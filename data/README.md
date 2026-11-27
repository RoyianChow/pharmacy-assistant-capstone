# Fictional capstone evaluation cases

The [development set](capstone/development.json) contains 30 assessments and 30 typed prescriptions. The [reserved set](capstone/reserved.json) contains 20 of each. A separate authoring agent prepared the examples and expected labels from the project requirements and the dated [reference catalogue](capstone/references.json) before running the production rules against them. These are simulated software benchmarks with no independent clinical adjudication.

Each row contains an ID, template family, inputs, expected output and reference IDs. Assessment vignettes are accompanied by the staff observations to enter into the structured worksheet. A typical rhinitis presentation means mild intermittent symptoms with a recognizable trigger. A typical cold sore presentation means a familiar recurrent lip-border episode in its first 48 hours. Clear history means the simulated staff member has reviewed medication, allergy and health factors. An unanswered item is marked unknown. The scorer tests the decision on those recorded observations; it does not infer them from free text.

Prescription inputs include the original order, recorded ingredient allergies and current medicines. Blank field labels and omitted labels stay empty. The gold fields transcribe the original text even when the order is incomplete or contains an intentionally incorrect strength or dose. The layouts and assessment vignette families are assigned wholly to one split. Both splits cover the same products, structured questions and clinical rules, so some normalized observations can coincide.

## Scoring

From the repository root, run `node scripts/evaluate-capstone.mjs validate` to verify split sizes, family isolation, IDs and final strata. Run `node scripts/evaluate-capstone.mjs development` to inspect development behavior. After freezing the dataset, code and scorer in Git, run the reserved set once:

```powershell
$revision = git rev-parse 'capstone-evaluation-freeze^{commit}'
node scripts/evaluate-capstone.mjs reserved $revision docs/evaluation-results.json
```

Substitute the recorded freeze tag if it differs. The reserved command reads both engines, the answer key and source registry from that commit, checks that the running scorer matches the frozen file and refuses to overwrite an existing report. Results include per-case discrepancies and SHA-256 fingerprints computed with LF line endings.

Status accuracy uses all assessment rows. Extraction compares all six fields before staff corrections, ignoring case, surrounding and repeated whitespace. Issue recall and precision use unique issue codes per prescription, including false alerts on clear and unsupported cases. Missing alerts, unsupported handling, marked warnings and citation-to-reference matches are reported explicitly. CPU timings cover the two pure prescription functions in Node. Page timings, failure-recovery exercises and the volunteer study require separate evidence.

The browser image classifier uses a different corpus. Its images and scores are independent of these 100 cases.
