"use client";
// Turn what the holder picks (photos, screenshots, PDF statements) into small JPEG images for the AI reader (docs/25),
// entirely in the browser: nothing is uploaded until they press "Read".
import type { ImagePart } from "./providers";
import type { Extraction, ExtractedTxn } from "./extract";

export const MAX_FILES = 12;
export const MAX_PDF_PAGES = 8;
const MAX_DIM = 1700; // long edge in pixels: enough to read statement text, small enough to upload quickly
const MAX_IMAGE_B64 = 900_000; // per image (base64 chars)
export const BATCH_B64 = 3_700_000; // per request: the server platform rejects bodies over ~4.5 MB
export const BATCH_IMAGES = 6;

export type PreparedImage = ImagePart & { name: string; preview: string; page?: number };

async function canvasToJpeg(c: HTMLCanvasElement): Promise<string> {
  for (const q of [0.82, 0.7, 0.58, 0.45]) {
    const url = c.toDataURL("image/jpeg", q);
    const b64 = url.slice(url.indexOf(",") + 1);
    if (b64.length <= MAX_IMAGE_B64 || q === 0.45) return b64;
  }
  return "";
}

function fit(w: number, h: number): { w: number; h: number } {
  const s = Math.min(1, MAX_DIM / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

async function imageFileToPart(file: File): Promise<PreparedImage> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(`"${file.name}" could not be opened as a picture. Use a JPEG, PNG or WebP screenshot (iPhone HEIC photos: share as JPEG).`);
  }
  const { w, h } = fit(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser cannot prepare pictures.");
  ctx.fillStyle = "#fff"; // transparent PNGs would turn black as JPEG
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const base64 = await canvasToJpeg(c);
  return { mime: "image/jpeg", base64, name: file.name, preview: `data:image/jpeg;base64,${base64}` };
}

async function pdfToParts(file: File, onNote: (m: string) => void): Promise<PreparedImage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const pw = (e as { name?: string }).name === "PasswordException";
    throw new Error(pw ? `"${file.name}" is password protected. Remove the password first.` : `"${file.name}" could not be read as a PDF.`);
  }
  const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
  if (doc.numPages > pages) onNote(`"${file.name}" has ${doc.numPages} pages; only the first ${pages} are read. Split the PDF to read the rest.`);
  const out: PreparedImage[] = [];
  for (let n = 1; n <= pages; n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const { w } = fit(base.width * 2, base.height * 2);
    const viewport = page.getViewport({ scale: w / base.width });
    const c = document.createElement("canvas");
    c.width = Math.round(viewport.width);
    c.height = Math.round(viewport.height);
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare pictures.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport, canvas: c }).promise;
    const base64 = await canvasToJpeg(c);
    out.push({ mime: "image/jpeg", base64, name: file.name, page: n, preview: `data:image/jpeg;base64,${base64}` });
    page.cleanup();
  }
  await task.destroy();
  return out;
}

/** All pictures from the chosen files, in order. Throws a plain-language Error for an unusable file. */
export async function prepareFiles(files: File[], onNote: (m: string) => void = () => {}): Promise<PreparedImage[]> {
  if (files.length > MAX_FILES) throw new Error(`Choose at most ${MAX_FILES} files at a time.`);
  const out: PreparedImage[] = [];
  for (const f of files) {
    if (f.size > 25_000_000) throw new Error(`"${f.name}" is larger than 25 MB.`);
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) out.push(...(await pdfToParts(f, onNote)));
    else if (f.type.startsWith("image/")) out.push(await imageFileToPart(f));
    else throw new Error(`"${f.name}" is not a picture or a PDF. For CSV / OFX / QFX files use the Transactions import instead.`);
  }
  return out;
}

/** Split into request-sized groups (the server platform limits one request body). */
export function batchImages<T extends ImagePart>(images: T[]): T[][] {
  const batches: T[][] = [];
  let cur: T[] = [];
  let size = 0;
  for (const i of images) {
    if (cur.length && (cur.length >= BATCH_IMAGES || size + i.base64.length > BATCH_B64)) {
      batches.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(i);
    size += i.base64.length;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

/** Combine the extractions of several requests into one (duplicates inside overlapping screenshots are dropped). */
export function mergeExtractions(list: Extraction[]): Extraction {
  const first = list[0];
  const seen = new Map<string, number>();
  const txns: ExtractedTxn[] = [];
  for (const e of list) {
    const perBatch = new Map<string, number>();
    for (const t of e.transactions) {
      const k = `${t.date}|${t.amount}|${t.merchant.toLowerCase()}`;
      const n = (perBatch.get(k) ?? 0) + 1;
      perBatch.set(k, n);
      // the same line twice inside ONE screenshot is real (two identical coffees); repeated across screenshots is overlap
      if (n > (seen.get(k) ?? 0)) {
        txns.push(t);
        seen.set(k, n);
      }
    }
  }
  const pick = <T,>(f: (e: Extraction) => T, empty: (v: T) => boolean): T => (list.map(f).find((v) => !empty(v)) ?? f(first));
  return {
    doc_kind: first.doc_kind,
    card: pick((e) => e.card, (c) => !c.last4 && !c.name),
    statement: {
      period_start: pick((e) => e.statement.period_start, (v) => !v),
      period_end: pick((e) => e.statement.period_end, (v) => !v),
      due_date: pick((e) => e.statement.due_date, (v) => !v),
      new_balance: pick((e) => e.statement.new_balance, (v) => v === null),
      minimum_payment: pick((e) => e.statement.minimum_payment, (v) => v === null),
      credit_limit: pick((e) => e.statement.credit_limit, (v) => v === null),
      apr: pick((e) => e.statement.apr, (v) => v === null),
    },
    transactions: txns,
    offers: list.flatMap((e) => e.offers).filter((o, i, a) => a.findIndex((x) => x.title.toLowerCase() === o.title.toLowerCase() && x.merchant === o.merchant) === i),
    notes: [...new Set(list.flatMap((e) => e.notes))].slice(0, 8),
  };
}
