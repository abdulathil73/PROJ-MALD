import { GoogleGenAI } from "@google/genai";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BaseChatModelParams,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { toJsonSchema } from "@langchain/core/utils/json_schema";

export interface GeminiInteractionsCallOptions extends BaseChatModelCallOptions {
  tools?: BindToolsInput[];
}

function stripUnsupportedSchemaFields(obj: any): any {
  if (Array.isArray(obj)) return obj.map(stripUnsupportedSchemaFields);
  if (obj && typeof obj === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "$schema" || k === "additionalProperties") continue;
      out[k] = stripUnsupportedSchemaFields(v);
    }
    return out;
  }
  return obj;
}

function convertToolsToInteractionsDeclarations(tools?: BindToolsInput[]): any[] {
  if (!tools || tools.length === 0) return [];
  return tools.map((tool: any) => {
    const rawJsonSchema = tool.schema ? toJsonSchema(tool.schema) : { type: "object", properties: {} };
    const cleanParams = stripUnsupportedSchemaFields(rawJsonSchema);
    if (!cleanParams.type) cleanParams.type = "object";
    if (!cleanParams.properties) cleanParams.properties = {};
    return {
      type: "function",
      name: tool.name,
      description: tool.description || "",
      parameters: cleanParams,
    };
  });
}

function convertMessagesToInteractionsPayload(messages: BaseMessage[]): {
  systemInstruction?: string;
  steps: any[];
} {
  const systemParts: string[] = [];
  const steps: any[] = [];

  for (const msg of messages) {
    const msgType = msg._getType();

    if (msgType === "system" || msg instanceof SystemMessage) {
      const txt = typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content);
      if (txt.trim()) systemParts.push(txt.trim());
      continue;
    }

    if (msgType === "human" || msg instanceof HumanMessage) {
      const txt = typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content);
      steps.push({
        type: "user_input",
        content: [{ type: "text", text: txt }],
      });
      continue;
    }

    if (msgType === "ai" || msg instanceof AIMessage) {
      const aiMsg = msg as AIMessage;
      const rawSteps = aiMsg.additional_kwargs?.geminiInteractionSteps;
      if (Array.isArray(rawSteps) && rawSteps.length > 0) {
        // Preserves Gemini 3.5 `thought` + `signature` + `function_call` steps verbatim
        steps.push(...rawSteps);
      } else if (aiMsg.tool_calls && aiMsg.tool_calls.length > 0) {
        for (const tc of aiMsg.tool_calls) {
          steps.push({
            type: "function_call",
            id: tc.id || `call_${Date.now()}`,
            name: tc.name,
            arguments: tc.args || {},
          });
        }
      } else {
        const txt = typeof aiMsg.content === "string" ? aiMsg.content : JSON.stringify(aiMsg.content);
        if (txt.trim()) {
          steps.push({
            type: "model_output",
            content: [{ type: "text", text: txt }],
          });
        }
      }
      continue;
    }

    if (msgType === "tool" || msg instanceof ToolMessage) {
      const toolMsg = msg as ToolMessage;
      const txt =
        typeof toolMsg.content === "string" ? toolMsg.content : JSON.stringify(toolMsg.content);
      steps.push({
        type: "function_result",
        name: toolMsg.name || "tool",
        call_id: toolMsg.tool_call_id,
        result: [{ type: "text", text: txt }],
      });
    }
  }

  // Ensure steps never begin with a standalone `model_output` turn (disallowed by Gemini 3.5 Interactions spec)
  while (steps.length > 0 && steps[0].type === "model_output") {
    steps.shift();
  }

  return {
    systemInstruction: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    steps,
  };
}

const sharedGenAIClients = new Map<string, GoogleGenAI>();

function getSharedGenAIClient(apiKey: string): GoogleGenAI | null {
  const cleanKey = (apiKey || "").trim();
  if (cleanKey.length <= 10) return null;
  let existing = sharedGenAIClients.get(cleanKey);
  if (!existing) {
    existing = new GoogleGenAI({ apiKey: cleanKey });
    sharedGenAIClients.set(cleanKey, existing);
  }
  return existing;
}

