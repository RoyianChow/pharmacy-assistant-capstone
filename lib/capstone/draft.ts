import { matchProduct, type RxInput } from "./rx";

/** Additional checks that apply only to a new draft from a reviewed pathway. */
export function unresolvedDraftInputs(ingredient: string, input: RxInput): string[] {
  const findings: string[] = [];
  if (input.fields.medicine.trim() && matchProduct(input.fields.medicine)?.ingredient !== ingredient.toLowerCase())
    findings.push("The medicine differs from the reviewed pathway option (" + ingredient + "). Confirm the intended ingredient.");
  const unresolved = (values: string[]) => !values.length || values.some(value => /^(?:unknown|unsure|not (?:sure|known|recorded)|uncertain|n\/a|\?)$/i.test(value.trim()));
  if (unresolved(input.allergies) || unresolved(input.medications))
    findings.push("Confirm the allergy and current medication lists for this simulated draft. Record any explicitly reported negatives.");
  return findings;
}
