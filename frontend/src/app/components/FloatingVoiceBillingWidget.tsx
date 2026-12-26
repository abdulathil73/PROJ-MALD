import React, { useState, useRef, useEffect, useMemo } from "react";
import { Mic, MicOff, X, CheckCheck, SlidersHorizontal, RefreshCw, AlertTriangle, Trash2, ChevronRight, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import type { Customer, Godown, InvoiceItem, Product, Supplier } from "../types";
import { fmtAmount } from "../utils/appUtils";
import { Select } from "./SearchableSelect";

export type VoiceWidgetMode = "sales" | "purchase";
export type VoiceWidgetSubType =
  | "quotation"
  | "billing"
  | "delivery_note"
  | "credit_note"
  | "purchase_order"
  | "grn"
  | "debit_note";

interface CandidateOption {
  id: string;
  name: string;
  score: number;
}

interface ResolvedDraftItem {
  rawName: string;
  status: "RESOLVED" | "AMBIGUOUS" | "UNRESOLVED";
  matchedProductId: string | null;
  matchedProductName: string | null;
  confidence: number;
  candidates: CandidateOption[];
  quantity: number;
  unit: string;
  packingType: string;
  unitPrice: number;
  discount: number;
  gstPercent: number;
  gstAmount: number;
  subTotal: number;
  grandTotal: number;
  godown: string;
  availableStock: number;
  expiryDate: string | null;
  warnings: string[];
}

interface ResolvedDraftParty {
  status: "RESOLVED" | "AMBIGUOUS" | "UNRESOLVED" | "NONE";
  rawMention: string | null;
  matchedPartyId: string | null;
  matchedPartyName: string | null;
  confidence: number;
  candidates: CandidateOption[];
}

interface VoiceBillingDraft {
  mode: VoiceWidgetMode;
  transactionType: VoiceWidgetSubType;
  transcript: string;
  unsupportedFeature: "stock_transfer" | "spoilage" | "other_module" | "none";
  unsupportedReason?: string;
  party: ResolvedDraftParty;
  paymentType: "cash" | "credit" | "card" | "transfer" | null;
  supplierInvoiceNo: string | null;
  currency: "MVR" | "USD" | null;
  notes: string | null;
  items: ResolvedDraftItem[];
  totals: {
    subtotal: number;
    gstTotal: number;
    grandTotal: number;
  };
  processingTimeMs: number;
}

export interface FloatingVoiceApplyPayload {
  partyId?: string;
  partyName?: string;
  paymentType?: "cash" | "credit" | "card" | "transfer";
  supplierInvoiceNo?: string;
  currency?: "MVR" | "USD";
  notes?: string;
  items: InvoiceItem[];
}

interface FloatingVoiceBillingWidgetProps {
  mode: VoiceWidgetMode;
  transactionType: VoiceWidgetSubType;
  screenTitle: string;
  activeCompanyId: string;
  products: Product[];
  customers?: Customer[];
  suppliers?: Supplier[];
  godowns: string[];
  onApplyToCart: (payload: FloatingVoiceApplyPayload) => void;
}

function downsampleTo16kPcm16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function encodePcm16ChunksToWav(chunks: Int16Array[], sampleRate = 16000): Blob {
  const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let byteOffset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(byteOffset, chunk[i], true);
      byteOffset += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

const WORKLET_CODE = `
class VoicePcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = [];
    this._targetFrames = 2048;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const ch = input[0];
      for (let i = 0; i < ch.length; i++) {
        this._buf.push(ch[i]);
      }
      if (this._buf.length >= this._targetFrames) {
        const out = new Float32Array(this._buf);
        this._buf = [];
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor("voice-pcm-capture-processor", VoicePcmCaptureProcessor);
`;

export default function FloatingVoiceBillingWidget({
  mode,
  transactionType,
  screenTitle,
  activeCompanyId,
  products = [],
  customers = [],
  suppliers = [],
  godowns = [],
  onApplyToCart,
}: FloatingVoiceBillingWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [streamConnected, setStreamConnected] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [draft, setDraft] = useState<VoiceBillingDraft | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [customPartyName, setCustomPartyName] = useState<string>("");
  const [selectedPaymentType, setSelectedPaymentType] = useState<"cash" | "credit" | "card" | "transfer">("cash");
  const [voiceLanguage, setVoiceLanguage] = useState<"en-IN" | "hi-IN" | "ta-IN" | "ml-IN" | "auto">("en-IN");
  const [editableItems, setEditableItems] = useState<ResolvedDraftItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioNode | null>(null);
  const pcmChunksRef = useRef<Int16Array[]>([]);
  const liveTranscriptRef = useRef<string>("");
  const timerRef = useRef<number | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  isRecordingRef.current = isRecording;
  const activeCompanyRef = useRef<string>(activeCompanyId);
  activeCompanyRef.current = activeCompanyId;

  const partyRegistry = useMemo(
    () => (mode === "sales" ? customers : suppliers),
    [mode, customers, suppliers]
  );

  const effectiveGodowns = useMemo(
    () => (godowns && godowns.length > 0 ? godowns : ["CGD", "CGP", "CGU", "CSD", "CSU"]),
    [godowns]
  );

  useEffect(() => {
    setDraft(null);
    setEditableItems([]);
  }, [mode, transactionType, activeCompanyId]);

  useEffect(() => {
    const handleToggleShortcut = () => {
      if (activeCompanyRef.current === "all") {
        toast.warning("Switch from 'ALL' to a specific company branch to dictate bills.");
        return;
      }
      setIsOpen((prev) => {
        if (prev && isRecordingRef.current) {
          cleanupAudioAndSocket();
        }
        return !prev;
      });
    };

    const handleOpenShortcut = () => {
      if (activeCompanyRef.current === "all") {
        toast.warning("Switch from 'ALL' to a specific company branch to dictate bills.");
        return;
      }
      setIsOpen(true);
    };

    window.addEventListener("toggle-voice-billing", handleToggleShortcut);
    window.addEventListener("open-voice-billing", handleOpenShortcut);
    return () => {
      window.removeEventListener("toggle-voice-billing", handleToggleShortcut);
      window.removeEventListener("open-voice-billing", handleOpenShortcut);
      cleanupAudioAndSocket();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isRecordingRef.current) cleanupAudioAndSocket();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen]);

  const cleanupAudioAndSocket = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.disconnect();
      } catch {}
      workletNodeRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setStreamConnected(false);
    setIsRecording(false);
  };

  const handleFloatingButtonClick = () => {
    if (activeCompanyId === "all") {
      toast.warning("Switch from 'ALL' to a specific company branch to dictate bills.");
      return;
    }
    setIsOpen((prev) => !prev);
  };

  const startLiveRecording = async () => {
    if (activeCompanyId === "all") {
      toast.warning("Switch from 'ALL' to a specific company branch first.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;
      pcmChunksRef.current = [];
      liveTranscriptRef.current = "";
      setTranscript("");
      setDraft(null);
      setEditableItems([]);

      // 1. Open WebSocket to Live Voice Proxy (default language: English en-IN)
      const wsProto = window.location.protocol === "https:" ? "wss" : "ws";
      const wsUrl = `${wsProto}://${window.location.host}/ws/voice-billing?companyId=${encodeURIComponent(
        activeCompanyId
      )}&languageCode=${encodeURIComponent(voiceLanguage)}`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        setStreamConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.type === "partial" || msg.type === "final") {
            const full = String(msg.fullTranscript || msg.segment || "").trim();
            if (full) {
              liveTranscriptRef.current = full;
              setTranscript(full);
            }
          } else if (msg.type === "error" && msg.message) {
            console.warn("[Voice WS]", msg.message);
          }
        } catch {}
      };

      ws.onclose = () => {
        setStreamConnected(false);
      };

      // 2. Capture clean PCM16 frames via AudioWorklet (with ScriptProcessor fallback)
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);

      const handleFloatChunk = (floatSamples: Float32Array) => {
        const pcm16 = downsampleTo16kPcm16(floatSamples, audioCtx.sampleRate);
        pcmChunksRef.current.push(pcm16);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(pcm16.buffer);
        }
      };

      if (audioCtx.audioWorklet) {
        const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
        const moduleUrl = URL.createObjectURL(blob);
        try {
          await audioCtx.audioWorklet.addModule(moduleUrl);
          const workletNode = new AudioWorkletNode(audioCtx, "voice-pcm-capture-processor");
          workletNode.port.onmessage = (e) => {
            if (e.data instanceof Float32Array) {
              handleFloatChunk(e.data);
            }
          };
          source.connect(workletNode);
          workletNodeRef.current = workletNode;
        } finally {
          URL.revokeObjectURL(moduleUrl);
        }
      } else {
        const proc = audioCtx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = (e) => {
          const ch = e.inputBuffer.getChannelData(0);
          handleFloatChunk(new Float32Array(ch));
        };
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0;
        source.connect(proc);
        proc.connect(muteGain);
        muteGain.connect(audioCtx.destination);
        workletNodeRef.current = proc;
      }

      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      cleanupAudioAndSocket();
      toast.error(`Microphone error: ${err?.message || "Permission denied"}`);
    }
  };

  const stopLiveRecordingAndExtract = async () => {
    setIsRecording(false);
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Signal flush to live WS and wait briefly for trailing final words
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: "stop" }));
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }

    const capturedPcm = [...pcmChunksRef.current];
    cleanupAudioAndSocket();

    let finalText = (liveTranscriptRef.current || transcript).trim();

    // Direct REST flush via Sarvam saaras:v4 if short clip or WS hadn't emitted final text yet
    if (!finalText && capturedPcm.length > 0) {
      setIsExtracting(true);
      try {
        const wavBlob = encodePcm16ChunksToWav(capturedPcm, 16000);
        const fd = new FormData();
        fd.append("file", wavBlob, "voice_order.wav");
        fd.append("languageCode", voiceLanguage);
        const sttRes = await fetch("/api/voice-billing/transcribe", {
          method: "POST",
          headers: { "X-Company-Id": activeCompanyId },
          body: fd,
        });
        const sttData = await sttRes.json();
        if (sttRes.ok && sttData.transcript) {
          finalText = String(sttData.transcript).trim();
          setTranscript(finalText);
        } else if (!sttRes.ok) {
          toast.error(sttData.error || "Speech recognition failed.");
          setIsExtracting(false);
          return;
        }
      } catch (err: any) {
        toast.error(`Transcription error: ${err?.message || "Network error"}`);
        setIsExtracting(false);
        return;
      }
    }

    if (!finalText) {
      toast.info("No speech detected. Speak clearly or type in the command box.");
      setIsExtracting(false);
      return;
    }

    await runGeminiExtraction(finalText);
  };

  const runGeminiExtraction = async (textToExtract: string) => {
    const cleanText = textToExtract.trim();
    if (!cleanText) {
      toast.warning("Enter or speak an order first.");
      return;
    }

    setIsExtracting(true);
    try {
      const response = await fetch("/api/voice-billing/extract", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Company-Id": activeCompanyId,
        },
        body: JSON.stringify({
          transcript: cleanText,
          mode,
          transactionType,
          fallbackCatalog: {
            products,
            customers,
            suppliers,
            godowns: effectiveGodowns,
          },
        }),
      });

      const data = await response.json();
      if (!response.ok || data.status !== "SUCCESS" || !data.draft) {
        toast.error(data.error || "Could not extract billing items.");
        return;
      }

      const d: VoiceBillingDraft = data.draft;
      setDraft(d);
      setEditableItems(d.items || []);

      if (d.party.matchedPartyId) {
        setSelectedPartyId(d.party.matchedPartyId);
        setCustomPartyName(d.party.matchedPartyName || "");
      } else {
        setSelectedPartyId("");
        setCustomPartyName(d.party.rawMention || "");
      }

      if (d.paymentType) {
        setSelectedPaymentType(d.paymentType);
      }

      if (d.unsupportedFeature !== "none" && d.unsupportedReason) {
        toast.warning(d.unsupportedReason);
      } else if ((d.items || []).length === 0) {
        toast.info("No product items detected in speech. Try specifying item name and quantity.");
      }
    } catch (err: any) {
      toast.error(`Voice extraction error: ${err?.message || "Failed"}`);
    } finally {
      setIsExtracting(false);
    }
  };

  const recalcRow = (row: ResolvedDraftItem, prod?: Product): ResolvedDraftItem => {
    const rate = Math.max(0, Number(row.unitPrice || 0));
    const qty = Math.max(0.01, Number(row.quantity || 1));
    const discount = Math.max(0, Number(row.discount || 0));
    const subTotal = Number(Math.max(0, qty * rate - discount).toFixed(2));
    const gstPct = Number(prod?.gstPercent ?? row.gstPercent ?? 0);
    const gstAmount = Number(((subTotal * gstPct) / 100).toFixed(2));
    const grandTotal = Number((subTotal + gstAmount).toFixed(2));
    return {
      ...row,
      quantity: qty,
      unitPrice: rate,
      gstPercent: gstPct,
      gstAmount,
      subTotal,
      grandTotal,
    };
  };

  const handleSelectProductForRow = (idx: number, productId: string) => {
    const prod = products.find((p) => p && p.id === productId);
    setEditableItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (!prod) {
          return {
            ...row,
            matchedProductId: null,
            matchedProductName: null,
            status: "UNRESOLVED",
          };
        }
        const defaultRate =
          mode === "sales"
            ? Number(prod.sellPrice || prod.buyPrice || 0)
            : Number(prod.buyPrice || prod.sellPrice || 0);
        const bestGodown =
          mode === "sales" && prod.godownStocks
            ? effectiveGodowns.reduce(
                (best, g) =>
                  Number(prod.godownStocks?.[g] || 0) > Number(prod.godownStocks?.[best] || 0)
                    ? g
                    : best,
                row.godown || effectiveGodowns[0]
              )
            : row.godown || effectiveGodowns[0];
        return recalcRow(
          {
            ...row,
            status: "RESOLVED",
            matchedProductId: prod.id,
            matchedProductName: prod.name,
            unit: prod.unit || "kg",
            packingType: prod.packingType?.split(",")[0]?.trim() || prod.unit || "kg",
            unitPrice: defaultRate,
            godown: bestGodown,
            availableStock: Number(prod.godownStocks?.[bestGodown] ?? prod.stock ?? 0),
            warnings: [],
          },
          prod
        );
      })
    );
  };

  const handleUpdateRowField = (
    idx: number,
    patch: Partial<Pick<ResolvedDraftItem, "quantity" | "unitPrice" | "godown">>
  ) => {
    setEditableItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const prod = row.matchedProductId
          ? products.find((p) => p && p.id === row.matchedProductId)
          : undefined;
        const updated = { ...row, ...patch };
        if (patch.godown && prod) {
          updated.availableStock = Number(prod.godownStocks?.[patch.godown] ?? prod.stock ?? 0);
        }
        return recalcRow(updated, prod);
      })
    );
  };

  const handleRemoveRow = (idx: number) => {
    setEditableItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const unresolvedCount = editableItems.filter((i) => !i.matchedProductId).length;
  const computedGrandTotal = editableItems.reduce((s, i) => s + i.grandTotal, 0);

  const handleApplyDraftToCart = () => {
    if (editableItems.length === 0) {
      toast.warning("No items to add to cart.");
      return;
    }
    if (unresolvedCount > 0) {
      toast.warning(`Please select a catalog product for ${unresolvedCount} unresolved item(s).`);
      return;
    }

    const mappedCartItems: InvoiceItem[] = editableItems.map((it) => ({
      productId: it.matchedProductId!,
      godown: (it.godown || effectiveGodowns[0] || "CGD") as Godown,
      quantity: it.quantity,
      unit: it.unit || "kg",
      packingType: it.packingType || it.unit || "kg",
      pricePerUnit: it.unitPrice,
      discount: it.discount || 0,
      gstPercent: it.gstPercent || 0,
      gstAmount: it.gstAmount || 0,
      subTotal: it.subTotal,
      grandTotal: it.grandTotal,
      expiryDate: it.expiryDate || undefined,
    }));

    const matchedPartyObj = selectedPartyId
      ? partyRegistry.find((p) => p && p.id === selectedPartyId)
      : undefined;

    onApplyToCart({
      partyId: matchedPartyObj?.id || undefined,
      partyName: matchedPartyObj?.name || customPartyName.trim() || undefined,
      paymentType: selectedPaymentType,
      supplierInvoiceNo: draft?.supplierInvoiceNo || undefined,
      currency: draft?.currency || undefined,
      notes: draft?.notes || undefined,
      items: mappedCartItems,
    });

    setDraft(null);
    setEditableItems([]);
    setTranscript("");
    setIsOpen(false);
  };

  return (
    <div className="fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-[60] flex flex-col items-end font-mono pb-[env(safe-area-inset-bottom,0px)]">
      {/* Expanded Floating Drawer */}
      {isOpen && (
        <div
          onKeyDown={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={`Live voice dictation for ${screenTitle}`}
          className="mb-3 w-[calc(100vw-1.5rem)] max-w-[540px] rounded-lg border border-primary/40 bg-card text-foreground shadow-2xl overflow-hidden overscroll-contain origin-bottom-right animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-200"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-secondary/40 border-b border-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center text-white shadow ${
                  mode === "sales" ? "bg-primary" : "bg-primary"
                }`}
              >
                <Mic size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold truncate">Live Voice Dictation</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                      mode === "sales"
                        ? "bg-primary/15 text-primary border border-primary/25"
                        : "bg-primary/15 text-primary border border-border"
                    }`}
                  >
                    {screenTitle}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground truncate">
                  Speak or type items to add directly to cart
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Select
                value={voiceLanguage}
                onChange={(e) => setVoiceLanguage(e.target.value as any)}
                disabled={isRecording}
                aria-label="Dictation language"
                className="px-2 py-1 min-h-[36px] rounded-lg border border-border bg-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary"
                title="Dictation Language"
              >
                <option value="en-IN">English</option>
                <option value="hi-IN">Hindi</option>
                <option value="ta-IN">Tamil</option>
                <option value="ml-IN">Malayalam</option>
                <option value="auto">Auto-Detect</option>
              </Select>
              <button
                type="button"
                onClick={() => {
                  if (isRecording) cleanupAudioAndSocket();
                  setIsOpen(false);
                }}
                aria-label="Minimize voice billing panel"
                className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
                title="Minimize"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="p-3.5 sm:p-4 space-y-3.5 max-h-[70dvh] overflow-y-auto overscroll-contain text-xs">
            {/* Mic & Live Transcript Row */}
            <div className="flex items-start gap-3 bg-secondary/20 border border-border rounded-lg p-3">
              <button
                type="button"
                onClick={isRecording ? stopLiveRecordingAndExtract : startLiveRecording}
                disabled={isExtracting}
                aria-label={isRecording ? "Stop and extract invoice" : "Start live voice dictation"}
                className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center shadow-lg transition-colors cursor-pointer ${
                  isRecording
                    ? "bg-red-600 text-white ring-4 ring-red-500/30 animate-pulse"
                    : "bg-primary text-primary-foreground hover:opacity-90"
                } disabled:opacity-50`}
                title={isRecording ? "Stop & Extract Invoice" : "Start Live Voice Dictation"}
              >
                {isRecording ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
              </button>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground">
                    {isRecording ? (
                      <span className="text-red-500 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-red-500" />
                        Listening ({recordSeconds}s) {streamConnected ? "• Live Stream" : "• Connecting"}
                      </span>
                    ) : isExtracting ? (
                      <span className="text-primary flex items-center gap-1">
                        <RefreshCw size={11} className="animate-spin" /> Extracting fields...
                      </span>
                    ) : (
                      "Click Mic & Speak Fast (or edit text below)"
                    )}
                  </span>
                </div>

                <textarea
                  rows={2}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={
                    mode === "sales"
                      ? 'e.g. "Bill 10 kg Green Chilly and 5 bags Banana to City Mart on credit"'
                      : 'e.g. "Purchase 25 bags Watermelon from Global Supplier on credit"'
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-primary/60 resize-none"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => runGeminiExtraction(transcript)}
                    disabled={isRecording || isExtracting || !transcript.trim()}
                    className="px-3 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold hover:opacity-90 disabled:opacity-40 flex items-center gap-1 transition-opacity"
                  >
                    <SlidersHorizontal size={12} /> Extract to Draft
                  </button>
                </div>
              </div>
            </div>

            {/* Unsupported Feature Guardrail Banner */}
            {draft && draft.unsupportedFeature !== "none" && (
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 text-[11px] flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>{draft.unsupportedReason}</span>
              </div>
            )}

            {/* Extracted Draft Review */}
            {draft && draft.unsupportedFeature === "none" && (
              <div className="space-y-3 border border-border rounded-lg p-3 bg-secondary/10">
                {/* Party & Payment Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[10px] font-bold uppercase text-muted-foreground flex items-center justify-between">
                      <span>{mode === "sales" ? "Customer" : "Supplier"}</span>
                      {draft.party.status === "RESOLVED" && (
                        <span className="text-[9px] text-primary">Matched ({draft.party.confidence}%)</span>
                      )}
                      {draft.party.status === "AMBIGUOUS" && (
                        <span className="text-[9px] text-amber-500">Pick Match</span>
                      )}
                    </label>
                    <Select
                      value={selectedPartyId}
                      onChange={(e) => {
                        setSelectedPartyId(e.target.value);
                        const found = partyRegistry.find((p) => p.id === e.target.value);
                        if (found) setCustomPartyName(found.name);
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
                    >
                      <option value="">
                        {customPartyName
                          ? `-- Walk-in / Unlisted (${customPartyName}) --`
                          : `-- Select ${mode === "sales" ? "Customer" : "Supplier"} --`}
                      </option>
                      {partyRegistry.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase text-muted-foreground block">
                      Payment
                    </label>
                    <Select
                      value={selectedPaymentType}
                      onChange={(e) => setSelectedPaymentType(e.target.value as any)}
                      className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs uppercase font-bold"
                    >
                      <option value="cash">Cash</option>
                      <option value="credit">Credit</option>
                      <option value="card">Card</option>
                      <option value="transfer">Transfer</option>
                    </Select>
                  </div>
                </div>

                {/* Line Items Table */}
                {editableItems.length > 0 && (
                  <div className="overflow-x-auto border border-border rounded-lg">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-secondary/50 border-b border-border text-[9px] uppercase text-muted-foreground">
                          <th className="px-2 py-1.5">Product</th>
                          <th className="px-1.5 py-1.5 w-16 text-right">Qty</th>
                          <th className="px-1.5 py-1.5 w-20">Godown</th>
                          <th className="px-1.5 py-1.5 w-20 text-right">Rate</th>
                          <th className="px-2 py-1.5 w-20 text-right">Total</th>
                          <th className="px-1 py-1.5 w-7"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {editableItems.map((it, idx) => (
                          <React.Fragment key={idx}>
                            <tr className="bg-background/60">
                              <td className="px-2 py-1.5">
                                <div className="flex items-center gap-1 mb-0.5">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      it.matchedProductId
                                        ? "bg-primary"
                                        : it.status === "AMBIGUOUS"
                                          ? "bg-amber-500"
                                          : "bg-red-500"
                                    }`}
                                  />
                                  <span className="text-[9px] text-muted-foreground truncate">
                                    Heard: "{it.rawName}"
                                  </span>
                                </div>
                                <Select
                                  value={it.matchedProductId || ""}
                                  onChange={(e) => handleSelectProductForRow(idx, e.target.value)}
                                  className={`w-full px-1.5 py-1 rounded border text-[11px] font-bold bg-background ${
                                    it.matchedProductId
                                      ? "border-border text-foreground"
                                      : "border-red-500/60 text-red-500"
                                  }`}
                                >
                                  <option value="">-- Pick Catalog Item --</option>
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.unit})
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-1.5 py-1.5 text-right">
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={it.quantity}
                                  onChange={(e) =>
                                    handleUpdateRowField(idx, { quantity: Number(e.target.value) || 1 })
                                  }
                                  className="w-14 px-1 py-1 text-right rounded border border-border bg-background font-bold"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <Select
                                  value={it.godown}
                                  onChange={(e) => handleUpdateRowField(idx, { godown: e.target.value })}
                                  className="w-full px-1 py-1 rounded border border-border bg-background text-[10px]"
                                >
                                  {effectiveGodowns.map((g) => (
                                    <option key={g} value={g}>
                                      {g}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-1.5 py-1.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={it.unitPrice}
                                  onChange={(e) =>
                                    handleUpdateRowField(idx, { unitPrice: Number(e.target.value) || 0 })
                                  }
                                  className="w-16 px-1 py-1 text-right rounded border border-border bg-background"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-right font-bold">
                                {fmtAmount(it.grandTotal)}
                              </td>
                              <td className="px-1 py-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRow(idx)}
                                  className="p-1 text-muted-foreground hover:text-red-500"
                                  title="Remove item"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </td>
                            </tr>
                            {it.warnings && it.warnings.length > 0 && (
                              <tr>
                                <td colSpan={6} className="px-2.5 py-1 bg-amber-500/10 text-amber-500 text-[10px]">
                                  {it.warnings.join(" • ")}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Footer Action */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">
                      Draft Total ({editableItems.length} item{editableItems.length === 1 ? "" : "s"}) •{" "}
                      {draft.processingTimeMs}ms
                    </span>
                    <span className="text-sm font-extrabold text-primary">
                      {computedGrandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyDraftToCart}
                    disabled={editableItems.length === 0 || unresolvedCount > 0}
                    className={`px-4 py-2 rounded-lg text-white text-xs font-bold shadow-md flex items-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer ${
                      mode === "sales"
                        ? "bg-primary hover:bg-primary/90"
                        : "bg-primary hover:bg-primary/90"
                    }`}
                  >
                    <CheckCheck size={14} /> Add to {screenTitle} Cart <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Trigger Pill (Compact circular button on mobile to keep form controls unobstructed) */}
      <button
        type="button"
        onClick={handleFloatingButtonClick}
        data-testid="floating-voice-billing-trigger"
        aria-label={isRecording ? `Listening (${recordSeconds} seconds) for ${screenTitle}` : `Open Voice Billing for ${screenTitle}`}
        aria-expanded={isOpen}
        className={`group flex items-center justify-center gap-2 w-12 h-12 sm:w-auto sm:h-auto sm:px-3.5 sm:py-2 rounded-full shadow-lg border transition-colors duration-150 cursor-pointer ${
          isRecording
            ? "bg-red-600 border-red-400 text-white animate-pulse"
            : mode === "sales"
              ? "bg-primary hover:bg-primary/90 border-primary/25 text-white"
              : "bg-primary hover:bg-primary/90 border-border text-white"
        }`}
        title={`Voice Dictation for ${screenTitle} [Alt + Shift + V]`}
      >
        <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center shrink-0">
          {isRecording ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
        </div>
        <div className="hidden sm:block text-left pr-1">
          <div className="text-[11px] font-extrabold leading-tight flex items-center gap-1.5">
            <span>{isRecording ? `Listening (${recordSeconds}s)` : "Voice Bill"}</span>
            <span className="px-1.5 py-0.2 rounded bg-[#0d1410]/20 text-[8px] font-bold tracking-tight uppercase">
              Alt+Shift+V
            </span>
            {isOpen ? <ChevronDown size={13} aria-hidden="true" /> : null}
          </div>
          <div className="text-[9px] text-white/80 leading-tight">{screenTitle}</div>
        </div>
      </button>
    </div>
  );
}
