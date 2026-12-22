/**
 * The coding agents `popost install` knows, and where each reads user-level skills. A path is listed only when the
 * vendor's own document or source confirms it, or a real install on a user's machine does; for any other agent use
 * `--dir`. Checked 2026-12-02.
 *
 * Most agents read the shared directory of the Agent Skills convention, `~/.agents/skills`, so one copy there serves
 * all of them; an agent gets a directory of its own only when it does not read the shared one.
 *
 * Shared `~/.agents/skills`:
 * - Codex: developers.openai.com/codex/skills ("USER: $HOME/.agents/skills"); its home `$CODEX_HOME` (default
 *   `~/.codex`) only tells us Codex is installed, `~/.codex/skills` holds Codex's bundled `.system` skills.
 * - Gemini CLI: geminicli.com/docs/cli/skills; `GEMINI_CLI_HOME` moves the base of `~/.gemini` and `~/.agents`.
 * - OpenCode: opencode.ai/docs/skills. Cursor: cursor.com/docs/context/skills. Grok: docs.grok.com/build (skills).
 * - Kimi Code: MoonshotAI/kimi-code docs/en/customization/skills.md. Qwen Code: qwen-code-docs features/skills.
 * - Mistral Vibe: mistralai/mistral-vibe `vibe/core/config/harness_files/_paths.py`. Kilo Code: kilo.ai/docs/customize/skills.
 * - Copilot CLI: docs.github.com about-agent-skills; with `COPILOT_HOME` set it reads `$COPILOT_HOME/skills` instead.
 * - Pi: earendil-works/pi docs/skills.md. Devin: docs.devin.ai/cli/extensibility/skills/overview.
 * - DeepSeek Harness: deepseek-ai/deepseek-harness packages/skill/skill-filesystem (`$DSH_AGENTS_HOME/skills`).
 * - Reasonix: esengine/DeepSeek-Reasonix docs/SKILLS.md.
 *
 * A directory of their own:
 * - Claude Code: `~/.claude/skills`, code.claude.com/docs/en/skills ("Personal: ~/.claude/skills").
 * - WorkBuddy: `~/.workbuddy/skills`: a user's install there was found and used by WorkBuddy 5.11 (2026-12-02), and
 *   Tencent/teamai-cli `src/known-agents.ts` lists the same directory.
 * - Antigravity: `~/.gemini/config/skills`, antigravity.google/docs/skills.
 * - Hermes: `$HERMES_HOME/skills`, hermes-agent.nousresearch.com/docs/user-guide/features/skills.
 * - Trae: `~/.trae/skills` (the China edition `~/.trae-cn/skills`), docs.trae.ai/ide/skills.
 * - Qoder: `~/.qoder/skills`, docs.qoder.com/cli/Skills. Kiro: `~/.kiro/skills`, kiro.dev/docs/skills.
 *
 * Not covered: Aider (does not load skills), Doubao and the DeepSeek app (skills are added inside the app), Trae CLI
 * (no documented directory). The Windows-only locations of Hermes, Devin and Reasonix are not detected.
 */
import type { Runtime } from '../runtime';
export interface AgentTarget {
    readonly id: string;
    readonly label: string;
    /** The agent's own directories: one of them existing means the agent is installed. */
    readonly homes: (rt: Runtime, homeDir: string) => readonly string[];
    /** The directory whose sub-directories are skills. */
    readonly skillsDir: (rt: Runtime, homeDir: string) => string;
    /** Variables the agent sets in the shells it runs: one of them set means the command runs inside it. */
    readonly env?: readonly string[];
}
/** `~/.agents/skills`, the directory most agents share. */
export declare const sharedSkillsDir: (rt: Runtime, home: string) => string;
export declare const AGENTS: readonly AgentTarget[];
export declare const AGENT_IDS: readonly string[];
/** The name an agent id is shown by (a connection label, a message); an unknown id is shown as it is. */
export declare const agentLabel: (id: string) => string;
