import { homedir } from "node:os";
import {
	getAgentDir,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { loadConfig, type PiGoodThemesConfig } from "../src/config.ts";
import {
	computeResponseSpeed,
	extractLatestResponseSpeed,
	extractSessionTotals,
	layoutFooter,
	normalizeExtensionStatuses,
	parseGitNumstat,
	type FooterRenderInput,
	type GitDiffStats,
	type TextMeasure,
} from "../src/footer.ts";
import { syncTheme } from "../src/appearance.ts";
import { getGitInfo, registerEditorChrome } from "../src/editor-chrome.ts";
import { registerUserMessageStyling } from "../src/user-message.ts";
import {
	renderBashCall,
	renderBashResult,
	renderEditCall,
	renderEditResult,
	renderFindCall,
	renderFindResult,
	renderGrepCall,
	renderGrepResult,
	renderLsCall,
	renderLsResult,
	renderReadCall,
	renderReadResult,
	renderWriteCall,
	renderWriteResult,
	type LooseRenderContext,
	type LooseRenderOptions,
	type LooseToolResult,
	type ToolRenderTheme,
} from "../src/tool-renderers.ts";

const TUI_MEASURE: TextMeasure = {
	visibleWidth,
	truncateToWidth,
};

const GIT_DIFF_TIMEOUT_MS = 3000;
const FILE_MUTATING_TOOLS = new Set(["edit", "write", "bash", "powershell"]);

interface LiveMessage {
	role?: unknown;
	usage?: { output?: number } | null;
	durationMs?: unknown;
}

interface LiveEvent {
	message?: LiveMessage | null;
	usage?: { output?: number } | null;
	assistantMessageEvent?: { delta?: unknown } | null;
}

function finiteNonNegative(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function readConfig(): PiGoodThemesConfig {
	return loadConfig({ agentDir: getAgentDir() });
}

export default function piGoodThemes(pi: ExtensionAPI): void {
	let disposed = false;
	let activeTui: { requestRender(): void } | null = null;
	let gitStats: GitDiffStats | null = null;
	let gitStatsCwd = "";
	let gitRefreshInFlight = false;
	let gitRefreshPending = false;
	let lastRefreshCtx: ExtensionContext | null = null;
	let config = readConfig();
	let liveSpeed: number | null = null;
	let streamStartedAt: number | null = null;
	let streamChars = 0;
	let footerDataState: {
		getGitBranch(): string | null;
		getExtensionStatuses(): ReadonlyMap<string, string>;
	} | null = null;

	const home = homedir();

	function buildFooterInput(ctx: ExtensionContext): FooterRenderInput {
		const totals = extractSessionTotals(ctx.sessionManager.getBranch());
		const contextUsage = ctx.getContextUsage();
		const contextWindow = contextUsage?.contextWindow ?? ctx.model?.contextWindow ?? null;
		const contextTokens = contextUsage?.tokens ?? null;
		const contextPercent = contextUsage?.percent ?? null;

		let autoCompactEnabled = true;
		try {
			const settings = pi.getSettings() as { compaction?: { enabled?: boolean } } | undefined;
			autoCompactEnabled = settings?.compaction?.enabled !== false;
		} catch {
			autoCompactEnabled = true;
		}

		const thinkingLevel = ctx.thinkingLevel ?? pi.getThinkingLevel();
		const statuses = normalizeExtensionStatuses(footerDataState?.getExtensionStatuses() ?? null);
		const gitBranch = footerDataState?.getGitBranch() ?? getGitInfo(ctx.cwd).branch;

		return {
			cwd: ctx.cwd,
			home,
			gitBranch,
			gitStats: gitStatsCwd === ctx.cwd ? gitStats : null,
			speed: liveSpeed ?? extractLatestResponseSpeed(ctx.sessionManager.getBranch()),
			provider: ctx.model?.provider ?? null,
			modelId: ctx.model?.id ?? null,
			thinkingLevel,
			totals,
			contextTokens,
			contextWindow,
			contextPercent,
			autoCompactEnabled,
			statuses,
		};
	}

	function requestFooterRender(): void {
		if (!disposed) activeTui?.requestRender();
	}

	function reloadConfig(): void {
		config = readConfig();
	}

	async function runGitNumstat(cwd: string, args: string[]): Promise<GitDiffStats | null> {
		try {
			const result = await pi.exec("git", args, { cwd, timeout: GIT_DIFF_TIMEOUT_MS });
			if (result.code !== 0 || result.killed) return null;
			return parseGitNumstat(result.stdout);
		} catch {
			return null;
		}
	}

	async function refreshGitStats(ctx: ExtensionContext): Promise<void> {
		if (disposed || ctx.mode !== "tui") return;
		lastRefreshCtx = ctx;
		if (gitRefreshInFlight) {
			gitRefreshPending = true;
			return;
		}

		gitRefreshInFlight = true;
		const cwd = ctx.cwd;
		try {
			let nextStats = await runGitNumstat(cwd, ["diff", "--numstat", "HEAD"]);
			if (nextStats === null) {
				// Unborn repositories (no HEAD commit) and non-git dirs.
				const unstaged = await runGitNumstat(cwd, ["diff", "--numstat"]);
				const staged = await runGitNumstat(cwd, ["diff", "--cached", "--numstat"]);
				if (unstaged !== null || staged !== null) {
					nextStats = {
						added: (unstaged?.added ?? 0) + (staged?.added ?? 0),
						removed: (unstaged?.removed ?? 0) + (staged?.removed ?? 0),
					};
				}
			}

			if (disposed) return;
			const changed =
				gitStatsCwd !== cwd ||
				gitStats?.added !== nextStats?.added ||
				gitStats?.removed !== nextStats?.removed;
			gitStatsCwd = cwd;
			gitStats = nextStats;
			if (changed) requestFooterRender();
		} finally {
			gitRefreshInFlight = false;
			if (gitRefreshPending && !disposed && lastRefreshCtx) {
				gitRefreshPending = false;
				void refreshGitStats(lastRefreshCtx);
			}
		}
	}

	function attachFooter(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui") return;
		disposed = false;
		lastRefreshCtx = ctx;

		ctx.ui.setFooter((tui, theme, footerData) => {
			activeTui = tui;
			const state = {
				getGitBranch: () => footerData.getGitBranch(),
				getExtensionStatuses: () => footerData.getExtensionStatuses(),
			};
			footerDataState = state;
			const unsubBranch = footerData.onBranchChange(() => {
				void refreshGitStats(ctx);
				tui.requestRender();
			});

			return {
				dispose() {
					unsubBranch();
					if (activeTui === tui) activeTui = null;
					if (footerDataState === state) footerDataState = null;
				},
				invalidate() {},
				render(width: number): string[] {
					if (!config.footer.enabled) return [];
					return layoutFooter(
						buildFooterInput(ctx),
						theme,
						width,
						TUI_MEASURE,
						config.footer,
					);
				},
			};
		});

		void refreshGitStats(ctx);
	}

	// Tool rendering: register real render hooks for every built-in tool while
	// preserving each tool's schema, execution, and metadata.
	pi.registerToolRenderer((toolName, next) => {
		if (!config.tools.enabled) return next();
		const base = next();

		switch (toolName) {
			case "read":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme) => renderReadCall(args, t),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderReadResult(result, options, t, context, config.tools),
				};
			case "grep":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme) => renderGrepCall(args, t),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderGrepResult(result, options, t, context, config.tools),
				};
			case "find":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme) => renderFindCall(args, t),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderFindResult(result, options, t, context, config.tools),
				};
			case "ls":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme) => renderLsCall(args, t),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderLsResult(result, options, t, context, config.tools),
				};
			case "bash":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme, context: LooseRenderContext) =>
						renderBashCall(args, t, context),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context: LooseRenderContext) =>
						renderBashResult(result, options, t, context, config.tools),
				};
			case "edit":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderEditCall(args, t, context),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderEditResult(result, options, t, context, config, TUI_MEASURE),
				};
			case "write":
				return {
					...base,
					renderCall: (args: unknown, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderWriteCall(args, t, context),
					renderResult: (result: LooseToolResult, options: LooseRenderOptions, t: ToolRenderTheme, context?: LooseRenderContext) =>
						renderWriteResult(result, options, t, context, config, TUI_MEASURE),
				};
			default:
				return base;
		}
	});

	registerEditorChrome(pi, config.editor, {
		requestFooterRender,
		getFooterInput: buildFooterInput,
		getFooterConfig: () => config.footer,
	});
	registerUserMessageStyling(pi, config.userMessage);

	pi.on("session_start", async (_event, ctx) => {
		reloadConfig();
		liveSpeed = extractLatestResponseSpeed(ctx.sessionManager.getBranch());
		streamStartedAt = null;
		streamChars = 0;
		attachFooter(ctx);
		syncTheme(ctx, {
			enabled: config.appearance.enabled,
			darkTheme: config.appearance.darkTheme,
			lightTheme: config.appearance.lightTheme,
		});
	});

	pi.on("before_agent_start", async (_event, ctx) => {
		syncTheme(ctx, {
			enabled: config.appearance.enabled,
			darkTheme: config.appearance.darkTheme,
			lightTheme: config.appearance.lightTheme,
		});
	});

	pi.on("session_shutdown", async () => {
		disposed = true;
		activeTui = null;
		lastRefreshCtx = null;
		gitRefreshPending = false;
	});

	pi.on("model_select", async () => {
		requestFooterRender();
	});

	pi.on("thinking_level_select", async () => {
		requestFooterRender();
	});

	pi.on("message_start", async (event) => {
		const message = (event as LiveEvent).message;
		if (message?.role !== "assistant") return;
		streamStartedAt = Date.now();
		streamChars = 0;
	});

	pi.on("message_update", async (event) => {
		const typed = event as LiveEvent;
		const message = typed.message;
		if (message?.role !== "assistant") return;
		if (streamStartedAt === null) streamStartedAt = Date.now();
		const delta = typed.assistantMessageEvent?.delta;
		if (typeof delta === "string") streamChars += delta.length;
		const elapsedMs = Date.now() - streamStartedAt;
		if (elapsedMs < 100) return;
		const usage = finiteNonNegative(message?.usage?.output) || finiteNonNegative(typed.usage?.output);
		const tokens = usage > 0 ? usage : streamChars > 0 ? Math.max(1, streamChars / 4) : 0;
		if (tokens > 0) {
			liveSpeed = (tokens / elapsedMs) * 1000;
			requestFooterRender();
		}
	});

	pi.on("message_end", async (event) => {
		const message = (event as LiveEvent).message;
		if (message?.role === "assistant") {
			const elapsedMs = streamStartedAt !== null ? Date.now() - streamStartedAt : 0;
			const speed =
				computeResponseSpeed(message.usage, message.durationMs) ??
				(elapsedMs > 0 ? computeResponseSpeed(message.usage, elapsedMs) : null);
			if (speed !== null) liveSpeed = speed;
			streamStartedAt = null;
			streamChars = 0;
		}
		requestFooterRender();
	});

	pi.on("session_compact", async () => {
		requestFooterRender();
	});

	pi.on("agent_settled", async (_event, ctx) => {
		requestFooterRender();
		void refreshGitStats(ctx);
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		if (FILE_MUTATING_TOOLS.has(event.toolName)) {
			void refreshGitStats(ctx);
		}
	});
}
