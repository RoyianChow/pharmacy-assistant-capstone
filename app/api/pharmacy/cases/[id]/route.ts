import { connection } from "next/server";
import { requireStaffApi } from "@/lib/auth/staff";
import { checkOrigin, errorResponse, privateHeaders, readJson } from "@/lib/pharmacy/http";
import { getPharmacyStore } from "@/lib/pharmacy/store";
import { PharmacyError, validateId, validateReview } from "@/lib/pharmacy/validation";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context) {
  try {
    const denied = await requireStaffApi();
    if (denied) return denied;
    const id = validateId((await context.params).id);
    const body = await readJson(request);
    const version = body && typeof body === "object" && "version" in body ? body.version : null;
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
      throw new PharmacyError("Reload the assessment before deleting it.");
    }
    const store = await getPharmacyStore();
    await store.deleteCase(id, version);
    return Response.json({ deleted: true }, { headers: privateHeaders });
  } catch (error) {
    const response = errorResponse(error);
    if (error instanceof PharmacyError && error.status === 409 && /^worksheet\/(assessment|prescription)\/[0-9a-f-]{36}$/i.test(error.code ?? "")) {
      response.headers.set("X-Linked-Worksheet", error.code!);
    }
    return response;
  }
}

export async function GET(request: Request, context: Context) {
  await connection();
  try {
    const denied = await requireStaffApi();
    if (denied) return denied;
    checkOrigin(request);
    const id = validateId((await context.params).id);
    const store = await getPharmacyStore();
    return Response.json({ case: await store.get(id) }, { headers: privateHeaders });
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const denied = await requireStaffApi();
    if (denied) return denied;
    const review = validateReview(await readJson(request));
    const id = validateId((await context.params).id);
    const store = await getPharmacyStore();
    return Response.json({ case: await store.review(id, review) }, { headers: privateHeaders });
  } catch (error) { return errorResponse(error); }
}
