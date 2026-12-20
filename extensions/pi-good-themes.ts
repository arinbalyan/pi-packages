import { homedir } from "node:os";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import {
	diffFromEdits,
	diffFromWriteContent,
	extractEditBlocks,
	formatDiffStats,
	parseDiff,
	renderDiffLines,
	shortenDisplayPath,
	utf8ByteLength,
	type DiffLine,
	type DiffThemeStyler,
} from "../src/diff.ts";
import {
	extractSessionTotals,
	layoutFooter,
	normalizeExtensionStatuses,
	parseGitNumstat,
	type GitDiffStats,
	type TextMeasure,
} from "../src/footer.ts";

const TUI_MEASURE: TextMeasure = {
	visibleWidth,
	truncateToWidth,
};

const DIFF_COLLAPSED_MAX_LINES = 16;
const DIFF_EXPANDED_MAX_LINES = 200;
const GIT_DIFF_TIMEOUT_MS = 3000;
const FILE_MUTATING_TOOLS = new Set(["edit", "write", "bash", "powershell"]);

interface LooseToolContentBlock {
	type?: unknown;
	text?: unknown;
}

interface LooseToolResult {
	content?: LooseToolContentBlock[];
	details?: {
		diff?: unknown;
		firstChangedLine?: unknown;
	};
	isError?: unknown;
}

interface LooseRenderOptions {
	expanded?: boolean;
	isPartial?: boolean;
	isError?: boolean;
}

interface LooseRenderContext {
	args?: unknown;
	cwd?: string;
	isError?: boolean;
	expanded?: boolean;
	isPartial?: boolean;
	keyHint?: (keybinding: string, description: string) => string;
}

interface LooseTheme extends DiffThemeStyler {
	fg(token: string, text: string): string;
	bg(token: string, text: string): string;
	bold(text: string): string;
}

function createLineComponent(renderLines: (width: number) => string[]) {
	return {
		render(width: number): string[] {
			const safeWidth = Math.max(1, Math.floor(width));
			return renderLines(safeWidth).map((line) => truncateToWidth(line, safeWidth));
		},
		invalidate() {},
	};
}

function extractTextFromResult(result: LooseToolResult | undefined): string {
	if (!result || !Array.isArray(result.content)) return "";
	const parts: string[] = [];
	for (const block of result.content) {
		if (block && block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
			parts.push(block.text);
		}
	}
	return parts.join("\n").trim();
}

function formatByteSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function expandHintText(context: LooseRenderContext | undefined): string {
	if (typeof context?.keyHint === "function") {
		const hint = context.keyHint("app.tools.expand", "to expand");
		if (hint) return hint;
	}
	return "ctrl+o to expand";
}

function renderEditCall(args: unknown, theme: LooseTheme, context: LooseRenderContext | undefined) {
	const input = (args ?? {}) as { path?: unknown; edits?: unknown; oldText?: unknown; newText?: unknown };
	const rawPath = typeof input.path === "string" ? input.path : "";
	const displayPath = shortenDisplayPath(rawPath, context?.cwd, homedir());
	const editCount = Array.isArray(input.edits)
		? input.edits.length
		: typeof input.oldText === "string" || typeof input.newText === "string"
			? 1
			: 0;

	return createLineComponent(() => {
		const label = theme.fg("toolTitle", theme.bold("edit"));
		const pathText = theme.fg("accent", displayPath);
		const meta = editCount > 1 ? theme.fg("dim", ` (${editCount} edits)`) : "";
		return [`${label} ${pathText}${meta}`];
	});
}

function renderEditResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: LooseTheme,
	context: LooseRenderContext | undefined,
) {
	const isPartial = Boolean(options?.isPartial ?? context?.isPartial);
	const expanded = Boolean(options?.expanded ?? context?.expanded);
	const isError = Boolean(options?.isError ?? context?.isError ?? result?.isError);

	return createLineComponent((width) => {
		if (isPartial) {
			return [theme.fg("warning", "editing…")];
		}

		if (isError) {
			const errorText = extractTextFromResult(result) || "edit failed";
			const rawLines = errorText.split(/\r?\n/);
			const limit = expanded ? rawLines.length : Math.min(rawLines.length, 4);
			const out = [
				`${theme.fg("error", theme.bold("error"))} ${theme.fg("error", rawLines[0] ?? "edit failed")}`,
				...rawLines.slice(1, limit).map((line) => theme.fg("muted", `  ${line}`)),
			];
			if (rawLines.length > limit) {
				out.push(theme.fg("dim", `  … ${rawLines.length - limit} more lines (${expandHintText(context)})`));
			}
			return out;
		}

		const details = result?.details;
		let diffLines: DiffLine[] = [];
		if (typeof details?.diff === "string" && details.diff.trim().length > 0) {
			diffLines = parseDiff(details.diff);
		} else {
			diffLines = diffFromEdits(extractEditBlocks(context?.args));
		}

		if (diffLines.length === 0) {
			const fallback = extractTextFromResult(result) || "applied";
			return [theme.fg("success", fallback.split(/\r?\n/)[0])];
		}

		const maxLines = expanded ? DIFF_EXPANDED_MAX_LINES : DIFF_COLLAPSED_MAX_LINES;
		const rendered = renderDiffLines(diffLines, theme, width, { maxLines }, TUI_MEASURE);
		const firstLine = typeof details?.firstChangedLine === "number" ? details.firstChangedLine : undefined;

		const headerParts = [formatDiffStats(rendered.stats, theme)];
		if (firstLine !== undefined) {
			headerParts.push(theme.fg("dim", `L${firstLine}`));
		}

		const out = [headerParts.join("  "), ...rendered.lines];
		if (rendered.hiddenCount > 0) {
			const suffix = expanded ? " (truncated)" : ` (${expandHintText(context)})`;
			out.push(theme.fg("dim", `… ${rendered.hiddenCount} more diff lines${suffix}`));
		}
		return out;
	});
}

function renderWriteCall(args: unknown, theme: LooseTheme, context: LooseRenderContext | undefined) {
	const input = (args ?? {}) as { path?: unknown; content?: unknown };
	const rawPath = typeof input.path === "string" ? input.path : "";
	const displayPath = shortenDisplayPath(rawPath, context?.cwd, homedir());
	const content = typeof input.content === "string" ? input.content : "";
	const bytes = content ? utf8ByteLength(content) : 0;

	return createLineComponent(() => {
		const label = theme.fg("toolTitle", theme.bold("write"));
		const pathText = theme.fg("accent", displayPath);
		const sizeMeta = bytes > 0 ? theme.fg("dim", ` (${formatByteSize(bytes)})`) : "";
		return [`${label} ${pathText}${sizeMeta}`];
	});
}

function renderWriteResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: LooseTheme,
	context: LooseRenderContext | undefined,
) {
	const isPartial = Boolean(options?.isPartial ?? context?.isPartial);
	const expanded = Boolean(options?.expanded ?? context?.expanded);
	const isError = Boolean(options?.isError ?? context?.isError ?? result?.isError);

	return createLineComponent((width) => {
		if (isPartial) {
			return [theme.fg("warning", "writing…")];
		}

		if (isError) {
			const errorText = extractTextFromResult(result) || "write failed";
			const rawLines = errorText.split(/\r?\n/);
			const limit = expanded ? rawLines.length : Math.min(rawLines.length, 4);
			const out = [
				`${theme.fg("error", theme.bold("error"))} ${theme.fg("error", rawLines[0] ?? "write failed")}`,
				...rawLines.slice(1, limit).map((line) => theme.fg("muted", `  ${line}`)),
			];
			if (rawLines.length > limit) {
				out.push(theme.fg("dim", `  … ${rawLines.length - limit} more lines (${expandHintText(context)})`));
			}
			return out;
		}

		const args = (context?.args ?? {}) as { content?: unknown };
		const content = typeof args.content === "string" ? args.content : "";
		const diffLines = content ? diffFromWriteContent(content) : [];
		const resultText = extractTextFromResult(result);

		if (diffLines.length === 0) {
			return [theme.fg("success", resultText.split(/\r?\n/)[0] || "written")];
		}

		const maxLines = expanded ? DIFF_EXPANDED_MAX_LINES : DIFF_COLLAPSED_MAX_LINES;
		const rendered = renderDiffLines(diffLines, theme, width, { maxLines }, TUI_MEASURE);
		const headerParts = [formatDiffStats(rendered.stats, theme)];
		headerParts.push(theme.fg("dim", formatByteSize(utf8ByteLength(content))));

		const out = [headerParts.join("  "), ...rendered.lines];
		if (rendered.hiddenCount > 0) {
			const suffix = expanded ? " (truncated)" : ` (${expandHintText(context)})`;
			out.push(theme.fg("dim", `… ${rendered.hiddenCount} more lines${suffix}`));
		}
		return out;
	});
}

export default function piGoodThemes(pi: ExtensionAPI): void {
	let disposed = false;
	let activeTui: { requestRender(): void } | null = null;
	let gitStats: GitDiffStats | null = null;
	let gitStatsCwd = "";
	let gitRefreshInFlight = false;
	let gitRefreshPending = false;
	let lastRefreshCtx: ExtensionContext | null = null;

	const home = homedir();

	function requestFooterRender(): void {
		if (!disposed) activeTui?.requestRender();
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
				// Handle unborn repositories (no HEAD commit yet) without crashing in non-git dirs.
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
			const unsubBranch = footerData.onBranchChange(() => {
				void refreshGitStats(ctx);
				tui.requestRender();
			});

			return {
				dispose() {
					unsubBranch();
					if (activeTui === tui) activeTui = null;
				},
				invalidate() {},
				render(width: number): string[] {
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
					const statuses = normalizeExtensionStatuses(footerData.getExtensionStatuses());

					return layoutFooter(
						{
							cwd: ctx.cwd,
							home,
							gitBranch: footerData.getGitBranch(),
							gitStats: gitStatsCwd === ctx.cwd ? gitStats : null,
							provider: ctx.model?.provider ?? null,
							modelId: ctx.model?.id ?? null,
							thinkingLevel,
							totals,
							contextTokens,
							contextWindow,
							contextPercent,
							autoCompactEnabled,
							statuses,
						},
						theme,
						width,
						TUI_MEASURE,
					);
				},
			};
		});

		void refreshGitStats(ctx);
	}

	// Amp-style theme-aware diff rendering for built-in edit & write tools.
	// Preserves all existing tool execution and any unoverridden renderer slots.
	pi.registerToolRenderer((toolName, next) => {
		if (toolName !== "edit" && toolName !== "write") return next();
		const base = next();

		if (toolName === "edit") {
			return {
				...base,
				renderCall: (args: unknown, theme: LooseTheme, context?: LooseRenderContext) =>
					renderEditCall(args, theme, context),
				renderResult: (
					result: LooseToolResult,
					options: LooseRenderOptions,
					theme: LooseTheme,
					context?: LooseRenderContext,
				) => renderEditResult(result, options, theme, context),
			};
		}

		return {
			...base,
			renderCall: (args: unknown, theme: LooseTheme, context?: LooseRenderContext) =>
				renderWriteCall(args, theme, context),
			renderResult: (
				result: LooseToolResult,
				options: LooseRenderOptions,
				theme: LooseTheme,
				context?: LooseRenderContext,
			) => renderWriteResult(result, options, theme, context),
		};
	});

	pi.on("session_start", async (_event, ctx) => {
		attachFooter(ctx);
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

	pi.on("message_end", async () => {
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
