import test from "node:test";
import assert from "node:assert/strict";

// Make sure no real mail/chat credentials leak into the tests (dotenv never overrides set vars).
for (const k of ["INFOBIP_BASE_URL", "INFOBIP_API_KEY", "VIBER_SENDER", "VIBER_PROVIDER", "GMAIL_USER", "GMAIL_APP_PASSWORD", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "VIBER_AUTH_TOKEN",
  "CREDIT_REMIND_BEFORE_DAYS", "CREDIT_REMIND_OVERDUE_DAYS", "CREDIT_AUTO_REMINDERS", "BANK_ACCOUNT_NO"]) {
  process.env[k] = "";
}
process.env.COMPANY_NAME = "Test Traders";
process.env.CURRENCY_CODE = "MVR";
process.env.DEFAULT_COUNTRY_CODE = "960";

const channels = await import("../services/messagingChannels.js");
const reminders = await import("../services/creditReminders.service.js");
const mailer = await import("../services/creditRecoveryMailer.js");

const entry = (id: string, due: string, overdueDays: number, remainingPayable: number) =>
  ({ id, invoiceNo: id, due, overdueDays, remainingPayable }) as any;
const partner = { partner: "ABC Traders", totalOutstanding: 3000, overdueOutstanding: 1500 } as any;

test("normalizePhone: international, 00-prefixed, local and invalid numbers", () => {
  assert.equal(channels.normalizePhone("+960 777-1234"), "9607771234");
  assert.equal(channels.normalizePhone("7771234"), "9607771234");
  assert.equal(channels.normalizePhone("00919876543210"), "919876543210");
  assert.equal(channels.normalizePhone("N/A"), null);
  assert.equal(channels.normalizePhone(""), null);
  assert.equal(channels.normalizePhone("123"), null);
});

test("channels report not-configured instead of sending when credentials are missing", async () => {
  assert.equal(channels.isWhatsAppConfigured(), false);
  assert.equal(channels.isViberConfigured(), false);
  const wa = await channels.sendWhatsApp("7771234", "ABC", "hi");
  assert.equal(wa.ok, false);
  assert.match(wa.detail, /not configured/i);
  const vb = await channels.sendViber({ phone: "7771234", viberId: "abc" }, "hi");
  assert.equal(vb.ok, false);
  assert.match(vb.detail, /not configured/i);
});

test("reminder settings use defaults and parse overrides", () => {
  let s = reminders.getReminderSettings();
  assert.deepEqual(s.beforeDueDays, [3, 0]);
  assert.deepEqual(s.overdueDays, [1, 7, 14, 30]);
  assert.equal(s.enabled, true);
  assert.deepEqual(s.channels, { email: false, whatsapp: false, viber: false });

  process.env.CREDIT_REMIND_BEFORE_DAYS = "5, 1,1,abc";
  process.env.CREDIT_REMIND_OVERDUE_DAYS = "2";
  process.env.CREDIT_AUTO_REMINDERS = "OFF";
  s = reminders.getReminderSettings();
  assert.deepEqual(s.beforeDueDays, [1, 5]);
  assert.deepEqual(s.overdueDays, [2]);
  assert.equal(s.enabled, false);
  process.env.CREDIT_REMIND_BEFORE_DAYS = "";
  process.env.CREDIT_REMIND_OVERDUE_DAYS = "";
  process.env.CREDIT_AUTO_REMINDERS = "";
});

test("reminder text covers overdue, before-due and monthly wording, and omits bank when unset", () => {
  const over = reminders.buildReminderText("overdue", partner, [entry("INV-1", "2020-01-01", 14, 1500)]);
  assert.match(over, /Dear ABC Traders/);
  assert.match(over, /Test Traders/);
  assert.match(over, /overdue/i);
  assert.match(over, /INV-1 - MVR 1,500 \(14 day\(s\) overdue\)/);
  assert.match(over, /Total outstanding: MVR 3,000/);
  assert.doesNotMatch(over, /Pay to:/);

  const before = reminders.buildReminderText("before_due", partner, [entry("INV-2", "2999-12-31", 0, 500)]);
  assert.match(before, /fall due soon/);

  const monthly = reminders.buildReminderText("monthly", partner, [entry("INV-3", "2999-12-31", 0, 500)]);
  assert.match(monthly, /Monthly credit statement/);
});

