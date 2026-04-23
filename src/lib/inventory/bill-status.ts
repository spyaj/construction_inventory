const BILL_PENDING_PREFIX = "[[BILL_PENDING:";
const BILL_PENDING_SUFFIX = "]]";

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[\]\[]/g, "").trim() || "unknown-file";
}

export function makeBillPendingMarker(fileName: string): string {
  return `${BILL_PENDING_PREFIX}${sanitizeFileName(fileName)}${BILL_PENDING_SUFFIX}`;
}

export function appendBillPendingMarker(note: string | undefined, fileName: string): string {
  const marker = makeBillPendingMarker(fileName);
  if (!note) return marker;

  if (note.includes(marker)) return note;
  return `${note} ${marker}`.trim();
}

export function extractBillPendingFileName(note: string | undefined): string | undefined {
  if (!note) return undefined;
  const start = note.indexOf(BILL_PENDING_PREFIX);
  if (start < 0) return undefined;

  const from = start + BILL_PENDING_PREFIX.length;
  const end = note.indexOf(BILL_PENDING_SUFFIX, from);
  if (end < 0) return undefined;

  const value = note.slice(from, end).trim();
  return value || undefined;
}

export function stripBillPendingMarker(note: string | undefined): string | undefined {
  if (!note) return undefined;

  const regex = /\s*\[\[BILL_PENDING:[^\]]+\]\]\s*/g;
  const stripped = note.replace(regex, " ").replace(/\s+/g, " ").trim();
  return stripped || undefined;
}
