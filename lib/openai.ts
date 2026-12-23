// Shared access to OpenAI Chat Completions. Key: OPENAI_API_KEY (set at the host).
// Model: gpt-4o is being retired, so gpt-6-luna is tried first and gpt-4o only remains as a fallback.
// OPENAI_MODEL overrides the first choice without a code change.

const MODELS = [...new Set([process.env.OPENAI_MODEL || "gpt-6-luna", "gpt-6-luna", "gpt-4o"])];

export interface ChatBody {
  messages: { role: "system" | "user"; content: string | Record<string, unknown>[] }[];
  temperature?: number;
  max_tokens?: number;
  response_format?: Record<string, unknown>;
}

function buildBody(model: string, { max_tokens, ...body }: ChatBody, sampling: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = { model, ...body, ...(max_tokens ? { max_completion_tokens: max_tokens } : {}) };
  // Reasoning models only accept a temperature with reasoning switched off
  if (!model.startsWith("gpt-4")) out.reasoning_effort = "none";
  if (!sampling) { delete out.temperature; delete out.reasoning_effort; }
  return out;
}

/** Like fetch() to the Chat Completions endpoint, but picks a model that is available. */
export async function openaiChat(body: ChatBody, timeoutMs?: number): Promise<Response> {
  const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
  const send = (payload: Record<string, unknown>) =>
    fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify(payload),
      signal,
    });

  let res!: Response;
  for (const model of MODELS) {
    res = await send(buildBody(model, body, true));
    if (res.ok) return res;
    let reason = await res.clone().text();
    if (res.status === 400 && /temperature|reasoning_effort/.test(reason)) {
      res = await send(buildBody(model, body, false));
      if (res.ok) return res;
      reason = await res.clone().text();
    }
    console.error(`OpenAI ${model}: ${res.status} ${reason.slice(0, 300)}`);
    const modelMissing = res.status === 404 || /model_not_found|deprecated|does not exist/.test(reason);
    if (!modelMissing) return res;
  }
  return res;
}
