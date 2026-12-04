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

/**
 * LangChain `BaseChatModel` powered by the official `@google/genai` Interactions API
 * for `gemini-3.5-flash-lite`.
 *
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
    this.client =
      this.apiKey && this.apiKey.trim().length > 10
        ? new GoogleGenAI({ apiKey: this.apiKey })
        : null;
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

    let interaction: any;
    try {
      interaction = await this.client.interactions.create(requestBody);
    } catch (err: any) {
      // Retry once with a fresh client if Node undici pooled connection reset (`TypeError: unusable`)
      const freshClient = new GoogleGenAI({ apiKey: this.apiKey });
      interaction = await freshClient.interactions.create(requestBody);
    }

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

  const client = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  const contentParts: any[] = [{ type: "text", text: params.prompt }];
  if (params.imageBase64) {
    const cleanB64 = params.imageBase64.replace(/^data:[^;]+;base64,/, "");
    contentParts.push({
      type: "image",
      data: cleanB64,
      mime_type: params.mimeType || "image/jpeg",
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
