# Pharmacy Assistant capstone demonstration

Allow about six minutes. Use fictional records. For a local presentation, start `npm.cmd run dev:prescriptions` and open `http://localhost:3001`. The local demo uses SQLite. On the deployed site the pharmacist signs in with an approved account. The [results report](capstone-report.md) accompanies this demonstration.

| Time | Action | What the audience can verify |
| --- | --- | --- |
| 0:00–1:30 | Start at **Patient assessment**. Use the fictional adult pollen case in the [volunteer task sheet](evaluation/volunteer-usability.md). Complete intake and send the summary under a fictional name. Keep its receipt. | The intake preserves the original answers. The patient receives a next step and can open the Ontario source. |
| 1:30–2:30 | Open the matching case in **Pharmacy dashboard**, then **Review → Open pathway worksheet for this intake**. Confirm the location, age and typical symptoms, explicitly review the history and warnings, and choose **Save and check**. | The worksheet shows the possible option for pharmacist review and its sources. Change the warning answer to Yes and check again. The new revision calls for referral and removes the option. |
| 2:30–4:00 | From the dashboard open **Enter a typed prescription → Load missing-route example → Extract six fields**. The source omits the route. For the fictional history enter “loratadine” as an allergy and “Claritin” as a current medicine. Choose **Save and check**. | The route stays blank. Three distinct findings identify the missing route, ingredient allergy and duplicate. Open a product reference. |
| 4:00–5:15 | Simulate clarification from the prescriber that the route is oral. Enter it and **Save draft revision**. Run **Save and check** again. Choose **request clarification**, enter a reviewer name, rationale and follow-up for the remaining findings, and save the decision. | A saved edit requires a fresh check. The latest version resolves only the route finding. Earlier inputs and findings remain visible under revision history. |
| 5:15–6:00 | Reopen the prescription from **Pharmacist worksheets** in the dashboard. Expand the reviewed revision and show the decision, rationale and follow-up. Open the [evaluation report](capstone-report.md). | Persistence is visible after navigation. Explain which outcomes were measured on reserved fictional cases and which require human observation. |

The browser image classifier and local PaddleOCR example are optional after the core demonstration. A presentation can use the full typed workflow without either service.

### Demonstrate a draft from the assessment

Use this branch in place of the standalone typed example. After checking the eligible pollen assessment, choose **create simulated prescription draft**. Enter the reviewer's rationale and follow-up, then save the decision. The prescription workspace opens with the ingredient and a link to the source revision. Point out the five empty fields. Run a check to show what needs clarification. For a complete fictional rehearsal, use the sample inputs in the [linked draft browser exercise](../scripts/verify-linked-draft-browser.mjs). Check the completed draft and reopen it from the dashboard to show its saved review. On a second fictional case, **no prescription** records a decision without creating a draft.