test("reminder text lists bank details only when an account number is configured", () => {
  process.env.BANK_ACCOUNT_NO = "123456";
  process.env.BANK_NAME = "Test Bank";
  const txt = reminders.buildReminderText("overdue", partner, [entry("INV-1", "2020-01-01", 3, 100)]);
  assert.match(txt, /Pay to:/);
  assert.match(txt, /A\/C no: 123456/);
  process.env.BANK_ACCOUNT_NO = "";
  process.env.BANK_NAME = "";
});

test("long invoice lists are truncated to 15 lines", () => {
  const many = Array.from({ length: 20 }, (_, i) => entry(`INV-${i}`, "2020-01-01", 5, 10));
  const txt = reminders.buildReminderText("overdue", partner, many);
  assert.match(txt, /and 5 more invoice\(s\)/);
});

test("email html uses the right heading and escapes customer names per kind", () => {
  const base = {
    customerName: "A & B <Traders>",
    entries: [{ id: "x1", invoiceNo: "INV-9", date: "2026-01-01", due: "2026-01-31", overdueDays: 0, isOverdue: false, grandTotal: 100, remainingPayable: 100 }],
    totalOutstanding: 100,
    overdueOutstanding: 0,
  };
  const before = mailer.buildCreditEmailHTML({ ...base, isMonthly: false, kind: "before_due" });
  assert.match(before, /Due Date Approaching/);
  assert.match(before, /A &amp; B &lt;Traders&gt;/);
  assert.doesNotMatch(before, /<Traders>/);
  assert.match(mailer.buildCreditEmailHTML({ ...base, isMonthly: true }), /Monthly Credit Statement/);
  assert.match(mailer.buildCreditEmailHTML({ ...base, isMonthly: false }), /Overdue Payment Recovery/);
});

test("Viber via Infobip: posts to /viber/2/messages by phone number and reads the reply", async () => {
  process.env.INFOBIP_BASE_URL = "abc123.api.infobip.com";
  process.env.INFOBIP_API_KEY = "KEY1";
  process.env.VIBER_SENDER = "RJGroup";
  const realFetch = globalThis.fetch;
  const calls: any[] = [];
  let reply: { status: number; body: any } = {
    status: 200,
    body: { bulkId: "b1", messages: [{ messageId: "m1", status: { groupId: 1, groupName: "PENDING", name: "PENDING_ACCEPTED" }, destination: "9607771234" }] },
  };
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as any;
  try {
    assert.equal(channels.getViberProvider(), "infobip");
    let r = await channels.sendViber({ phone: "777 1234", viberId: "" }, "Payment reminder");
    assert.equal(r.ok, true, r.detail);
    assert.equal(calls[0].url, "https://abc123.api.infobip.com/viber/2/messages");
    assert.equal(calls[0].headers.Authorization, "App KEY1");
    assert.deepEqual(calls[0].body, {
      messages: [{ sender: "RJGroup", destinations: [{ to: "9607771234" }], content: { type: "TEXT", text: "Payment reminder" } }],
    });

    r = await channels.sendViber({ phone: "N/A" }, "x");
    assert.equal(r.ok, false);
    assert.match(r.detail, /^No valid phone/);

    reply = { status: 401, body: { errorCode: "E401", description: "Invalid login details" } };
    r = await channels.sendViber({ phone: "7771234" }, "x");
    assert.equal(r.ok, false);
    assert.match(r.detail, /Invalid login details/);

    reply = { status: 200, body: { messages: [{ messageId: "m2", status: { groupName: "REJECTED", description: "Destination not registered" } }] } };
    r = await channels.sendViber({ phone: "7771234" }, "x");
    assert.equal(r.ok, false);
    assert.match(r.detail, /Destination not registered/);
  } finally {
    globalThis.fetch = realFetch;
    process.env.INFOBIP_BASE_URL = "";
    process.env.INFOBIP_API_KEY = "";
    process.env.VIBER_SENDER = "";
  }
});
