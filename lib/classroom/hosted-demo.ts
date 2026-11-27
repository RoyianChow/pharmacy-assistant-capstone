import { IntakeRequestSchema, PrescriptionRequestSchema } from "./contracts";
import { runAssessmentAgent, runIntakeAgent, runPrescriptionAgent } from "./demo-agents";

/** The hosted classroom demo processes inputs in the visitor's browser. */
export async function runHostedDemo(path: string, body: object): Promise<unknown> {
  if (body instanceof FormData) {
    if (path !== "/api/prescription") throw new Error("This workflow accepts text answers only.");
    const { runBrowserPrescription } = await import("./browser-prescription");
    return runBrowserPrescription(body);
  }

  const input = { ...body, synthetic: true };
  switch (path) {
    case "/api/intake":
      return runIntakeAgent(IntakeRequestSchema.parse(input).answers);
    case "/api/assessment":
      return runAssessmentAgent(IntakeRequestSchema.parse(input).answers);
    case "/api/prescription":
      return runPrescriptionAgent(PrescriptionRequestSchema.parse(input).text);
    case "/api/cases": {
      const { runBrowserCases } = await import("./browser-cases");
      return runBrowserCases(input);
    }
    default:
      throw new Error("This workflow is unavailable in the hosted demo.");
  }
}
