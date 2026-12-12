// Reads the build-time agent manifest (scripts/build-agents-manifest.mjs). No file-system reads at runtime.
// agents.json = public metadata (what GET /api/agents returns); agent-prompts.json = system prompts + knowledge,
// which never leave the server.
import index from '../_generated/agents.json' with { type: 'json' };
import prompts from '../_generated/agent-prompts.json' with { type: 'json' };
import { modelIdFor } from './models.ts';

export type AgentMeta = {
  name: string; displayName: string; description: string; personality: string; modelAlias: string; modelId: string;
  effort: string | null; color: string | null; skills: string[];
  knowledge: { folder: string; files: { path: string; bytes: number }[]; bytes: number };
};
export type AgentPrompt = { name: string; systemPrompt: string; knowledgeText: string; skillsText: string };

const NAME_RE = /^[a-z][a-z0-9-]{1,63}$/;
export const listAgents = (): AgentMeta[] => (index as AgentMeta[]).map((a) => ({ ...a, modelId: modelIdFor(a.modelAlias) }));
export function getAgent(name: string | undefined): (AgentMeta & AgentPrompt) | null {
  if (!name || !NAME_RE.test(name)) return null;
  const meta = listAgents().find((a) => a.name === name);
  const p = (prompts as AgentPrompt[]).find((a) => a.name === name);
  return meta && p ? { ...meta, ...p } : null;
}
