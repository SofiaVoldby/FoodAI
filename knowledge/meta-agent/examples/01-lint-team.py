#!/usr/bin/env python3
"""Worked example: lint the FoodAI team (agents + skills + roster + knowledge).

Checks, per the Claude Code docs (sub-agents, skills) and CLAUDE.md:
- frontmatter starts on line 1 and parses as YAML
- name + description present; agent name matches file name; skill name matches folder
- no unknown frontmatter keys (Claude Code ignores them silently, so typos hide)
- tools are known; only the orchestrator has Agent
- every skills: entry resolves to .claude/skills/<s>/SKILL.md; <= 32 per agent; not disable-model-invocation
- skill description + when_to_use <= 1536 chars; SKILL.md < 500 lines
- model is opus|sonnet|haiku; personality starts with a first name used in the body; row in docs/agent-brains.md matches
- every agent is in docs/expert-roster.md and CLAUDE.md, has knowledge/<name>/ and a "Before you answer" section
Run from the repo root: python3 knowledge/meta-agent/examples/01-lint-team.py [repo_root]
Self-test: also lints the example agent/skill in this folder, and a broken agent that must fail.
"""
import sys, re, pathlib, yaml

AGENT_KEYS = {"name", "description", "tools", "disallowedTools", "model", "permissionMode", "skills", "effort",
              "color", "hooks", "memory", "mcpServers", "maxTurns", "background", "isolation", "initialPrompt",
              "personality"}  # personality = FoodAI custom field (D6)
SKILL_KEYS = {"name", "description", "when_to_use", "allowed-tools", "model", "effort", "context", "agent",
              "argument-hint", "user-invocable", "disable-model-invocation", "hooks", "license", "version", "paths", "shell"}
TOOLS = {"Read", "Grep", "Glob", "Edit", "Write", "Bash", "Agent", "WebFetch", "WebSearch", "NotebookEdit", "TodoWrite"}


def front(path):
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        raise ValueError("frontmatter must start on line 1")
    _, fm, body = text.split("---\n", 2)
    data = yaml.safe_load(fm)
    if not isinstance(data, dict):
        raise ValueError("frontmatter is not a mapping")
    return data, body, text


def lint_skill(path, errors):
    try:
        fm, _, text = front(path)
    except Exception as e:
        errors.append(f"{path}: {e}"); return None
    for k in fm.keys() - SKILL_KEYS:
        errors.append(f"{path}: unknown key {k!r}")
    if fm.get("name") != path.parent.name:
        errors.append(f"{path}: name {fm.get('name')!r} != folder {path.parent.name!r}")
    if not re.fullmatch(r"[a-z0-9-]{1,64}", str(fm.get("name", ""))):
        errors.append(f"{path}: name must be lowercase letters, digits, hyphens")
    desc = str(fm.get("description", "")) + str(fm.get("when_to_use", ""))
    if not fm.get("description"):
        errors.append(f"{path}: missing description")
    if len(desc) > 1536:
        errors.append(f"{path}: description+when_to_use {len(desc)} > 1536 chars")
    if text.count("\n") >= 500:
        errors.append(f"{path}: SKILL.md should stay under 500 lines")
    return fm


