import { runHostedDemo } from "./hosted-demo";

export const hostedDemo = true;

/** Classroom workflows run in this browser; no API or patient service is called. */
export async function demoFetch<T>(
  path: string,
  body: object,
  schema: { parse: (value: unknown) => T },
): Promise<T> {
  const result = await runHostedDemo(path, body);
  try {
    return schema.parse(result);
  } catch {
    throw new Error("The classroom response did not match its typed contract. No summary was accepted.");
  }
}
