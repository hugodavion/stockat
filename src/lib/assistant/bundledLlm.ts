import { inferWithLocalParse } from "@/lib/assistant/localInfer";
import { buildSystemPrompt, parseAssistantAction, type AssistantAction } from "@/lib/assistant/intent";
import type { AssistantSession, AssistantSnapshot } from "@/lib/assistant/types";

export async function inferWithBundledLlm(
  text: string,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): Promise<AssistantAction> {
  const parsed = inferWithLocalParse(text, session, snapshot);
  if (parsed.intent !== "chat") return parsed;
  const ready = window.stockat?.localLlmReady;
  const run = window.stockat?.completeLocal;
  if (!ready || !run || !(await ready())) return parsed;
  const prompt = `${buildSystemPrompt(snapshot, session, text)}\n\nPhrase:\n${text}\nJSON:`;
  const content = await run(prompt);
  return parseAssistantAction(content) ?? parsed;
}
