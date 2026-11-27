import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = path.join(root, "public", "demo", "classroom", "hosted-assets");
function copy(source, target) {
  const output = path.join(destination, target);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.copyFileSync(source, output);
}
function write(target, value) {
  const output = path.join(destination, target);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, value, "utf8");
}

const tesseract = path.dirname(require.resolve("tesseract.js/package.json"));
const core = path.dirname(require.resolve("tesseract.js-core/package.json"));
const language = path.dirname(require.resolve("@tesseract.js-data/eng/package.json"));
const unpdf = path.dirname(require.resolve("unpdf"));
copy(path.join(tesseract, "dist", "tesseract.esm.min.js"), "ocr/tesseract.esm.min.js");
copy(path.join(tesseract, "dist", "worker.min.js"), "ocr/worker.min.js");
copy(path.join(tesseract, "dist", "tesseract.min.js.LICENSE.txt"), "ocr/tesseract.LICENSE.txt");
copy(path.join(tesseract, "dist", "worker.min.js.LICENSE.txt"), "ocr/worker.LICENSE.txt");
for (const name of fs.readdirSync(core)) {
  // v7 also supports relaxed SIMD. Include every installed selection variant.
  if (/^tesseract-core(?:-[a-z]+)*\.wasm(?:\.js)?$/.test(name)) {
    copy(path.join(core, name), `ocr/core/${name}`);
  }
}
copy(path.join(core, "LICENSE"), "ocr/core/LICENSE.txt");
copy(path.join(language, "4.0.0_best_int", "eng.traineddata.gz"), "ocr/lang/eng.traineddata.gz");
copy(path.join(unpdf, "pdfjs.mjs"), "pdf/pdfjs.mjs");
copy(path.join(unpdf, "..", "LICENSE"), "pdf/LICENSE.txt");
const pdfModule = fs.readFileSync(path.join(unpdf, "index.mjs"), "utf8");
if (!pdfModule.includes('import("unpdf/pdfjs")')) {
  throw new Error("The pinned PDF module layout changed. Review browser asset preparation.");
}
write("pdf/index.mjs", pdfModule.replace('import("unpdf/pdfjs")', 'import("./pdfjs.mjs")'));

write("ocr-worker.mjs", `
import Tesseract from "./ocr/tesseract.esm.min.js";
const { createWorker, OEM, PSM } = Tesseract;
self.onmessage = async ({ data: { bytes, type } }) => {
  let worker;
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type }));
    if (!bitmap.width || !bitmap.height || bitmap.width > 6000 || bitmap.height > 6000 || bitmap.width * bitmap.height > 12000000) {
      throw new Error("Use an image of at most 12 megapixels and 6000 pixels per side.");
    }
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot prepare an image for OCR. Enter the transcript manually.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.filter = "grayscale(1)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    bitmap = undefined;
    const normalized = await canvas.convertToBlob({ type: "image/png" });
    const base = new URL("./ocr/", self.location.href);
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: new URL("worker.min.js", base).href,
      corePath: new URL("core/", base).href,
      langPath: new URL("lang", base).href,
      workerBlobURL: false,
      cacheMethod: "none",
      gzip: true,
      logger: () => {},
      errorHandler: () => {},
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(new Uint8Array(await normalized.arrayBuffer()), {}, { text: true });
    const text = data.text.replace(/\\u0000/g, "").trim();
    if (text.replace(/[^a-z0-9]/gi, "").length < 5 || !Number.isFinite(data.confidence) || data.confidence < 20) {
      throw new Error("No readable transcript was found. Use a sharper image of printed text or type the transcript manually.");
    }
    await worker.terminate();
    worker = undefined;
    self.postMessage({ reader: "pharmassist-browser-v1", ok: true, text: text.slice(0, 12000), truncated: text.length > 12000 });
  } catch (error) {
    self.postMessage({ reader: "pharmassist-browser-v1", ok: false, error: error instanceof Error ? error.message : "Browser OCR could not read this image. Enter the transcript manually." });
  } finally {
    bitmap?.close();
    if (worker) await worker.terminate().catch(() => {});
  }
};
`);

write("pdf-worker.mjs", `
import { extractText, getDocumentProxy } from "./pdf/index.mjs";
self.onmessage = async ({ data: { bytes } }) => {
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes, {
      verbosity: 0,
      maxImageSize: 16777216,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
    });
    if (pdf.numPages > 20) {
      throw new Error("Use a synthetic prescription PDF of 20 pages or fewer.");
    }
    const extracted = await extractText(pdf, { mergePages: true });
    const text = extracted.text.replace(/\\u0000/g, "");
    self.postMessage({ reader: "pharmassist-browser-v1", ok: true, text: text.slice(0, 12000), truncated: text.length > 12000 });
  } catch (error) {
    const tooManyPages = error instanceof Error && error.message.includes("20 pages");
    self.postMessage({ reader: "pharmassist-browser-v1", ok: false, error: tooManyPages ? error.message : "This PDF could not be read. Try a valid, unencrypted PDF or enter the transcript manually." });
  } finally {
    await pdf?.loadingTask.destroy();
  }
};
`);

console.log("Prepared same-origin browser OCR and PDF assets for the hosted synthetic demo.");
