import type { Server as HttpServer, IncomingMessage } from "http";
import { WebSocket, WebSocketServer } from "ws";
import { normalizeCompanyId } from "../db/index.js";
import {
  getCompanyVoiceKeyterms,
  getSarvamApiKey,
  getSarvamModel,
} from "../services/voiceBilling/sarvamStt.service.js";

const SARVAM_WS_BASE = "wss://api.sarvam.ai/speech-to-text-realtime/ws";

const ALLOWED_VOICE_LANGS = new Set(["en-IN", "hi-IN", "ta-IN", "ml-IN", "auto"]);

function buildSarvamWsUrl(
  languageCode: string,
  keyterms: string[],
  includeKeyterms: boolean
): string {
  const safeLang = ALLOWED_VOICE_LANGS.has(languageCode) ? languageCode : "en-IN";
  const params = new URLSearchParams({
    model: getSarvamModel(),
    language_code: safeLang,
    encoding: "linear16",
    sample_rate: "16000",
    mode: safeLang === "en-IN" ? "transcribe" : "codemix",
  });
  if (includeKeyterms && keyterms.length > 0) {
    params.set("keyterms", JSON.stringify(keyterms.slice(0, 30)));
  }
  return `${SARVAM_WS_BASE}?${params.toString()}`;
}

/**
 * Attaches the `/ws/voice-billing` live streaming proxy onto the Express HTTP server.
 * Streams 16kHz `linear16` PCM audio frames from the browser directly to Sarvam `saaras:v4`
 * (`mode=codemix`) and emits real-time partial + final transcripts back to the client.
 */
export function attachVoiceBillingWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    const rawUrl = req.url || "";
    if (!rawUrl.startsWith("/ws/voice-billing")) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", async (clientWs: WebSocket, req: IncomingMessage) => {
    const apiKey = getSarvamApiKey();
    if (!apiKey) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          message: "SARVAM_API_KEY is missing in .env.",
        })
      );
      clientWs.close();
      return;
    }

    const parsedUrl = new URL(req.url || "/ws/voice-billing", "http://localhost");
    const companyId = normalizeCompanyId(parsedUrl.searchParams.get("companyId") || undefined);
    const requestedLang = (parsedUrl.searchParams.get("languageCode") || "en-IN").trim();
    const languageCode = ALLOWED_VOICE_LANGS.has(requestedLang) ? requestedLang : "en-IN";
    const keyterms = await getCompanyVoiceKeyterms(companyId);

    let sarvamWs: WebSocket | null = null;
    let sarvamReady = false;
    let retriedWithoutKeyterms = false;
    const pendingAudioFrames: string[] = [];
    const committedSegments: string[] = [];
    let latestPartial = "";

    const safeSendClient = (payload: Record<string, any>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const connectUpstream = (withKeyterms: boolean) => {
      const targetUrl = buildSarvamWsUrl(languageCode, keyterms, withKeyterms);
      const upstream = new WebSocket(targetUrl, {
        headers: {
          "Api-Subscription-Key": apiKey,
        },
      });
      sarvamWs = upstream;

      upstream.on("open", () => {
        sarvamReady = true;
        while (pendingAudioFrames.length > 0 && upstream.readyState === WebSocket.OPEN) {
          const chunk = pendingAudioFrames.shift()!;
          upstream.send(JSON.stringify({ event: "audio_input", audio: chunk }));
        }
        safeSendClient({
          type: "ready",
          model: getSarvamModel(),
          companyId,
          keytermsCount: withKeyterms ? Math.min(keyterms.length, 30) : 0,
        });
      });

      upstream.on("message", (raw) => {
        let msg: any;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }

        const eventName = String(msg.event || msg.type || "").toLowerCase();

        if (eventName === "error" || msg.code === "invalid_request") {
          if (withKeyterms && !retriedWithoutKeyterms) {
            retriedWithoutKeyterms = true;
            sarvamReady = false;
            try {
              upstream.close();
            } catch {}
            connectUpstream(false);
            return;
          }
          safeSendClient({
            type: "error",
            message: msg.message || "Sarvam realtime STT error.",
          });
          return;
        }

        const textCandidate = String(
          msg.transcript ??
            msg.text ??
            msg.delta ??
            msg.data?.transcript ??
            msg.result?.transcript ??
            ""
        ).trim();

        if (!textCandidate) return;

        const isFinal =
          Boolean(msg.is_final) ||
          eventName.includes("final") ||
          eventName.includes("completed") ||
          eventName === "data" ||
          eventName === "transcript";

        if (isFinal) {
          committedSegments.push(textCandidate);
          latestPartial = "";
          safeSendClient({
            type: "final",
            segment: textCandidate,
            fullTranscript: committedSegments.join(" ").trim(),
          });
        } else {
          latestPartial = textCandidate;
          safeSendClient({
            type: "partial",
            segment: textCandidate,
            fullTranscript: [...committedSegments, latestPartial].join(" ").trim(),
          });
        }
      });

      upstream.on("error", (err) => {
        if (withKeyterms && !retriedWithoutKeyterms) {
          retriedWithoutKeyterms = true;
          sarvamReady = false;
          connectUpstream(false);
          return;
        }
        safeSendClient({
          type: "error",
          message: `Sarvam stream connection error: ${err.message}`,
        });
      });

      upstream.on("close", () => {
        sarvamReady = false;
      });
    };

    connectUpstream(true);

    clientWs.on("message", (data, isBinary) => {
      let base64Pcm = "";
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        base64Pcm = buf.toString("base64");
      } else {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.type === "audio" && typeof parsed.audio === "string") {
            base64Pcm = parsed.audio;
          } else if (parsed.type === "stop") {
            if (sarvamWs && sarvamWs.readyState === WebSocket.OPEN) {
              sarvamWs.send(JSON.stringify({ event: "flush" }));
              setTimeout(() => {
                if (sarvamWs && sarvamWs.readyState === WebSocket.OPEN) {
                  sarvamWs.send(JSON.stringify({ event: "end" }));
                }
              }, 250);
            }
            return;
          } else if (parsed.type === "ping") {
            safeSendClient({ type: "pong" });
            return;
          }
        } catch {
          return;
        }
      }

      if (!base64Pcm) return;

      if (sarvamReady && sarvamWs && sarvamWs.readyState === WebSocket.OPEN) {
        sarvamWs.send(JSON.stringify({ event: "audio_input", audio: base64Pcm }));
      } else if (pendingAudioFrames.length < 120) {
        pendingAudioFrames.push(base64Pcm);
      }
    });

    clientWs.on("close", () => {
      if (sarvamWs && sarvamWs.readyState === WebSocket.OPEN) {
        try {
          sarvamWs.close();
        } catch {}
      }
    });
  });
}
