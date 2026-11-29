export const RX_KEYS = ["medicine", "strength", "dose", "route", "frequency", "quantity"] as const;
type Field = typeof RX_KEYS[number];
export type RxFields = Record<Field, string>;
export type RxInput = { original: string; fields: RxFields; allergies: string[]; medications: string[] };
export const RX_RULE_VERSION = "typed-rx-2026-11-29.4";
export const RX_SOURCE_DATE = "2026-11-27";
export const EMPTY_RX: RxFields = { medicine: "", strength: "", dose: "", route: "", frequency: "", quantity: "" };
const CLARITIN_LABEL = "https://www.claritin.ca/products/claritin/24-hour-tablets";
const REVIEW_SOURCE = "https://ocpinfo.com/pharmacy-professionals/rules-and-standards-of-the-profession/practice-policies-guidelines/dispensing-components-included-in-the-usual-and-customary-fee/";
type Product = { name: string; aliases: string[]; ingredient: string; strength: string; form: string; source: string };
export const RX_PRODUCTS: Product[] = [
  { name: "Reactine Regular Strength", aliases: ["reactine regular strength", "reactine", "cetirizine", "cetirizine hcl", "cetirizine hydrochloride"], ingredient: "cetirizine", strength: "5 mg", form: "tablet", source: "https://health-products.canada.ca/noc-ac/nocInfo?no=37087" },
  { name: "Claritin Allergy 24 Hour", aliases: ["claritin allergy 24 hour", "claritin allergy 24hr", "claritin allergy", "claritin", "loratadine"], ingredient: "loratadine", strength: "10 mg", form: "tablet", source: CLARITIN_LABEL },
  { name: "Abreva", aliases: ["abreva", "docosanol", "1-docosanol"], ingredient: "docosanol", strength: "10%", form: "cream", source: "https://health-products.canada.ca/lnhpd-bdpsnh/info?licence=80120191" },
];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 20 && value.every(entry => typeof entry === "string" && entry.trim() && entry.length <= 160);
}
export function isRxInput(value: unknown): value is RxInput {
  if (!record(value) || typeof value.original !== "string" || !value.original.trim() || value.original.length > 5000) return false;
  const fields = value.fields;
  return record(fields) && RX_KEYS.every(key => typeof fields[key] === "string" && fields[key].length <= 160)
    && validList(value.allergies) && validList(value.medications);
}

const doseText = String.raw`\d+(?:\.\d+)?\s*(?:tablets?|capsules?|g|mL)|(?:a )?(?:thin layer|small amount)`;
const routeText = "by mouth|oral(?:ly)?|topical(?:ly)?";
const frequencyText = String.raw`(?:once|twice|(?:three|four|five|six) times) (?:daily|a day|per day)|daily|every \d+ hours?`;
const explicitDirections = new RegExp(
  String.raw`^(?:sig:\s*)?(?:take|apply)\s+(${doseText})(?:\s+(${routeText}))?\s+(${frequencyText})\.?$`, "i",
);

const lipDirections = new RegExp(
  String.raw`^(?:sig:\s*)?apply\s+(${doseText})\s+(topical(?:ly)?)\s+(?:to|on)\s+(?:the\s+)?(?:lip border|(?:upper |lower )?lip|lips)\s+(${frequencyText})\.?$`,
  "i",
);

const labels: Record<string, Field> = {
  medicine: "medicine", medication: "medicine", drug: "medicine", product: "medicine", "drug name": "medicine",
  strength: "strength", concentration: "strength", dose: "dose", dosage: "dose", "dose per use": "dose",
  route: "route", "route of administration": "route", frequency: "frequency", schedule: "frequency",
  quantity: "quantity", qty: "quantity", dispense: "quantity", supply: "quantity",
};
// A period starts a new instruction only before a recognized clause. Decimal points stay intact.
const clauseBoundary = new RegExp(
  "[\\n;|]+|\\.\\s+(?=(?:take|apply|supply|dispense|qty)\\b|(?:rx|sig|" + Object.keys(labels).join("|") + ")\\s*[:=])",
  "i",
);
const placeholder = /^(?:unknown|unsure|not (?:provided|known|stated|specified|recorded)|missing|unclear|n\/a|none|[-?]+)$/i;
function fieldValue(text: string) {
  const trimmed = text.trim();
  return !trimmed || placeholder.test(trimmed) ? "" : trimmed;
}

