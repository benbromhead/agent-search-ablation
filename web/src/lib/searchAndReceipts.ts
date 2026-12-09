import type { RepoFileRecord, TraceReceipt } from '../types/dataset';

const utf8Encoder = new TextEncoder();

export interface SourceLineInfo {
  lineNumber: number; // 1-based
  text: string;
  startCp: number;
  endCp: number;
}

export interface VerifiedReceiptSummary {
  sliceExactMatch: boolean;
  sha256Match: boolean;
  utf8StartByte: number;
  utf8EndByte: number;
  byteDeltaStart: number;
  byteDeltaEnd: number;
}

export interface LexicalSearchHit {
  path: string;
  isLegacyDecoy: boolean;
  lineNumber: number;
  lineText: string;
  startCp: number;
  endCp: number;
  utf8StartByte: number;
  utf8EndByte: number;
  matchedText: string;
  hasUtf8Drift: boolean;
}

export function sliceByCodePoints(text: string, startCp: number, endCp: number): string {
  const cps = Array.from(text);
  const s = Math.max(0, Math.min(startCp, cps.length));
  const e = Math.max(s, Math.min(endCp, cps.length));
  return cps.slice(s, e).join('');
}

export function codePointOffsetToUtf8ByteOffset(text: string, cpOffset: number): number {
  const prefix = sliceByCodePoints(text, 0, cpOffset);
  return utf8Encoder.encode(prefix).length;
}

export function verifyReceiptClientSide(
  receipt: TraceReceipt,
  file: RepoFileRecord | undefined,
): VerifiedReceiptSummary {
  if (!file) {
    return {
      sliceExactMatch: false,
      sha256Match: false,
      utf8StartByte: receipt.start,
      utf8EndByte: receipt.end,
      byteDeltaStart: 0,
      byteDeltaEnd: 0,
    };
  }
  const sliced = sliceByCodePoints(file.text, receipt.start, receipt.end);
  const utf8StartByte = codePointOffsetToUtf8ByteOffset(file.text, receipt.start);
  const utf8EndByte = codePointOffsetToUtf8ByteOffset(file.text, receipt.end);
  return {
    sliceExactMatch: sliced === receipt.quoted_text,
    sha256Match: file.sha256 === receipt.submitted_text_sha256,
    utf8StartByte,
    utf8EndByte,
    byteDeltaStart: utf8StartByte - receipt.start,
    byteDeltaEnd: utf8EndByte - receipt.end,
  };
}

export function splitLinesWithCodePointOffsets(text: string): SourceLineInfo[] {
  const lines = text.split('\n');
  const out: SourceLineInfo[] = [];
  let cpCursor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const cpLen = Array.from(lineText).length;
    out.push({
      lineNumber: i + 1,
      text: lineText,
      startCp: cpCursor,
      endCp: cpCursor + cpLen,
    });
    cpCursor += cpLen + 1;
  }
  return out;
}

/**
 * Pure TypeScript lexical search across all synthetic_repo files, returning
 * exact Unicode code-point offsets and UTF-8 byte offsets for every hit.
 */
export function runLexicalSearch(
  files: RepoFileRecord[],
  query: string,
  options: { caseSensitive: boolean; excludeLegacyDecoys: boolean },
): LexicalSearchHit[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const hits: LexicalSearchHit[] = [];
  const needle = options.caseSensitive ? trimmed : trimmed.toLowerCase();
  const needleCpLen = Array.from(needle).length;

  for (const file of files) {
    if (options.excludeLegacyDecoys && file.isLegacyDecoy) {
      continue;
    }
    const lines = splitLinesWithCodePointOffsets(file.text);
    for (const line of lines) {
      const hay = options.caseSensitive ? line.text : line.text.toLowerCase();
      let searchFrom = 0;
      while (searchFrom < hay.length) {
        const idx = hay.indexOf(needle, searchFrom);
        if (idx === -1) {
          break;
        }
        // Convert UTF-16 index within line to code-point column
        const colCp = Array.from(line.text.slice(0, idx)).length;
        const startCp = line.startCp + colCp;
        const endCp = startCp + needleCpLen;
        const matchedText = sliceByCodePoints(file.text, startCp, endCp);
        const utf8StartByte = codePointOffsetToUtf8ByteOffset(file.text, startCp);
        const utf8EndByte = codePointOffsetToUtf8ByteOffset(file.text, endCp);

        hits.push({
          path: file.path,
          isLegacyDecoy: file.isLegacyDecoy,
          lineNumber: line.lineNumber,
          lineText: line.text,
          startCp,
          endCp,
          utf8StartByte,
          utf8EndByte,
          matchedText,
          hasUtf8Drift: utf8StartByte !== startCp || utf8EndByte !== endCp,
        });

        searchFrom = idx + Math.max(1, needle.length);
        if (hits.length >= 80) {
          return hits;
        }
      }
    }
  }

  return hits;
}