function resetSharedGenAIClient(apiKey: string): GoogleGenAI {
  const cleanKey = (apiKey || "").trim();
  const fresh = new GoogleGenAI({ apiKey: cleanKey });
  sharedGenAIClients.set(cleanKey, fresh);
  return fresh;
}

export interface StreamTextResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

/**
 * LangChain `BaseChatModel` powered by the official `@google/genai` Interactions API
 * for `gemini-3.5-flash-lite`.
 *
 * - Reuses a shared keep-alive `GoogleGenAI` client across turns and requests.
 * - Uses `store: false` for enterprise data-retention privacy (`ai-act-readiness`).
 * - Preserves Gemini 3.5 `thought` + `signature` steps across multi-turn LangGraph tool loops.
 * - Omits deprecated sampling params (`temperature`, `top_p`, `top_k`) per Gemini 3.5 spec.
 */
export class GeminiInteractionsChatModel extends BaseChatModel<GeminiInteractionsCallOptions> {
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly client: GoogleGenAI | null;
  private readonly boundTools: BindToolsInput[];
  private readonly forceTextOnly: boolean;

  constructor(
    fields?: BaseChatModelParams & {
      apiKey?: string;
      model?: string;
      boundTools?: BindToolsInput[];
      forceTextOnly?: boolean;
    }
  ) {
    super(fields ?? {});
    this.apiKey = fields?.apiKey ?? process.env.GEMINI_API_KEY ?? "";
    this.modelName = fields?.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
    this.boundTools = fields?.boundTools ?? [];
    this.forceTextOnly = Boolean(fields?.forceTextOnly);
    this.client = getSharedGenAIClient(this.apiKey);
  }

  get isConfigured(): boolean {
    return this.client !== null;
  }

  _llmType(): string {
    return "gemini-interactions-chat-model";
  }

  override bindTools(tools: BindToolsInput[]): GeminiInteractionsChatModel {
    return new GeminiInteractionsChatModel({
      apiKey: this.apiKey,
      model: this.modelName,
      boundTools: tools,
      forceTextOnly: false,
    });
  }

  withForceTextOnly(): GeminiInteractionsChatModel {
    return new GeminiInteractionsChatModel({
      apiKey: this.apiKey,
      model: this.modelName,
      boundTools: this.boundTools,
      forceTextOnly: true,
    });
  }

