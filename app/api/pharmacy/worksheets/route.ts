import { connection } from "next/server";
import { getStaffAccess, requireStaffApi } from "@/lib/auth/staff";
import { checkOrigin, errorResponse, privateHeaders, readJson } from "@/lib/pharmacy/http";
import { PharmacyError } from "@/lib/pharmacy/validation";
import { getPharmacyStore } from "@/lib/pharmacy/store";
import { isObject, updateWorksheet, validId } from "@/lib/capstone/review";

export async function GET(request: Request) {
  await connection();
  try {
    const denied = await requireStaffApi();
    if (denied) return denied;
    checkOrigin(request);
    const id = new URL(request.url).searchParams.get("id");
    const store = await getPharmacyStore();
    if (id === null) return Response.json(await store.listWorksheets(), { headers: privateHeaders });
    if (!validId(id)) throw new PharmacyError("Invalid worksheet ID.");
    const record = await store.readWorksheet(id);
    if (!record) throw new PharmacyError("Worksheet not found.", 404);
    return Response.json(record, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const access = await getStaffAccess();
    if (access.status !== "authorized" && access.status !== "demo")
      throw new PharmacyError(
        access.message,
        access.status === "unauthenticated" ? 401 : access.status === "unavailable" ? 503 : 403,
      );
    const body = await readJson(request);
    if (!isObject(body) || !validId(body.id)) throw new PharmacyError("Invalid worksheet request.");
    const store = await getPharmacyStore();
    const current = await store.readWorksheet(body.id);
    const record = updateWorksheet(
      current,
      body,
      access.status === "authorized" ? access.user.email : null,
    );
    if (!current && record.sourceCaseId) await store.get(record.sourceCaseId);
    if (!(await store.saveWorksheet(record, current?.version ?? 0)))
      throw new PharmacyError(
        "Another reviewer updated this worksheet. Reopen it to see their changes.",
        409,
      );
    return Response.json(record, { headers: privateHeaders, status: current ? 200 : 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const denied = await requireStaffApi();
    if (denied) return denied;
    const body = await readJson(request);
    if (
      !isObject(body) ||
      !validId(body.id) ||
      typeof body.version !== "number" ||
      !Number.isSafeInteger(body.version)
    )
      throw new PharmacyError("Invalid worksheet request.");
    const store = await getPharmacyStore();
    if (!(await store.deleteWorksheet(body.id, body.version)))
      throw new PharmacyError("The worksheet changed or was already removed.", 409);
    return Response.json({ deleted: true }, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