def lint_agent(path, skills, errors, root=None, roster="", claude_md=""):
    try:
        fm, body, _ = front(path)
    except Exception as e:
        errors.append(f"{path}: {e}"); return
    for k in fm.keys() - AGENT_KEYS:
        errors.append(f"{path}: unknown key {k!r} (Claude Code would silently ignore it)")
    name = fm.get("name")
    if name != path.stem:
        errors.append(f"{path}: name {name!r} != file name")
    if not fm.get("description"):
        errors.append(f"{path}: missing description")
    tools = [t.strip() for t in str(fm.get("tools", "")).split(",") if t.strip()] if "tools" in fm else []
    for t in tools:
        if t not in TOOLS and not t.startswith("mcp__"):
            errors.append(f"{path}: unknown tool {t!r}")
    if "Agent" in tools and name != "orchestrator":
        errors.append(f"{path}: only the orchestrator may have the Agent tool")
    listed = fm.get("skills") or []
    if len(set(listed)) > 32:
        errors.append(f"{path}: only the first 32 skills are preloaded")
    for s in listed:
        if s == "claude-api":
            continue  # bundled Claude Code skill, not in .claude/skills/
        if s not in skills:
            errors.append(f"{path}: skill {s!r} not found")
        elif skills[s] and skills[s].get("disable-model-invocation"):
            errors.append(f"{path}: skill {s!r} has disable-model-invocation and can't be preloaded")
    if "## Before you answer" not in body or f"knowledge/{name}/" not in body:
        errors.append(f"{path}: missing 'Before you answer' section pointing at knowledge/{name}/")
    model = fm.get("model")
    if model not in {"opus", "sonnet", "haiku"}:
        errors.append(f"{path}: model must be opus, sonnet or haiku (got {model!r})")
    pers = str(fm.get("personality", ""))
    first = pers.split(":", 1)[0] if ":" in pers else ""
    if not re.fullmatch(r"[A-Z][a-z]+", first):
        errors.append(f"{path}: personality must start with the agent's first name, e.g. 'Juno: ...'")
    elif f"You are **{first}**" not in body or "## Personality" not in body:
        errors.append(f"{path}: body must open with 'You are **{first}**' and have a '## Personality' section")
    if root is not None:
        brains = (root / "docs/agent-brains.md").read_text(encoding="utf-8")
        row = next((l for l in brains.splitlines() if l.startswith(f"| `{name}` |")), None)
        if row is None:
            errors.append(f"{path}: no row in docs/agent-brains.md")
        elif f"**{first}**" not in row or f"`{model}`" not in row:
            errors.append(f"{path}: docs/agent-brains.md row disagrees with name {first!r} / model {model!r}")
        if not (root / "knowledge" / str(name) / "README.md").exists():
            errors.append(f"{path}: knowledge/{name}/README.md missing")
        if f"`{name}`" not in roster and str(name) not in roster:
            errors.append(f"{path}: not in docs/expert-roster.md")
        if f"`{name}`" not in claude_md:
            errors.append(f"{path}: not in CLAUDE.md team table")


def main():
    here = pathlib.Path(__file__).resolve().parent
    root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else here.parents[2]
    errors = []
    skills = {p.parent.name: lint_skill(p, errors) for p in sorted((root / ".claude/skills").glob("*/SKILL.md"))}
    roster = (root / "docs/expert-roster.md").read_text(encoding="utf-8")
    claude_md = (root / "CLAUDE.md").read_text(encoding="utf-8")
    agents = sorted((root / ".claude/agents").glob("*.md"))
    for p in agents:
        lint_agent(p, skills, errors, root, roster, claude_md)

    # Self-test on the illustrative examples (they reference real skills, so resolve against the repo's).
    ex_errors = []
    ex_skill = lint_skill(here / "good-skill" / "SKILL.md", ex_errors)
    ex_errors = [e for e in ex_errors if "!= folder" not in e]  # example folder is named good-skill on purpose
    lint_agent(here / "good-agent" / "recipe-tester.md", skills, ex_errors)
    assert ex_errors == [], ex_errors

    broken = pathlib.Path(__import__("tempfile").mkdtemp()) / "broken.md"
    broken.write_text("---\nname: broken\ndescripton: typo\nmodel: gpt\ntools: Read, Agent, Teleport\nskills:\n  - no-such-skill\n---\nHi\n")
    bad = []
    lint_agent(broken, skills, bad)
    assert any("unknown key 'descripton'" in e for e in bad)
    assert any("missing description" in e for e in bad)
    assert any("Teleport" in e for e in bad) and any("Agent tool" in e for e in bad)
    assert any("model must be" in e for e in bad) and any("first name" in e for e in bad)
    assert any("no-such-skill" in e for e in bad) and any("Before you answer" in e for e in bad)

    if errors:
        print("TEAM LINT FAILED:\n  - " + "\n  - ".join(errors))
        sys.exit(1)
    print(f"OK {len(agents)} agents and {len(skills)} skills pass; example agent/skill pass; broken agent caught ({len(bad)} problems)")


if __name__ == "__main__":
    main()
