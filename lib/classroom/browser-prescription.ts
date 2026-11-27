import {
  PrescriptionRequestSchema,
  PrescriptionResponseSchema,
  type PrescriptionResponse,
} from "./contracts";
import { runPrescriptionAgent } from "./demo-agents";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DIMENSION = 6000;
const MAX_PIXELS = 12_000_000;
const MAX_TEXT_LENGTH = 12_000;
let extractionBusy = false;

type ExtractionResult = {
  text: string;
  truncated: boolean;
};

function recognizedType(bytes: Uint8Array) {
  if (new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") {
    return "application/pdf";
  }
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) {
    return "image/png";
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return "image/jpeg";
  }
  return null;
}

/** Inspect the bounded file before asking an image decoder to allocate pixels. */
function checkImageDimensions(bytes: Uint8Array, type: "image/png" | "image/jpeg") {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  if (type === "image/png") {
    if (bytes.length < 33 || new TextDecoder().decode(bytes.slice(12, 16)) !== "IHDR") {
      throw new Error("This PNG could not be decoded. Choose a valid still image.");
    }
    width = view.getUint32(16);
    height = view.getUint32(20);
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      if (length > bytes.length - offset - 12) {
        throw new Error("This PNG has invalid image data. Choose another file.");
      }
      const chunk = new TextDecoder().decode(bytes.slice(offset + 4, offset + 8));
      if (chunk === "acTL") {
        throw new Error("Use one still image. Animated PNG images are not supported.");
      }
      offset += length + 12;
      if (chunk === "IEND") break;
    }
  } else {
    const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    for (let offset = 2; offset + 3 < bytes.length;) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset += 1;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || length > bytes.length - offset) break;
      if (frameMarkers.has(marker) && length >= 8) {
        height = view.getUint16(offset + 3);
        width = view.getUint16(offset + 5);
        break;
      }
      offset += length;
    }
  }
  if (!width || !height) {
    throw new Error("This image could not be decoded. Choose a valid PNG or JPG.");
  }
  if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    throw new Error("Use an image of at most 12 megapixels and 6000 pixels per side.");
  }
}

function extractInWorker(bytes: Uint8Array, type: string): Promise<ExtractionResult> {
  return new Promise((resolve, reject) => {
    const isPdf = type === "application/pdf";
    const workerUrl = new URL(
      isPdf ? "/demo/classroom/hosted-assets/pdf-worker.mjs" : "/demo/classroom/hosted-assets/ocr-worker.mjs",
      window.location.href,
    );
    const worker = new Worker(workerUrl, { type: "module" });
    let settled = false;
    const finish = (error: Error | null, result?: ExtractionResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else resolve(result!);
    };
    const timer = window.setTimeout(() => {
      finish(new Error(isPdf
        ? "PDF reading exceeded 30 seconds. Use a smaller PDF or type the transcript manually."
        : "Browser OCR exceeded 60 seconds. Try a smaller, clearer image or type the transcript manually."));
    }, isPdf ? 30_000 : 60_000);
    worker.onerror = () => finish(new Error(
      "The browser document reader could not start. Reload the page or enter the transcript manually.",
    ));
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const payload = event.data;
      if (!payload || typeof payload !== "object") return;
      const result = payload as { reader?: unknown; ok?: unknown; text?: unknown; truncated?: unknown; error?: unknown };
      // The inlined PDF.js worker can also emit its own startup messages.
      if (result.reader !== "pharmassist-browser-v1") return;
      if (result.ok === false) {
        finish(new Error(typeof result.error === "string"
          ? result.error
          : "This document could not be read. Enter the transcript manually."));
      } else if (result.ok === true && typeof result.text === "string"
        && result.text.length <= MAX_TEXT_LENGTH && typeof result.truncated === "boolean") {
        finish(null, { text: result.text, truncated: result.truncated });
      } else {
        finish(new Error("The document reader returned an invalid draft. Enter the transcript manually."));
      }
    };
    worker.postMessage({ bytes, type }, [bytes.buffer as ArrayBuffer]);
  });
}

/** Hosted synthetic mode: documents stay in browser memory; only static assets download. */
export async function runBrowserPrescription(form: FormData): Promise<PrescriptionResponse> {
  if (typeof window === "undefined") {
    throw new Error("Browser document reading is unavailable. Enter a transcript manually.");
  }
  if (form.get("synthetic") !== "true") {
    throw new Error("Confirm this document contains authored synthetic data only.");
  }
  const file = form.get("file");
  if (file === null) {
    const input = PrescriptionRequestSchema.safeParse({ synthetic: true, text: form.get("text") });
    if (!input.success) throw new Error("Enter a non-empty synthetic transcript of at most 30,000 characters.");
    return runPrescriptionAgent(input.data.text);
  }
  if (typeof Worker === "undefined") {
    throw new Error("This browser cannot extract document text. Enter the transcript manually instead.");
  }
  if (!(file instanceof File)) throw new Error("Choose a valid PDF or image file.");
  if (!file.size || file.size > MAX_FILE_BYTES) {
    throw new Error("Choose a non-empty file no larger than 10 MB.");
  }
  if (extractionBusy) {
    throw new Error("Another document is being read in this browser. Wait for it to finish and retry.");
  }
  extractionBusy = true;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = recognizedType(bytes);
    if (!type || type !== file.type) {
      throw new Error("File contents must match PDF, PNG, or JPEG format.");
    }
    if (type !== "application/pdf") checkImageDimensions(bytes, type);
    const extracted = await extractInWorker(bytes, type);
    const truncation = extracted.truncated
      ? ["The extracted transcript was truncated to 12,000 characters. Check the original document and complete it manually."]
      : [];
    if (type !== "application/pdf") {
      const emptyDraft = runPrescriptionAgent("", "ocr-draft");
      return PrescriptionResponseSchema.parse({
        ...emptyDraft,
        sourceText: extracted.text,
        notes: [
          "A Tesseract.js English model read this PNG/JPG inside this browser. The document was not uploaded or sent to an OCR provider.",
          "This is an unconfirmed OCR draft. Compare every line with the image, correct errors, and explicitly confirm the transcript before parsing the six fields.",
          "Handwriting and poor-quality photos may not be readable. OCR cannot establish clinical correctness or prescription authenticity.",
          ...truncation,
        ],
      });
    }
    if (!extracted.text.trim()) {
      return runPrescriptionAgent("", "no-text", [
        "This PDF has no embedded text. Browser OCR accepts PNG/JPG only. Export the scanned page as an image or enter the transcript manually.",
      ]);
    }
    return runPrescriptionAgent(extracted.text, "text-extracted", [
      "PDF text was extracted in browser memory. Compare it with the original document; the file was not uploaded.",
      ...truncation,
    ]);
  } finally {
    extractionBusy = false;
  }
}
