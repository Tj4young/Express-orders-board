import assert from "node:assert/strict";
import test from "node:test";

import { CLIENTS, getClient, isClientInterviewDay } from "./clientConfig";
import { isIecInterviewDay } from "./iec";
import { IEC_MESSAGE_TEMPLATES } from "./iecTemplates";

test("IEC is the only configured client and keeps Mesa interview rules", () => {
  assert.equal(CLIENTS.length, 1);
  const iec = getClient("iec");
  assert.equal(iec.office, "mesa");
  assert.deepEqual(iec.interviewDays, [2, 4, 5]);
  assert.equal(iec.askForInterview, "Nicole");
  assert.equal(iec.dress, "BUSINESS CASUAL");
  assert.equal(isClientInterviewDay("2026-12-31", iec), true);
  assert.equal(isIecInterviewDay("2026-12-30"), false);
  assert.equal(IEC_MESSAGE_TEMPLATES.iecConfirmation, iec.textTemplates.iecConfirmation);
  assert.match(iec.pipelineDefaultText, /\{first\}/);
});
