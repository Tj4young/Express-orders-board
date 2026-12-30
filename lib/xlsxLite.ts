import { inflateRawSync } from "zlib";

/**
 * Minimal XLSX reader for the first worksheet. Shared strings and inline strings only.
 * Good enough for staff CSV/XLSX uploads. Not a full Excel implementation.
 */
export function parseXlsx(buffer: Buffer): string[][] {
  const files = unzip(buffer);
  const shared = parseSharedStrings(files.get("xl/sharedStrings.xml") ?? "");
  const sheetName =
    [...files.keys()].find((name) => /^xl\/worksheets\/sheet1\.xml$/i.test(name)) ??
    [...files.keys()].find((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  if (!sheetName) return [];
  return parseSheet(files.get(sheetName) ?? "", shared);
}

function unzip(buffer: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const compressed = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const start = offset + 30 + nameLen + extraLen;
    const data = buffer.subarray(start, start + compressed);
    let content: Buffer;
    if (method === 0) content = data;
    else if (method === 8) content = inflateRawSync(data);
    else {
      offset = start + compressed;
      continue;
    }
    files.set(name, content.toString("utf8"));
    offset = start + compressed;
  }
  return files;
}

function parseSharedStrings(xml: string): string[] {
  if (!xml) return [];
  const values: string[] = [];
  const items = xml.match(/<si[\s\S]*?<\/si>/g) ?? [];
  for (const item of items) {
    const texts = [...item.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1] ?? ""));
    values.push(texts.join(""));
  }
  return values;
}

function parseSheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.match(/<row[\s\S]*?<\/row>/g) ?? [];
  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellMatches = [...rowXml.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>|<c([^>]*)\/>/g)];
    for (const match of cellMatches) {
      const attrs = match[1] ?? match[3] ?? "";
      const body = match[2] ?? "";
      const ref = /r="([A-Z]+)(\d+)"/.exec(attrs);
      const index = ref ? columnIndex(ref[1]) : cells.length;
      while (cells.length < index) cells.push("");
      cells[index] = cellValue(attrs, body, shared);
    }
    if (cells.some((value) => value.trim())) rows.push(cells);
  }
  return rows;
}

function cellValue(attrs: string, body: string, shared: string[]): string {
  const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "";
  if (type === "inlineStr") {
    const text = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? "";
    return decodeXml(text);
  }
  const raw = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
  if (type === "s") return shared[Number(raw)] ?? "";
  return decodeXml(raw);
}

function columnIndex(letters: string): number {
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function xlsxToObjects(buffer: Buffer): Record<string, string>[] {
  const rows = parseXlsx(buffer);
  if (rows.length === 0) return [];
  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (cells[index] ?? "").trim();
    });
    return record;
  });
}
