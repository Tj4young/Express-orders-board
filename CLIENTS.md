# Adding a recruiting client

The interview tracker, pipeline, bulk texts, and import path read one client config. IEC is the only client configured today. Its copy, interview days, pay, and texts stay the same as before this split.

## What a client config holds

Each entry in `lib/clientConfig.ts` has:

- `id` and `name`
- `office` (`mesa` or `tempe`). IEC is Mesa only. Keep Tempe and Mesa on their own boards and Whippy accounts.
- `logo`
- `interviewDays` (IEC is Tuesday, Thursday, Friday)
- `positions` and pay
- interview and start addresses
- who to ask for, dress code, start time, hours
- text templates, including the default pipeline outreach text

IEC texts still use the Mesa Whippy variables `WHIPPY_API_KEY` and `WHIPPY_CHANNEL_ID`. A later client on another office needs its own channel, not a shared Tempe/Mesa send.

## How to add a client

1. Copy `IEC_CLIENT` in `lib/clientConfig.ts` to a new object. Use fake sample copy only. Do not paste real candidate names, phones, or emails into the repo.
2. Set `office` to the office that owns that client.
3. Set interview days, positions, pay, address, contacts, dress, and GSM-7 text templates. Keep each template at or under 160 GSM-7 characters, with no emoji, no phone number, and no "call the office" wording.
4. Append the new object to `CLIENTS`. Leave `DEFAULT_CLIENT_ID` as `iec` until the desks switch.
5. Add a public info path if that client needs a candidate-facing page, the same way IEC uses `/iec/go`.
6. Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`.

Storage keys today are IEC-specific (`express-iec-pipeline:v1`, `express-iec-outreach:v1`). A second live client needs its own keys so the lists never mix.

ZipRecruiter applicants use `express-zip-applicants:v1:<office>`. Each office has its own ZipRecruiter employer URL in `lib/offices.ts` (`zipRecruiterUrl`). **Move to Inquiries** writes that office's scheduler inquiries list. Mesa **Send to IEC** writes the IEC outreach list, and only for call-center, admissions, customer service, or CSR job titles. Tempe never sends Zip applicants to a pipeline.

## Import and texting

`POST /api/iec/import` writes candidates or pipeline rows and never sends a text. Imported candidates get `source: "import"` and `doNotAutoText: true`. Staff can still tap Send now. Automatic sends, cron, and reply-driven sends skip those records.

Bulk pipeline texts go through Mesa Whippy only, honor off/test/live mode, quiet hours, STOP, and the 24-hour resend gap.
