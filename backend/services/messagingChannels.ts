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

export function isViberConfigured(): boolean {
  return Boolean(process.env.VIBER_AUTH_TOKEN);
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

/**
 * Viber Bot API. Viber cannot message a bare phone number: the customer must have subscribed to
 * the company's Viber bot, and we send to their Viber user id (customer field `viberId`).
 */
export async function sendViber(viberId: unknown, text: string): Promise<ChannelResult> {
  if (!isViberConfigured()) return { ok: false, detail: "Viber not configured (VIBER_AUTH_TOKEN)." };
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