/** Extract only text present in the original. Disagreeing values must be clarified. */
export function extractRx(text: string): RxFields {
  const seen = new Map<Field, Set<string>>();
  function put(key: Field, raw: string) {
    const values = seen.get(key) ?? new Set<string>();
    values.add(fieldValue(raw));
    seen.set(key, values);
  }
  for (const line of text.split(clauseBoundary).map(value => value.trim()).filter(Boolean)) {
    const labelled = /^([\w ]+?)\s*[:=]\s*(.*)$/.exec(line);
    if (labelled && Object.hasOwn(labels, labelled[1].toLowerCase())) {
      put(labels[labelled[1].toLowerCase()], labelled[2]);
      continue;
    }
    // Recognize a standalone medicine/strength line and simple directions.
    const header = /^(?:Rx:\s*)?([a-z0-9][a-z0-9 -]*?)\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|%))(?:\s+(?:tablets?|cream))?\.?$/i.exec(line);
    // Numbers belong to the medicine name only when the full name is a known alias.
    // For example, two different strengths on one header need explicit clarification.
    if (header && (!/\d/.test(header[1]) || RX_PRODUCTS.some(product => product.aliases.includes(normalized(header[1]))))) {
      put("medicine", header[1]); put("strength", header[2]);
      continue;
    }
    const directions = explicitDirections.exec(line) ?? lipDirections.exec(line);
    if (directions) {
      put("dose", directions[1]);
      if (directions[2]) put("route", directions[2]);
      put("frequency", directions[3]);
      continue;
    }
    // An additional ambiguous direction or supply must not silently leave a previous value in place.
    if (/^(?:sig:\s*)?(?:take|apply)\b/i.test(line)) {
      put("dose", ""); put("route", ""); put("frequency", "");
      continue;
    }
    if (/^(?:dispense|qty|supply)\b/i.test(line)) {
      const quantity = /^(?:dispense|qty|supply)\s+(\d+(?:\.\d+)?(?:\s*(?:tablets?|capsules?|grams?|g|mL|tubes?))?)\.?$/i.exec(line);
      put("quantity", quantity?.[1] ?? "");
    }
  }
  const fields = { ...EMPTY_RX };
  for (const [key, values] of seen) {
    const [value] = values;
    if (values.size === 1 && value.length <= 160) fields[key] = value;
  }
  return fields;
}

function normalized(value: string) {
  return value.toLowerCase().replace(/[®™]/g, "").trim().replace(/\s+/g, " ");
}
function strengthValue(value: string) {
  return normalized(value).replace(/\s+/g, "").replace(/(\d)\.0+(?=[a-z%])/, "$1").replace(/\/(?:tab(?:let)?)$/, "").replace(/%w\/w$/, "%");
}
export function matchProduct(name: string) {
  const entry = normalized(name);
  for (const product of RX_PRODUCTS) {
    for (const alias of product.aliases) {
      if (entry === alias) return product;
      if (!entry.startsWith(alias + " ")) continue;
      const suffix = entry.slice(alias.length).trim()
        .replace(new RegExp("\\b" + product.form + "s?\\b", "g"), "").trim();
      if (!suffix || strengthValue(suffix) === strengthValue(product.strength)) return product;
    }
  }
}

