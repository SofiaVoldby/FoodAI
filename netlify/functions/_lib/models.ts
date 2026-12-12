// Agent model alias → Claude API model ID (docs/04 §4.2, knowledge/agent-console-engineer/docs/claude-messages-models-streaming.md).
// One table, so it is easy to update when new models ship. Owner: agent-console-engineer.
export const MODEL_IDS: Record<string, string> = {
  opus: 'claude-opus-5-5',
  inherit: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
  fable: 'claude-fable-5-2',
};
const FULL_IDS = new Set(Object.values(MODEL_IDS));

/** Alias or allow-listed full ID → API model ID. Missing/unknown → opus (the subagent default). */
export function modelIdFor(alias: string | undefined | null): string {
  const a = String(alias ?? '').trim();
  if (FULL_IDS.has(a)) return a;
  return MODEL_IDS[a] ?? MODEL_IDS.opus;
}

/** ⚠️ Adaptive thinking is documented for Opus/Sonnet 5.5 and Fable; not verified for Haiku 5.5, so we omit it there. */
export const supportsAdaptiveThinking = (modelId: string) => !modelId.startsWith('claude-haiku');