  async _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"]
  ): Promise<ChatResult> {
    if (!this.client) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }

    const activeTools = options?.tools ?? this.boundTools;
    const toolDecls = convertToolsToInteractionsDeclarations(activeTools);
    const { systemInstruction, steps } = convertMessagesToInteractionsPayload(messages);

    const requestBody: any = {
      model: this.modelName,
      store: false,
      input: steps,
    };
    if (systemInstruction) {
      requestBody.system_instruction = systemInstruction;
    }
    if (toolDecls.length > 0) {
      requestBody.tools = toolDecls;
      if (this.forceTextOnly) {
        requestBody.generation_config = { tool_choice: "none" };
      }
    }

    const hedgeDelayMs = Math.max(
      1500,
      Number(process.env.AI_HEDGE_DELAY_MS ?? 3200)
    );
    const hardTimeoutMs = 25_000;

    const runAttempt = async (sdkClient: GoogleGenAI, signal: AbortSignal) => {
      return await sdkClient.interactions.create(requestBody, { signal } as any);
    };

    const interaction: any = await new Promise((resolve, reject) => {
      let settled = false;
      let activeCount = 1;
      let lastErr: any = null;
      const controllers: AbortController[] = [];

      const cleanup = () => {
        clearTimeout(hedgeTimer1);
        clearTimeout(hedgeTimer2);
        clearTimeout(timeoutTimer);
      };

      const finish = (winIdx: number, res: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        controllers.forEach((c, idx) => {
          if (idx !== winIdx) {
            try { c.abort(); } catch {}
          }
        });
        resolve(res);
      };

      const launch = (idx: number, useFresh: boolean) => {
        const ac = new AbortController();
        controllers[idx] = ac;
        const sdk = useFresh ? resetSharedGenAIClient(this.apiKey) : this.client!;
        runAttempt(sdk, ac.signal)
          .then((res) => finish(idx, res))
          .catch((err) => {
            if (!settled && err?.name !== "AbortError") {
              lastErr = err;
            }
          })
          .finally(() => {
            activeCount--;
            if (!settled && activeCount === 0) {
              cleanup();
              reject(lastErr || new Error("Gemini interaction failed"));
            }
          });
      };

      const hedgeTimer1 = setTimeout(() => {
        if (!settled) {
          activeCount++;
          launch(1, true);
        }
      }, hedgeDelayMs);

      const hedgeTimer2 = setTimeout(() => {
        if (!settled) {
          activeCount++;
          launch(2, true);
        }
      }, hedgeDelayMs * 2);

      const timeoutTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          controllers.forEach((c) => {
            try { c.abort(); } catch {}
          });
          reject(new Error("Gemini interaction timed out"));
        }
      }, hardTimeoutMs);

      launch(0, false);
    });

    const responseSteps: any[] = Array.isArray(interaction.steps)
      ? JSON.parse(JSON.stringify(interaction.steps))
      : [];

    const toolCalls = this.forceTextOnly
      ? []
      : responseSteps
          .filter((s) => s.type === "function_call")
          .map((fc, idx) => ({
            id: String(fc.id || `call_${Date.now()}_${idx}`),
            name: String(fc.name),
            args: (fc.arguments && typeof fc.arguments === "object" ? fc.arguments : {}) as Record<
              string,
              any
            >,
            type: "tool_call" as const,
          }));

    const fallbackStepText = responseSteps
      .filter((s) => s.type === "model_output")
      .flatMap((s) => (Array.isArray(s.content) ? s.content : []))
      .filter((c) => c && c.type === "text" && typeof c.text === "string")
      .map((c) => c.text)
      .join("");

    const outputText =
      typeof interaction.output_text === "string" && interaction.output_text.length > 0
        ? interaction.output_text
        : fallbackStepText;
    const usage = interaction.usage || {};
    const inputTokens = Number(usage.total_input_tokens || 0);
    const outputTokens = Number(usage.total_output_tokens || 0);
    const cachedTokens = Number(usage.total_cached_tokens || 0);

    const aiMessage = new AIMessage({
      content: outputText,
      tool_calls: toolCalls,
      usage_metadata: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
      },
      additional_kwargs: {
        geminiInteractionSteps: responseSteps,
        cachedTokens,
      },
    });

    return {
      generations: [
        {
          text: outputText,
          message: aiMessage,
        },
      ],
      llmOutput: {
        tokenUsage: {
          promptTokens: inputTokens,
          completionTokens: outputTokens,
          cachedTokens,
          totalTokens: inputTokens + outputTokens,
        },
      },
    };
  }

  /**
   * Real-time streaming text synthesis via `@google/genai` `interactions.create({ stream: true })`.
   * Emits text deltas live as Gemini generates them instead of buffering the full turn.
   */
  async streamText(
    messages: BaseMessage[],
    onDelta?: (delta: string) => void
  ): Promise<StreamTextResult> {
    if (!this.client) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }

    const { systemInstruction, steps } = convertMessagesToInteractionsPayload(messages);
    const requestBody: any = {
      model: this.modelName,
      store: false,
      stream: true,
      input: steps,
    };
    if (systemInstruction) {
      requestBody.system_instruction = systemInstruction;
    }

    const hedgeDelayMs = Math.max(
      1500,
      Number(process.env.AI_HEDGE_DELAY_MS ?? 2600)
    );
    const hardTimeoutMs = 25_000;

    return await new Promise<StreamTextResult>((resolve, reject) => {
      let settled = false;
      let winnerId: number | null = null;
      let activeCount = 1;
      let lastErr: any = null;
      const controllers: AbortController[] = [];

      const clearTimers = () => {
        clearTimeout(hedge1);
        clearTimeout(hedge2);
        clearTimeout(hardTimer);
      };

      const abortOthers = (keepIdx: number) => {
        controllers.forEach((c, idx) => {
          if (idx !== keepIdx) {
            try { c.abort(); } catch {}
          }
        });
      };

      const launch = (id: number, useFresh: boolean) => {
        const ac = new AbortController();
        controllers[id] = ac;
        const sdkClient = useFresh ? resetSharedGenAIClient(this.apiKey) : this.client!;

        (async () => {
          const stream: any = await sdkClient.interactions.create(requestBody, { signal: ac.signal } as any);
          let fullText = "";
          let inputTokens = 0;
          let outputTokens = 0;
          let cachedTokens = 0;

          for await (const event of stream) {
            if (settled || (winnerId !== null && winnerId !== id)) {
              try { ac.abort(); } catch {}
              return;
            }
            const evType = event?.event_type;
            if (
              (evType === "step.delta" || evType === "content.delta") &&
              event?.delta?.type === "text" &&
              typeof event.delta.text === "string" &&
              event.delta.text.length > 0
            ) {
              if (winnerId === null) {
                winnerId = id;
                clearTimeout(hedge1);
                clearTimeout(hedge2);
                abortOthers(id);
              }
              fullText += event.delta.text;
              onDelta?.(event.delta.text);
            } else if (evType === "interaction.completed" || evType === "interaction.complete") {
              const completed = event?.interaction || {};
              const usage = completed.usage || event?.usage || {};
              inputTokens = Number(usage.total_input_tokens || inputTokens);
              outputTokens = Number(usage.total_output_tokens || outputTokens);
              cachedTokens = Number(usage.total_cached_tokens || cachedTokens);
              if (!fullText && typeof completed.output_text === "string" && completed.output_text.length > 0) {
                if (winnerId === null) {
                  winnerId = id;
                  clearTimeout(hedge1);
                  clearTimeout(hedge2);
                  abortOthers(id);
                }
                fullText = completed.output_text;
                onDelta?.(fullText);
              }
            }
          }

          if (!settled && (winnerId === id || winnerId === null)) {
            settled = true;
            winnerId = id;
            clearTimers();
            abortOthers(id);
            resolve({ text: fullText, inputTokens, outputTokens, cachedTokens });
          }
        })()
          .catch((err) => {
            if (!settled && winnerId !== id && err?.name !== "AbortError") {
              lastErr = err;
            } else if (!settled && winnerId === id) {
              settled = true;
              clearTimers();
              abortOthers(id);
              reject(err);
            }
          })
          .finally(() => {
            activeCount--;
            if (!settled && activeCount === 0 && winnerId === null) {
              settled = true;
              clearTimers();
              reject(lastErr || new Error("Gemini streaming interaction failed"));
            }
          });
      };

      const hedge1 = setTimeout(() => {
        if (!settled && winnerId === null) {
          activeCount++;
          launch(1, true);
        }
      }, hedgeDelayMs);

      const hedge2 = setTimeout(() => {
        if (!settled && winnerId === null) {
          activeCount++;
          launch(2, true);
        }
      }, hedgeDelayMs * 2);

      const hardTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          clearTimers();
          controllers.forEach((c) => {
            try { c.abort(); } catch {}
          });
          reject(new Error("Gemini streaming interaction timed out"));
        }
      }, hardTimeoutMs);

      launch(0, false);
    });
  }
}

