// Parses .claude/agents/*.md (frontmatter + body), their preloaded skills and knowledge/<agent>/ folders into
// netlify/functions/_generated/{agents.json, agent-prompts.json}. Runs in the Netlify build (no runtime fs reads).
// agents.json is the public listing (name, model, personality, skills, knowledge files); agent-prompts.json holds
// the system prompts + skills + knowledge text and is read only by the chat and job functions.
// D6: `personality:` is a custom frontmatter field. Owner: agent-console-engineer + meta-agent.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const MODEL_ALIASES = new Set(['opus', 'sonnet', 'haiku', 'fable', 'inherit']);
const MAX_KNOWLEDGE_BYTES = 150_000;

export function parseFrontmatter(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(src);
  if (!m) throw new Error('missing frontmatter (the opening --- must be line 1)');
  const data = {};
  let listKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) { data[listKey].push(unquote(item[1])); continue; }
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`cannot parse frontmatter line: ${line}`);
    const [, k, v] = kv;
    if (v === '') { data[k] = []; listKey = k; } else { data[k] = unquote(v); listKey = null; }
  }
  return { data, body: m[2].trim() };
}
function unquote(v) {
  v = v.trim();
  if (v.startsWith('"') && v.endsWith('"')) return JSON.parse(v);
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

const walk = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((e) => {
  const p = join(dir, e);
  return statSync(p).isDirectory() ? walk(p) : [p];
}).sort() : []);

export function buildManifest(root = ROOT) {
  const dir = join(root, '.claude/agents');
  const index = [];
  const prompts = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const { data, body } = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
    const name = data.name;
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(name ?? '')) throw new Error(`${file}: invalid name`);
    if (!data.description) throw new Error(`${file}: description is required`);
    const modelAlias = data.model ?? 'inherit';
    if (!MODEL_ALIASES.has(modelAlias) && !/^claude-[a-z0-9-]+$/.test(modelAlias)) throw new Error(`${file}: unknown model ${modelAlias}`);
    const personality = data.personality || data.description;
    const displayName = /^([A-Z][a-z]+):/.exec(personality)?.[1] ?? name;
    const skills = Array.isArray(data.skills) ? data.skills : [];

    const skillsText = skills.map((s) => {
      const p = join(root, '.claude/skills', s, 'SKILL.md');
      if (!existsSync(p)) throw new Error(`${file}: skill ${s} not found`);
      return `## Skill: ${s}\n\n${parseFrontmatter(readFileSync(p, 'utf8')).body}`;
    }).join('\n\n');

    const kdir = join(root, 'knowledge', name);
    const files = walk(kdir).map((p) => ({ path: relative(root, p), bytes: statSync(p).size }));
    let knowledgeText = '';
    // Full text of README + docs/ (official-source notes); examples/ are listed by name (code, verified by tests).
    for (const f of files.filter((f) => /\/(README\.md|docs\/[^/]+\.md)$/.test(f.path))) {
      const chunk = `\n\n<knowledge_file path="${f.path}">\n${readFileSync(join(root, f.path), 'utf8')}\n</knowledge_file>`;
      if (knowledgeText.length + chunk.length > MAX_KNOWLEDGE_BYTES) { knowledgeText += `\n\n(${f.path} omitted: knowledge size cap)`; continue; }
      knowledgeText += chunk;
    }
    const examples = files.filter((f) => f.path.includes('/examples/')).map((f) => f.path);
    if (examples.length) knowledgeText += `\n\nWorked examples in your folder (tested code, not included here): ${examples.join(', ')}`;

    index.push({
      name, displayName, description: data.description, personality, modelAlias, effort: data.effort ?? null, color: data.color ?? null, skills,
      knowledge: { folder: `knowledge/${name}/`, files, bytes: files.reduce((n, f) => n + f.bytes, 0) },
    });
    prompts.push({ name, systemPrompt: body, skillsText, knowledgeText: knowledgeText.trim() });
  }
  return { index, prompts };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { index, prompts } = buildManifest();
  const out = join(ROOT, 'netlify/functions/_generated');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'agents.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(out, 'agent-prompts.json'), JSON.stringify(prompts) + '\n');
  console.log(`agents manifest: ${index.length} agents (${index.map((a) => `${a.name}:${a.modelAlias}`).join(', ')})`);
}