type Finding = { code: string; message: string; source: string };
export type RxResult = {
  status: "incomplete" | "unsupported" | "flagged" | "review";
  findings: Finding[]; unchecked: string[]; references: { title: string; url: string }[]; ruleVersion: string; sourceDate: string;
};
// Exact, unambiguous tablet schedules for the single selected adult label rule.
const timesPerDay: Record<string, number> = {
  daily: 1, "once daily": 1, "once a day": 1, "every 24 hours": 1, qd: 1,
  "twice daily": 2, "twice a day": 2, "every 12 hours": 2, bid: 2,
  "three times daily": 3, "every 8 hours": 3, tid: 3, "four times daily": 4, "every 6 hours": 4, qid: 4,
};
export function verifyRx(fields: RxFields, allergies: string[], medications: string[]): RxResult {
  const findings: Finding[] = [];
  const unchecked = ["Interactions, inactive ingredients, class allergies, suitability for the individual and authorization to dispense require separate review."];
  const missing = RX_KEYS.filter(key => !fieldValue(fields[key]));
  for (const key of missing) {
    findings.push({ code: "missing:" + key, message: "Clarify the " + key + " with the source and enter the confirmed value.", source: REVIEW_SOURCE });
  }
  const product = matchProduct(fields.medicine);
  const strengthMatches = product && strengthValue(fields.strength) === strengthValue(product.strength);
  // An ingredient or abbreviated brand alone does not specify a particular strength.
  const namedProduct = normalized(fields.medicine);
  const explicitProduct = product && (namedProduct === normalized(product.name) || namedProduct === "claritin allergy");
  const supported = product && (strengthMatches || !fieldValue(fields.strength) || explicitProduct);
  if (supported) {
    if (!strengthMatches && fieldValue(fields.strength)) {
      findings.push({ code: "strength:mismatch", message: "The recorded strength differs from this product reference. Confirm the intended product.", source: product.source });
    }
    for (const [type, list] of [["allergy", allergies], ["duplicate", medications]] as const) {
      const label = type === "allergy" ? "allergy" : "current medication";
      if (list.some(value => matchProduct(value)?.ingredient === product.ingredient)) {
        findings.push({ code: type + ":" + product.ingredient,
          message: "The recorded " + label + " matches the selected active ingredient (" + product.ingredient + "). Review this entry.",
          source: product.source });
      }
      if (!list.length) unchecked.push("The " + label + " list was left blank.");
      const unmatched = list.filter(value => !matchProduct(value) && !/^(?:none|none (?:reported|known)|no known allergies|no current medications)$/i.test(value.trim()));
      if (unmatched.length) unchecked.push("Manual ingredient comparison needed for " + label + " entries: " + unmatched.join(", ") + ".");
    }
    if (product.ingredient === "loratadine" && strengthMatches && /^(?:oral|orally|by mouth|po)$/i.test(fields.route.trim())) {
      const count = /^(\d+(?:\.\d+)?)\s*(?:tablets?|tabs?)$/i.exec(fields.dose.trim());
      const frequency = timesPerDay[normalized(fields.frequency)];
      if (count && frequency > 0) {
        if (Number(count[1]) * frequency > 1) findings.push({ code: "dose:loratadine", message: "The entered tablet count per day exceeds the selected adult product label. Confirm the regimen with the prescriber.", source: product.source });
      } else unchecked.push("The Claritin adult daily tablet-count check could not interpret this dose or frequency.");
    } else unchecked.push("Daily dose and frequency have not been assessed for this entry.");
  } else {
    unchecked.push("Product or strength falls outside the three selected references. Ingredient, duplicate and dose checks require manual review.");
  }
  const status = missing.length ? "incomplete" : !supported ? "unsupported" : findings.length ? "flagged" : "review";
  const references = [{ title: "Ontario College of Pharmacists · Dispensing components", url: REVIEW_SOURCE }];
  if (product) references.push({ title: product.name + " · Canadian product reference", url: product.source });
  return { status, findings, unchecked, references, ruleVersion: RX_RULE_VERSION, sourceDate: RX_SOURCE_DATE };
}
