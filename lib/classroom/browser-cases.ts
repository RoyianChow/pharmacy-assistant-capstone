import { z } from "zod";
import {
  CaseDeleteResponseSchema,
  CaseGetResponseSchema,
  CaseListResponseSchema,
  CaseRequestSchema,
  CaseSaveResponseSchema,
  SavedCaseSchema,
  type CaseRequest,
  type CaseSaveRequest,
} from "./case-contracts";
import { caseInputIdentity, createCaseRecord, summarizeCase } from "./case-records";

const DATABASE_NAME = "pharmassist-classroom-synthetic-cases";
const DATABASE_VERSION = 1;
const CASES = "cases";
const DELETED_IDS = "deleted-ids";

const StoredEntrySchema = z.object({
  id: z.uuid(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  record: SavedCaseSchema,
}).strict().refine((entry) => entry.id === entry.record.id);

export class BrowserCaseError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function storageFailure(): BrowserCaseError {
  return new BrowserCaseError("Browser storage could not complete this synthetic case request. Check browser permissions and available space, then retry.", 503);
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let rejected = false;
    let request: IDBOpenDBRequest;
    try { request = factory.open(DATABASE_NAME, DATABASE_VERSION); }
    catch { reject(storageFailure()); return; }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CASES)) database.createObjectStore(CASES, { keyPath: "id" });
      if (!database.objectStoreNames.contains(DELETED_IDS)) database.createObjectStore(DELETED_IDS, { keyPath: "id" });
    };
    request.onerror = () => reject(storageFailure());
    request.onblocked = () => {
      rejected = true;
      reject(new BrowserCaseError("Another tab is blocking browser storage. Close the older tab and retry.", 503));
    };
    request.onsuccess = () => {
      const database = request.result;
      if (rejected) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

async function fingerprint(input: CaseSaveRequest): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new BrowserCaseError("Browser case storage requires a secure HTTPS connection or localhost.", 503);
  const bytes = new TextEncoder().encode(caseInputIdentity(input));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

/** All dependent IndexedDB requests stay inside active request callbacks. */
function transact(database: IDBDatabase, input: CaseRequest, hash: string | undefined): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const mode = input.action === "list" || input.action === "get" ? "readonly" : "readwrite";
    let transaction: IDBTransaction;
    try { transaction = database.transaction([CASES, DELETED_IDS], mode); }
    catch { reject(storageFailure()); return; }
    const records = transaction.objectStore(CASES);
    const tombstones = transaction.objectStore(DELETED_IDS);
    let result: unknown;
    let failure: Error | undefined;
    const fail = (error: unknown) => {
      failure = error instanceof BrowserCaseError ? error : storageFailure();
      transaction.abort();
    };
    const safely = (operation: () => void) => {
      try { operation(); } catch (error) { fail(error); }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? storageFailure());
    // Request errors abort the transaction by default. Reject only once the
    // transaction aborts; never report a successful save before it commits.
    transaction.onerror = () => { failure ??= storageFailure(); };

    if (input.action === "list") {
      const request = records.getAll();
      request.onsuccess = () => safely(() => {
        const cases = request.result.map((raw) => summarizeCase(StoredEntrySchema.parse(raw).record));
        cases.sort((left, right) => left.createdAt === right.createdAt ? (left.id < right.id ? -1 : left.id > right.id ? 1 : 0) : left.createdAt > right.createdAt ? -1 : 1);
        result = CaseListResponseSchema.parse({ mode: "demo", cases });
      });
      return;
    }

    if (input.action === "save-assessment" || input.action === "save-prescription") {
      const deleted = tombstones.get(input.id);
      deleted.onsuccess = () => safely(() => {
        if (deleted.result !== undefined) throw new BrowserCaseError("This case ID was deleted. Start a new draft to save another record.", 409);
        const request = records.get(input.id);
        request.onsuccess = () => safely(() => {
          if (request.result !== undefined) {
            const existing = StoredEntrySchema.parse(request.result);
            if (existing.fingerprint !== hash) throw new BrowserCaseError("This case ID already stores different inputs. Create a new draft ID to save the edited case.", 409);
            result = CaseSaveResponseSchema.parse({ mode: "demo", case: existing.record, replayed: true });
            return;
          }
          const record = createCaseRecord(input);
          const entry = StoredEntrySchema.parse({ id: input.id, fingerprint: hash, record });
          records.add(entry);
          result = CaseSaveResponseSchema.parse({ mode: "demo", case: record, replayed: false });
        });
      });
      return;
    }

    const request = records.get(input.id);
    request.onsuccess = () => safely(() => {
      if (request.result === undefined) throw new BrowserCaseError("This synthetic case was not found. Refresh the case list.", 404);
      const existing = StoredEntrySchema.parse(request.result);
      if (input.action === "get") {
        result = CaseGetResponseSchema.parse({ mode: "demo", case: existing.record });
        return;
      }
      if (existing.record.version !== input.expectedVersion) throw new BrowserCaseError("The case version does not match. Refresh the record before deleting it.", 409);
      records.delete(input.id);
      // Only the random ID survives deletion, preventing a delayed save retry
      // from restoring any removed transcript, answers, result, or reason.
      tombstones.add({ id: input.id });
      result = CaseDeleteResponseSchema.parse({ mode: "demo", deletedId: input.id });
    });
  });
}

/** Hosted mode: synthetic records stay in this browser profile and origin. */
export async function runBrowserCases(raw: unknown): Promise<unknown> {
  const parsed = CaseRequestSchema.safeParse(raw);
  if (!parsed.success) throw new BrowserCaseError("Invalid synthetic case request. Confirm synthetic data and use the requested field format.", 400);
  if (typeof indexedDB === "undefined") throw new BrowserCaseError("Case storage is unavailable in this browser. Enable browser storage and retry.", 503);
  const input = parsed.data;
  // WebCrypto must finish before a readwrite transaction starts. Awaiting it
  // inside an active transaction would let IndexedDB auto-close that transaction.
  const hash = input.action === "save-assessment" || input.action === "save-prescription" ? await fingerprint(input) : undefined;
  const database = await openDatabase(indexedDB);
  try { return await transact(database, input, hash); }
  finally { database.close(); }
}
