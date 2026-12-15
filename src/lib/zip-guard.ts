import { inflateRawSync } from "node:zlib";

/**
 * Pre-flight check of an uploaded .xlsx (a zip file) BEFORE a spreadsheet library unpacks it. A zip can be tiny and expand
 * to gigabytes (a "zip bomb"), and its headers can lie about sizes, so each entry is really inflated here with a hard
 * output cap instead of trusting the declared size. Also rejects too many entries, encryption, zip64 and unusual
 * compression. Pure and import-free of the app (only node:zlib), so scripts/test-bulk-import.mjs can test it.
 */
export class UnsafeArchive extends Error {}

export const ZIP_LIMITS = { entries: 50, entryBytes: 5 * 1024 * 1024, totalBytes: 10 * 1024 * 1024 } as const;

export function assertSafeXlsx(buf: Buffer): void {
  const bad = (message: string): never => { throw new UnsafeArchive(message); };
  const corrupt = () => bad("The file is not a valid .xlsx workbook.");

  let eocd = -1; // end-of-central-directory record: scanned back from the end (it may be followed by a comment)
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) corrupt();
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) bad("Zip64 workbooks are not supported.");
  if (count > ZIP_LIMITS.entries) bad(`The workbook contains too many files (limit ${ZIP_LIMITS.entries}).`);

  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) corrupt();
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const packed = buf.readUInt32LE(p + 20);
    const declared = buf.readUInt32LE(p + 24);
    const local = buf.readUInt32LE(p + 42);
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (flags & 1) bad("Encrypted workbooks are not supported.");
    if (packed === 0xffffffff || declared === 0xffffffff || local === 0xffffffff) bad("Zip64 workbooks are not supported.");
    if (declared > ZIP_LIMITS.entryBytes) bad("The workbook expands to more data than allowed.");
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) corrupt();
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + packed > buf.length) corrupt();
    const data = buf.subarray(start, start + packed);
    let size: number;
    if (method === 0) size = data.length;
    else if (method === 8) {
      try { size = inflateRawSync(data, { maxOutputLength: ZIP_LIMITS.entryBytes }).length; } catch { return bad("The workbook expands to more data than allowed, or is corrupt."); }
    } else return bad("The workbook uses an unsupported compression method.");
    total += size;
    if (total > ZIP_LIMITS.totalBytes) bad("The workbook expands to more data than allowed.");
  }
}
