# Secondary typed-prescription evaluation

This independently authored convenience set measures how the November 27 corrected prototype handles 20 fresh fictional orders. The code under evaluation is commit `4f44aad9659476b6d1737c9732bd4a6fa3988578`. A prior held-out evaluation identified an extraction weakness in sentence-form orders. Four regression examples had already influenced a correction. This new set includes sentence-form orders as well as labelled, mixed and multi-line layouts. The published 40-case evaluation and its thresholds retain their original scores. [Original report](../../docs/capstone-report.md)

## Cases and labels

The [20 examples](prescriptions.json) include 12 with seeded supported issues, four clear under the limited checks and four outside the supported product list. Fictional product names identify the four out-of-list products. Each fictional adult has an explicit test profile. Each order includes six expected fields, one expected status and an expected set of case-specific issue codes. The 12 seeded cases contain 20 labelled issues. All reference IDs point to the project's [dated reference registry](../capstone/references.json). The Canadian Claritin label supplies the narrowly scoped daily tablet-count reference. [Manufacturer label](https://www.claritin.ca/products/claritin/24-hour-tablets)

The case author used the documented product scope, previously published aggregate results, registry, and issue-code vocabulary. During authoring the author did not open the implementation, prior reserved case file or four regression examples, and did not run either engine. The conversation already disclosed the earlier failure and general examples of subsequent fixes. Related layouts and products deliberately recur. The sample was prepared for software evaluation and has no independent pharmacist adjudication.

## Prespecified scoring

1. Commit these files and the scoring script before running predictions. The run manifest should identify the exact data, scorer and engine commits. Do not replace a case or change its expected label after this lock. Any post-lock overlap discovery, scoring error or later correction belongs in a dated note.
2. Compare the six expected fields with extraction **before** reviewer edits. Ignore case, leading/trailing whitespace and repeated internal whitespace. All other wording must match the text. A missing or contradictory field has an empty gold value. Strength excludes a separate dosage form, such as “cream” after a percentage. An explicitly named route may be followed by a body site, which has no separate field. Brand names retain words and numbers that identify the product. Quantity includes the unit stated in the order. There are 120 field comparisons.
3. Count each issue code once per case. Missing means an absent or conflicting required field needs clarification. Allergy and duplicate labels indicate a recorded active-ingredient match within the three-product scope. Dose labels count only the documented adult Claritin rule. Report detected, missed and false alerts across all 20 orders, including any alerts on clear or unsupported orders. Report recall as detected / (detected + missed) and precision as detected / (detected + false). Return an undefined percentage if its denominator is zero.
4. Score status separately. A missing field takes precedence (`incomplete`). Complete orders with a supported finding are `flagged`, clear in-scope orders are `review`, and complete out-of-list orders are `unsupported`. For out-of-list orders, report whether the result explicitly leaves a check for manual review. No interaction, class allergy, comprehensive dose or document authenticity determination is labelled.
5. Report raw counts, per-case errors, sources and the tested release. The proposal's 95% field, 90% recall and 80% precision targets provide context. If comparing versions, run each fixed engine once on the identical sealed set using the same scorer. A secondary result describes this sample only. The original tagged evaluation and volunteer study are separate.

## Results from November 29, 2026

The case set, protocol and scorer were committed at `4934905847fcf79a0900e7db67c6fdc7ba0314c0` before the run. A single scorer invocation applied the two fixed releases to the same 20 previously unscored orders. Results were independently recounted from the case-level outputs. The runner used Node 22.14.0 and TypeScript 5.9.3. [Per-case results, source URLs and file hashes](../../docs/evaluation/prescription-followup.json)

| Measure on the secondary set | Original rules · `716f82a` | Corrected rules · `4f44aad` |
| --- | ---: | ---: |
| Extracted fields correct before edits | 81/120 (67.5%) | 115/120 (95.8%) |
| Correct worksheet status | 15/20 | 18/20 |
| Labelled issues detected (recall) | 12/20 (60.0%) | 18/20 (90.0%) |
| Raised alerts correct (precision) | 12/51 (23.5%) | 18/23 (78.3%) |
| Missed issues / false alerts | 8 / 39 | 2 / 5 |
| Outside-list orders marked for manual review | 3/4 | 4/4 |

The corrected release reached the contextual field and recall targets. Precision fell below 80% on this sample. Both remaining errors arose when extraction lost information present in the original order.

- **F-RX-13** included the site “to the lip border” between an explicitly stated route and frequency. The corrected parser left dose, route and frequency blank. Three missing-field alerts changed the expected clear review to incomplete.
- **F-RX-16** put “Claritin Allergy 24 Hour” and its strength on an unlabelled header line. The corrected parser left medicine and strength blank, raised two missing-field alerts and missed both the expected ingredient allergy and duplicate. Its result was incomplete.

After locking, normalized order-text comparisons found zero exact matches with the 50 original benchmark prescriptions and four known regression examples. This comparison ignored case and whitespace. The chosen products and kinds of problems recur by design. These 20 purposefully selected examples describe performance on the stated layouts and product references. They provide no estimate of prevalence in practice or clinical accuracy. Findings in the results link to URLs in the appropriate case reference lists. That comparison checks catalogue membership only.

To reproduce the paired run at the repository root, choose an output path that does not already exist. The scorer reads the committed fixture and the two committed engines.

```powershell
node scripts/score-prescription-followup.mjs 4934905847fcf79a0900e7db67c6fdc7ba0314c0 docs/evaluation/prescription-followup-reproduction.json
```
