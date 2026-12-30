/** RFC-style CSV parse that keeps quoted commas and blank cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

export function csvRowsToObjects(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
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

export function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

const HEADER_ALIASES: Record<string, string[]> = {
  first_name: ["first_name", "firstname", "first", "given_name", "given"],
  last_name: ["last_name", "lastname", "last", "surname", "family_name"],
  name: ["name", "full_name", "candidate", "candidate_name"],
  phone: ["phone", "mobile", "cell", "cellphone", "phone_number", "mobile_phone", "telephone"],
  email: ["email", "e_mail", "email_address"],
  position: ["position", "job", "role", "position_type"],
  position_interest: ["position_interest", "position", "interest", "job", "role"],
  stage: ["stage", "status", "pipeline_stage"],
  interview_date: ["interview_date", "iec_interview_date", "interview"],
  interview_time: ["interview_time", "iec_interview_time", "time"],
  hire_or_start_date: ["hire_or_start_date", "start_date", "hire_date", "start"],
  recruiter: ["recruiter", "recruiter_name", "owner"],
  notes: ["notes", "note", "comments", "comment"],
  source_tab: ["source_tab", "tab", "sheet"],
  source_row: ["source_row", "row"],
  date_spoken_to: ["date_spoken_to", "spoken_to", "date", "contact_date"],
  confirmed: ["confirmed", "confirmed_y_n", "confirmation"],
  reminder_sent: ["reminder_sent", "reminder_texts_sent", "reminder", "reminders_sent"],
  onboarding: ["onboarding", "ob", "onboarding_status"],
};

export function mapCsvRecord(record: Record<string, string>): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    normalized[normalizeHeader(key)] = value;
  }
  const mapped: Record<string, string> = {};
  for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      if (normalized[alias] != null && normalized[alias] !== "") {
        mapped[canonical] = normalized[alias];
        break;
      }
      if (normalized[alias] === "" && mapped[canonical] == null) {
        mapped[canonical] = "";
      }
    }
  }
  if (!mapped.first_name && mapped.name) {
    const parts = mapped.name.trim().split(/\s+/);
    mapped.first_name = parts[0] ?? "";
    mapped.last_name = mapped.last_name || parts.slice(1).join(" ");
  }
  return mapped;
}