/**
 * Helper for structured JSON multimodal extraction (`parseInvoiceAI` & `scanOrderSlipAI`)
 * using `@google/genai` `interactions.create` + `gemini-3.5-flash-lite`.
 */
export async function generateStructuredJsonWithGemini<T = any>(params: {
  prompt: string;
  jsonSchema: Record<string, any>;
  imageBase64?: string;
  mimeType?: string;
}): Promise<T | null> {
  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey || apiKey.trim().length < 10) return null;

  const client = getSharedGenAIClient(apiKey);
  if (!client) return null;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  const contentParts: any[] = [{ type: "text", text: params.prompt }];
  if (params.imageBase64) {
    const cleanB64 = params.imageBase64.replace(/^data:[^;]+;base64,/, "");
    const resolvedMime = params.mimeType || "image/jpeg";
    contentParts.push({
      type: resolvedMime === "application/pdf" ? "document" : "image",
      data: cleanB64,
      mime_type: resolvedMime,
    });
  }

  const interaction: any = await client.interactions.create({
    model,
    store: false,
    input: [{ type: "user_input", content: contentParts }],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: stripUnsupportedSchemaFields(params.jsonSchema),
    },
  });

  const rawText = String(interaction.output_text || "").trim();
  if (!rawText) return null;
  return JSON.parse(rawText) as T;
}
