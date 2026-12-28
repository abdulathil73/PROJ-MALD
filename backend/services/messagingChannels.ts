/**
 * WhatsApp and Viber senders for credit recovery reminders.
 * Both are off until their credentials are set in .env; nothing is sent otherwise.
 */

const FETCH_TIMEOUT_MS = 15_000;

export interface ChannelResult {
  ok: boolean;
  detail: string;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/** Digits only, international format. Short local numbers get DEFAULT_COUNTRY_CODE (e.g. 960). */
export function normalizePhone(raw: unknown): string | null {
  let digits = String(raw ?? "").replace(/[^\d+]/g, "");
  if (!digits || /^n\/?a$/i.test(String(raw).trim())) return null;
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else {
    const cc = (process.env.DEFAULT_COUNTRY_CODE || "").replace(/\D/g, "");
    if (cc && digits.length <= 9 && !digits.startsWith(cc)) digits = cc + digits.replace(/^0+/, "");
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/**
 * Viber has two routes:
 *  - "infobip": Viber Business Messages through Infobip, an official Viber partner. Sends to the
 *    customer's PHONE NUMBER; the customer does not have to subscribe to anything. (Recommended)
 *  - "bot": the Viber Bot API. Only reaches customers who subscribed to the company bot (customer field viberId).
 * VIBER_PROVIDER picks one; if it is not set, Infobip is used when its keys are present, otherwise the bot.
 */
export function getViberProvider(): "infobip" | "bot" | null {
  const want = (process.env.VIBER_PROVIDER || "").trim().toLowerCase();
  const infobipReady = Boolean(process.env.INFOBIP_BASE_URL && process.env.INFOBIP_API_KEY && process.env.VIBER_SENDER);
  const botReady = Boolean(process.env.VIBER_AUTH_TOKEN);
  if (want === "infobip") return infobipReady ? "infobip" : null;
  if (want === "bot") return botReady ? "bot" : null;
  return infobipReady ? "infobip" : botReady ? "bot" : null;
}

export function isViberConfigured(): boolean {
  return getViberProvider() !== null;
}

/**
 * WhatsApp Cloud API (Meta). Business-initiated messages must use an approved template, so when
 * WHATSAPP_TEMPLATE_NAME is set the message is sent as that template with two body variables:
 * {{1}} = customer name, {{2}} = single-line summary. Without a template it sends plain text, which
 * WhatsApp only delivers inside the 24-hour customer-service window (fine for testing).
 */
export async function sendWhatsApp(phone: unknown, customerName: string, text: string): Promise<ChannelResult> {
  if (!isWhatsAppConfigured()) return { ok: false, detail: "WhatsApp not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID)." };
  const to = normalizePhone(phone);
  if (!to) return { ok: false, detail: `No valid phone number on file (${String(phone ?? "").trim() || "empty"}).` };

  const template = (process.env.WHATSAPP_TEMPLATE_NAME || "").trim();
  const oneLine = (s: string) => s.replace(/\s*[\r\n\t]+\s*/g, " | ").replace(/ {2,}/g, " ").trim();
  const body = template
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: (process.env.WHATSAPP_TEMPLATE_LANG || "en").trim() },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: oneLine(customerName).slice(0, 120) },
                { type: "text", text: oneLine(text).slice(0, 900) },
              ],
            },
          ],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: text.slice(0, 4000) } };

  try {
    const version = (process.env.WHATSAPP_API_VERSION || "v20.0").trim();
    const { status, json } = await postJson(
      `https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
      body
    );
    if (status >= 200 && status < 300 && json?.messages?.length) return { ok: true, detail: `WhatsApp sent to +${to}` };
    return { ok: false, detail: `WhatsApp API ${status}: ${json?.error?.message || "request rejected"}` };
  } catch (err: any) {
    return { ok: false, detail: `WhatsApp request failed: ${err?.name === "AbortError" ? "timed out" : err?.message}` };
  }
}

/** Viber Business Messages via Infobip: POST {INFOBIP_BASE_URL}/viber/2/messages, sent to the phone number. */
async function sendViberInfobip(phone: unknown, text: string): Promise<ChannelResult> {
  const to = normalizePhone(phone);
  if (!to) return { ok: false, detail: `No valid phone number on file (${String(phone ?? "").trim() || "empty"}).` };
  const base = String(process.env.INFOBIP_BASE_URL).trim().replace(/\/+$/, "");
  const url = `${/^https?:\/\//i.test(base) ? base : `https://${base}`}/viber/2/messages`;
  try {
    const { status, json } = await postJson(
      url,
      { Authorization: `App ${String(process.env.INFOBIP_API_KEY).trim()}`, Accept: "application/json" },
      {
        messages: [
          {
            sender: String(process.env.VIBER_SENDER).trim(),
            destinations: [{ to }],
            content: { type: "TEXT", text: text.slice(0, 1000) },
          },
        ],
      }
    );
    const msg = json?.messages?.[0];
    const group = String(msg?.status?.groupName || "").toUpperCase();
    if (status >= 200 && status < 300 && msg && group !== "REJECTED") {
      return { ok: true, detail: `Viber sent to +${to} (${msg.status?.name || group || "accepted"})` };
    }
    const reason =
      msg?.status?.description ||
      json?.description ||
      json?.violations?.[0]?.violation ||
      json?.requestError?.serviceException?.text ||
      `HTTP ${status}`;
    return { ok: false, detail: `Viber (Infobip) refused: ${reason}` };
  } catch (err: any) {
    return { ok: false, detail: `Viber request failed: ${err?.name === "AbortError" ? "timed out" : err?.message}` };
  }
}

/** Viber Bot API: only reaches customers who subscribed to the company bot (customer field viberId). */
async function sendViberBot(viberId: unknown, text: string): Promise<ChannelResult> {
  const receiver = String(viberId ?? "").trim();
  if (!receiver) return { ok: false, detail: "No Viber ID on file for this customer (customer field viberId)." };
  try {
    const { status, json } = await postJson(
      "https://chatapi.viber.com/pa/send_message",
      { "X-Viber-Auth-Token": String(process.env.VIBER_AUTH_TOKEN) },
      {
        receiver,
        min_api_version: 1,
        sender: { name: (process.env.VIBER_SENDER_NAME || process.env.COMPANY_NAME || "Accounts").slice(0, 28) },
        type: "text",
        text: text.slice(0, 7000),
      }
    );
    if (status === 200 && json?.status === 0) return { ok: true, detail: "Viber message sent" };
    return { ok: false, detail: `Viber API: ${json?.status_message || `HTTP ${status}`}` };
  } catch (err: any) {
    return { ok: false, detail: `Viber request failed: ${err?.name === "AbortError" ? "timed out" : err?.message}` };
  }
}

/** Send a Viber reminder through whichever route is configured. */
export async function sendViber(customer: { phone?: unknown; viberId?: unknown }, text: string): Promise<ChannelResult> {
  const provider = getViberProvider();
  if (!provider) {
    return { ok: false, detail: "Viber not configured (set INFOBIP_BASE_URL, INFOBIP_API_KEY and VIBER_SENDER)." };
  }
  return provider === "infobip" ? sendViberInfobip(customer?.phone, text) : sendViberBot(customer?.viberId, text);
}

/**
 * Send a native PDF document attachment over Viber when a Viber Business (Infobip) or Bot provider is configured.
 * Sends the actual PDF file (`type: "FILE"` / `type: "file"`) directly to the customer's Viber chat.
 */
export async function sendViberFile(
  customer: { phone?: unknown; viberId?: unknown },
  pdfUrl: string,
  fileName: string,
  sizeBytes: number,
  caption?: string
): Promise<ChannelResult> {
  const provider = getViberProvider();
  if (!provider) {
    return { ok: false, detail: "Viber API not configured." };
  }
  const cleanUrl = String(pdfUrl || "").trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    return { ok: false, detail: "A public HTTPS PDF URL is required for Viber file delivery." };
  }
  const cleanFileName = String(fileName || "Invoice.pdf").trim() || "Invoice.pdf";

  if (provider === "infobip") {
    const to = normalizePhone(customer?.phone);
    if (!to) return { ok: false, detail: `No valid phone number on file (${String(customer?.phone ?? "").trim() || "empty"}).` };
    const base = String(process.env.INFOBIP_BASE_URL).trim().replace(/\/+$/, "");
    const url = `${/^https?:\/\//i.test(base) ? base : `https://${base}`}/viber/2/messages`;
    const sender = String(process.env.VIBER_SENDER).trim();
    const messages: any[] = [
      {
        sender,
        destinations: [{ to }],
        content: {
          type: "FILE",
          mediaUrl: cleanUrl,
          filename: cleanFileName,
        },
      },
    ];
    if (caption && caption.trim()) {
      messages.push({
        sender,
        destinations: [{ to }],
        content: {
          type: "TEXT",
          text: caption.trim().slice(0, 1000),
        },
      });
    }
    try {
      const { status, json } = await postJson(
        url,
        { Authorization: `App ${String(process.env.INFOBIP_API_KEY).trim()}`, Accept: "application/json" },
        { messages }
      );
      const msg = json?.messages?.[0];
      const group = String(msg?.status?.groupName || "").toUpperCase();
      if (status >= 200 && status < 300 && msg && group !== "REJECTED") {
        return { ok: true, detail: `Viber PDF sent directly to +${to}` };
      }
      const reason =
        msg?.status?.description ||
        json?.description ||
        json?.violations?.[0]?.violation ||
        json?.requestError?.serviceException?.text ||
        `HTTP ${status}`;
      return { ok: false, detail: `Viber PDF (Infobip) refused: ${reason}` };
    } catch (err: any) {
      return { ok: false, detail: `Viber PDF request failed: ${err?.name === "AbortError" ? "timed out" : err?.message}` };
    }
  }

  const receiver = String(customer?.viberId ?? "").trim();
  if (!receiver) return { ok: false, detail: "No Viber Bot ID on file for this customer." };
  try {
    const { status, json } = await postJson(
      "https://chatapi.viber.com/pa/send_message",
      { "X-Viber-Auth-Token": String(process.env.VIBER_AUTH_TOKEN) },
      {
        receiver,
        min_api_version: 1,
        sender: { name: (process.env.VIBER_SENDER_NAME || process.env.COMPANY_NAME || "Accounts").slice(0, 28) },
        type: "file",
        media: cleanUrl,
        size: Math.max(1, Number(sizeBytes) || 1),
        file_name: cleanFileName,
      }
    );
    if (status === 200 && json?.status === 0) return { ok: true, detail: "Viber PDF sent via Bot API" };
    return { ok: false, detail: `Viber Bot PDF API: ${json?.status_message || `HTTP ${status}`}` };
  } catch (err: any) {
    return { ok: false, detail: `Viber Bot PDF request failed: ${err?.name === "AbortError" ? "timed out" : err?.message}` };
  }
}
