import { homedir } from "node:os";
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
} from "./diff.ts";
import type { PiGoodThemesConfig, ToolDisplayConfig } from "./config.ts";
import { DEFAULT_MEASURE, type TextMeasure } from "./footer.ts";
import {
	bashTruncationHint,
	buildHeaderLine,
	collapseForPreview,
	countLines,
	extractTextOutput,
	formatElapsed,
	formatReadRange,
	formatSize,
	getOrCreateSpinnerState,
	moreHint,
	shortenPath,
	splitLines,
	statusColor,
	statusIcon,
	stopSpinner,
	truncationHint,
	BASH_SPINNER_FRAMES,
	BASH_SPINNER_INTERVAL_MS,
	type ToolRenderContext,
	verbFor,
} from "./tool-display.ts";

export interface ToolRenderTheme extends DiffThemeStyler {
	fg(token: string, text: string): string;
	bg(token: string, text: string): string;
	bold(text: string): string;
}

export interface LooseToolContentBlock {
	type?: unknown;
	text?: unknown;
}

export interface LooseToolResult {
	content?: LooseToolContentBlock[];
	details?: {
		diff?: unknown;
		firstChangedLine?: unknown;
		truncation?: unknown;
		fullOutputPath?: unknown;
		matchLimitReached?: unknown;
		resultLimitReached?: unknown;
		entryLimitReached?: unknown;
		linesTruncated?: unknown;
	};
	isError?: unknown;
}

export interface LooseRenderOptions {
	expanded?: boolean;
	isPartial?: boolean;
	isError?: boolean;
}

export interface LooseRenderContext extends ToolRenderContext {
	cwd?: string;
	expanded?: boolean;
	keyHint?: (keybinding: string, description: string) => string;
}

export interface RendererComponent {
	render(width: number): string[];
	invalidate(): void;
}

export function createLineComponent(renderLines: (width: number) => string[]): RendererComponent {
	let cache: { width: number; lines: string[] } | undefined;
	return {
		render(width: number): string[] {
			const safeWidth = Math.max(0, Math.floor(width));
			if (cache && cache.width === safeWidth) return cache.lines;
			const lines = renderLines(safeWidth);
			cache = { width: safeWidth, lines };
			return lines;
		},
		invalidate() {
			cache = undefined;
		},
	};
}

function expandHint(context: LooseRenderContext | undefined): string {
	if (typeof context?.keyHint === "function") {
		const hint = context.keyHint("app.tools.expand", "to expand");
		if (hint) return hint;
	}
	return "ctrl+o to expand";
}

function resultErrorText(result: LooseToolResult | undefined): string {
	return extractTextOutput(result ?? {}).trim();
}

function renderErrorBlock(
	fallback: string,
	result: LooseToolResult,
	expanded: boolean,
	context: LooseRenderContext | undefined,
	theme: ToolRenderTheme,
): string[] {
	const errorText = resultErrorText(result) || fallback;
	const rawLines = errorText.split(/\r?\n/);
	const limit = expanded ? rawLines.length : Math.min(rawLines.length, 4);
	const out = [
		`${theme.fg("error", theme.bold("error"))} ${theme.fg("error", rawLines[0] ?? fallback)}`,
		...rawLines.slice(1, limit).map((line) => theme.fg("muted", `  ${line}`)),
	];
	if (rawLines.length > limit) {
		out.push(theme.fg("dim", `  … ${rawLines.length - limit} more lines (${expandHint(context)})`));
	}
	return out;
}

// ---------------------------------------------------------------------------
// read / grep / find / ls
// ---------------------------------------------------------------------------

interface ReadArgs {
	path?: unknown;
	offset?: unknown;
	limit?: unknown;
}

export function renderReadCall(args: unknown, theme: ToolRenderTheme): RendererComponent {
	const input = (args ?? {}) as ReadArgs;
	const path = shortenPath(typeof input.path === "string" ? input.path : "");
	const range = formatReadRange(
		typeof input.offset === "number" ? input.offset : undefined,
		typeof input.limit === "number" ? input.limit : undefined,
	);
	const header = buildHeaderLine(verbFor("read"), path, "", theme);
	return createLineComponent(() => [range ? `${header}${theme.fg("warning", range)}` : header]);
}

function buildPreviewResult(
	verb: string,
	output: string,
	expanded: boolean,
	theme: ToolRenderTheme,
	toolConfig: ToolDisplayConfig,
	truncation: string,
	hint: string,
): string[] {
	const lines = splitLines(output, 4);
	const { shown, remaining } = collapseForPreview(lines, expanded, toolConfig);
	const parts: string[] = [];
	if (shown.length > 0) {
		parts.push(theme.fg("toolOutput", shown.join("\n")));
	}
	const more = moreHint(remaining, theme, { expandHint: hint });
	if (more) parts.push(more);
	if (truncation) parts.push(truncation);
	if (parts.length === 0) parts.push(theme.fg("muted", `${verb}: no output`));
	return parts.join("\n").split("\n");
}

function renderPreviewResult(
	verb: string,
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	toolConfig: ToolDisplayConfig,
	truncation: string,
): RendererComponent {
	const expanded = Boolean(options?.expanded ?? context?.expanded);
	return createLineComponent(() =>
		buildPreviewResult(
			verb,
			extractTextOutput(result),
			expanded,
			theme,
			toolConfig,
			truncation,
			expandHint(context),
		),
	);
}

function truncationFor(
	kind: "read" | "grep" | "find" | "ls",
	result: LooseToolResult,
	theme: ToolRenderTheme,
): string {
	const details = result.details;
	if (!details) return "";
	return truncationHint(kind, details as never, theme);
}

export function renderReadResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	toolConfig: ToolDisplayConfig,
): RendererComponent {
	return renderPreviewResult(
		"read",
		result,
		options,
		theme,
		context,
		toolConfig,
		truncationFor("read", result, theme),
	);
}

export function renderGrepCall(args: unknown, theme: ToolRenderTheme): RendererComponent {
	const input = (args ?? {}) as { pattern?: unknown; path?: unknown; glob?: unknown; limit?: unknown };
	const pattern = typeof input.pattern === "string" ? input.pattern : "";
	const scope = shortenPath(typeof input.path === "string" ? input.path : "") || ".";
	let suffix = ` in ${scope}`;
	if (typeof input.glob === "string" && input.glob) suffix += ` (${input.glob})`;
	if (typeof input.limit === "number") suffix += ` limit ${input.limit}`;
	const header = buildHeaderLine(verbFor("grep"), `/${pattern}/`, suffix, theme);
	return createLineComponent(() => [header]);
}

export function renderGrepResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	toolConfig: ToolDisplayConfig,
): RendererComponent {
	return renderPreviewResult(
		"grep",
		result,
		options,
		theme,
		context,
		toolConfig,
		truncationFor("grep", result, theme),
	);
}

export function renderFindCall(args: unknown, theme: ToolRenderTheme): RendererComponent {
	const input = (args ?? {}) as { pattern?: unknown; path?: unknown; limit?: unknown };
	const scope = shortenPath(typeof input.path === "string" ? input.path : "") || ".";
	let suffix = ` in ${scope}`;
	if (typeof input.limit === "number") suffix += ` (limit ${input.limit})`;
	const pattern = typeof input.pattern === "string" ? input.pattern : "";
	return createLineComponent(() => [buildHeaderLine(verbFor("find"), pattern, suffix, theme)]);
}

export function renderFindResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	toolConfig: ToolDisplayConfig,
): RendererComponent {
	return renderPreviewResult(
		"find",
		result,
		options,
		theme,
		context,
		toolConfig,
		truncationFor("find", result, theme),
	);
}

export function renderLsCall(args: unknown, theme: ToolRenderTheme): RendererComponent {
	const input = (args ?? {}) as { path?: unknown; limit?: unknown };
	const scope = shortenPath(typeof input.path === "string" ? input.path : "") || ".";
	const suffix = typeof input.limit === "number" ? ` (limit ${input.limit})` : "";
	return createLineComponent(() => [buildHeaderLine(verbFor("ls"), scope, suffix, theme)]);
}

export function renderLsResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	toolConfig: ToolDisplayConfig,
): RendererComponent {
	return renderPreviewResult(
		"ls",
		result,
		options,
		theme,
		context,
		toolConfig,
		truncationFor("ls", result, theme),
	);
}

// ---------------------------------------------------------------------------
// bash
// ---------------------------------------------------------------------------

function wrapBashLine(line: string, width: number): string[] {
	if (!line) return [""];
	const maxWidth = Math.max(1, Math.floor(width));
	const chars = Array.from(line);
	if (chars.length <= maxWidth) return [line];
	const wrapped: string[] = [];
	for (let i = 0; i < chars.length; i += maxWidth) {
		wrapped.push(chars.slice(i, i + maxWidth).join(""));
	}
	return wrapped;
}

function buildBashCallLines(
	command: string,
	timeout: number | undefined,
	theme: ToolRenderTheme,
	spinnerFrame: string | undefined,
	elapsedMs: number | undefined,
	width: number,
): string[] {
	const trimmed = command.replace(/\r\n?/g, "\n").trim();
	const sourceLines = trimmed ? trimmed.split("\n") : ["..."];
	const spinnerPrefix = spinnerFrame ? theme.fg("warning", `${spinnerFrame} `) : "";
	const prompt = `${spinnerPrefix}${theme.fg("toolTitle", theme.bold("$"))} `;
	const indent = "  ";
	const promptWidth = DEFAULT_MEASURE.visibleWidth(prompt);
	const firstAvailable = Math.max(1, width - promptWidth);
	const continuationAvailable = Math.max(1, width - indent.length);
	const lines: string[] = [];
	sourceLines.forEach((sourceLine, lineIndex) => {
		const expanded = sourceLine.replace(/\t/g, "    ");
		const available = lineIndex === 0 ? firstAvailable : continuationAvailable;
		const chunks = wrapBashLine(expanded, available);
		chunks.forEach((chunk, chunkIndex) => {
			const prefix = lineIndex === 0 && chunkIndex === 0 ? prompt : indent;
			lines.push(`${prefix}${theme.fg("accent", chunk)}`);
		});
	});
	const timeoutSuffix = typeof timeout === "number" ? theme.fg("muted", ` (timeout ${timeout}s)`) : "";
	const elapsedSuffix =
		spinnerFrame && elapsedMs !== undefined ? theme.fg("muted", ` · ${formatElapsed(elapsedMs)}`) : "";
	const suffix = `${timeoutSuffix}${elapsedSuffix}`;
	if (suffix) {
		const last = lines.length - 1;
		if (DEFAULT_MEASURE.visibleWidth(lines[last] + suffix) <= width) {
			lines[last] += suffix;
		} else {
			lines.push(`${indent}${suffix}`);
		}
	}
	return lines;
}

export function renderBashCall(
	args: unknown,
	theme: ToolRenderTheme,
	context: LooseRenderContext,
): RendererComponent {
	const input = (args ?? {}) as { command?: unknown; timeout?: unknown };
	const command = typeof input.command === "string" ? input.command : "";
	const timeout = typeof input.timeout === "number" ? input.timeout : undefined;
	const spinnerState = getOrCreateSpinnerState(context.state);
	const shouldSpin = context.executionStarted && context.isPartial;

	if (shouldSpin && spinnerState) {
		spinnerState.startedAt ??= Date.now();
		if (!spinnerState.timer) {
			spinnerState.timer = setInterval(() => {
				spinnerState.frameIndex = (spinnerState.frameIndex + 1) % BASH_SPINNER_FRAMES.length;
				context.invalidate();
			}, BASH_SPINNER_INTERVAL_MS);
		}
	} else {
		stopSpinner(spinnerState);
	}

	const spinnerFrame = shouldSpin && spinnerState ? BASH_SPINNER_FRAMES[spinnerState.frameIndex] : undefined;
	const elapsedMs =
		shouldSpin && spinnerState?.startedAt !== undefined ? Date.now() - spinnerState.startedAt : undefined;

	return createLineComponent((width) =>
		buildBashCallLines(command, timeout, theme, spinnerFrame, elapsedMs, width),
	);
}

export function renderBashResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext,
	toolConfig: ToolDisplayConfig,
): RendererComponent {
	if (!context.isPartial) {
		stopSpinner(getOrCreateSpinnerState(context.state));
	}

	const isError = Boolean(options?.isError ?? context.isError ?? result.isError);
	const expanded = Boolean(options?.expanded ?? context.expanded);
	const output = extractTextOutput(result);
	const lines = splitLines(output, 4);
	const { shown, remaining } = collapseForPreview(lines, expanded, {
		...toolConfig,
		previewLines: toolConfig.bashPreviewLines,
	});

	const icon = theme.fg(statusColor(isError), statusIcon(isError));
	const parts: string[] = [];
	if (shown.length > 0) {
		parts.push(`${icon} ${theme.fg("toolOutput", shown.join("\n"))}`);
	} else {
		parts.push(`${icon} ${theme.fg("muted", isError ? "command failed" : "no output")}`);
	}
	const hint = moreHint(remaining, theme, { expandHint: expandHint(context) });
	if (hint) parts.push(hint);
	const details =
		result.details && typeof result.details === "object"
			? (result.details as {
					truncation?: {
						truncated?: boolean;
						truncatedBy?: "lines" | "bytes" | null;
						totalLines?: number;
						outputLines?: number;
						maxBytes?: number;
					};
					fullOutputPath?: string;
				})
			: undefined;
	const truncation = bashTruncationHint(details, theme);
	if (truncation) parts.push(truncation);
	return createLineComponent(() => parts.join("\n").split("\n"));
}

// ---------------------------------------------------------------------------
// edit / write
// ---------------------------------------------------------------------------

export interface EditRenderInput {
	result: LooseToolResult;
	options: LooseRenderOptions;
	theme: ToolRenderTheme;
	context: LooseRenderContext | undefined;
	config: PiGoodThemesConfig;
	width: number;
	measure?: TextMeasure;
}

export function collectEditDiffLines(result: LooseToolResult, context: LooseRenderContext | undefined): DiffLine[] {
	const diff = result.details?.diff;
	if (typeof diff === "string" && diff.trim().length > 0) {
		const parsed = parseDiff(diff);
		if (parsed.length > 0) return parsed;
	}
	return diffFromEdits(extractEditBlocks(context?.args));
}

export function buildEditResultLines(input: EditRenderInput): string[] {
	const { result, options, theme, context, config, width } = input;
	const measure = input.measure ?? DEFAULT_MEASURE;
	const isPartial = Boolean(options?.isPartial ?? context?.isPartial);
	const expanded = Boolean(options?.expanded ?? context?.expanded);
	const isError = Boolean(options?.isError ?? context?.isError ?? result.isError);

	if (isPartial) return [theme.fg("warning", "editing…")];
	if (isError) return renderErrorBlock("edit failed", result, expanded, context, theme);

	const diffLines = collectEditDiffLines(result, context);
	if (diffLines.length === 0) {
		const fallback = resultErrorText(result) || "applied";
		return [theme.fg("success", fallback.split(/\r?\n/)[0])];
	}

	const maxLines = expanded ? config.diff.expandedMaxLines : config.diff.maxLines;
	const rendered = renderDiffLines(
		diffLines,
		theme,
		width,
		{
			maxLines: Math.max(1, maxLines),
			tabWidth: config.diff.tabWidth,
			inlineChanges: config.diff.inlineChanges,
			pairChanges: config.diff.pairChanges,
			lineNumbers: config.diff.lineNumbers,
			rowBackgrounds: config.diff.rowBackgrounds,
			gutter: config.diff.gutter,
			fullWidthBackground: config.diff.fullWidthBackground,
			colors: config.diff.colors,
		},
		measure,
	);

	const headerParts: string[] = [];
	if (config.diff.showStats) headerParts.push(formatDiffStats(rendered.stats, theme));
	const firstLine = result.details?.firstChangedLine;
	if (typeof firstLine === "number") headerParts.push(theme.fg("dim", `L${firstLine}`));

	const out: string[] = [];
	if (headerParts.length > 0) out.push(headerParts.join("  "));
	out.push(...rendered.lines);
	if (rendered.hiddenCount > 0) {
		const suffix = expanded ? " (truncated)" : ` (${expandHint(context)})`;
		out.push(theme.fg("dim", `… ${rendered.hiddenCount} more diff lines${suffix}`));
	}
	return out;
}

export function renderEditCall(args: unknown, theme: ToolRenderTheme, context: LooseRenderContext | undefined): RendererComponent {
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

export function renderEditResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	config: PiGoodThemesConfig,
	measure?: TextMeasure,
): RendererComponent {
	return createLineComponent((width) =>
		buildEditResultLines({ result, options, theme, context, config, width, measure }),
	);
}

export function renderWriteCall(args: unknown, theme: ToolRenderTheme, context: LooseRenderContext | undefined): RendererComponent {
	const input = (args ?? {}) as { path?: unknown; content?: unknown };
	const rawPath = typeof input.path === "string" ? input.path : "";
	const displayPath = shortenDisplayPath(rawPath, context?.cwd, homedir());
	const content = typeof input.content === "string" ? input.content : "";
	const bytes = content ? utf8ByteLength(content) : 0;
	return createLineComponent(() => {
		const label = theme.fg("toolTitle", theme.bold("write"));
		const pathText = theme.fg("accent", displayPath);
		const sizeMeta = bytes > 0 ? theme.fg("dim", ` (${formatSize(bytes)})`) : "";
		return [`${label} ${pathText}${sizeMeta}`];
	});
}

export interface WriteRenderInput {
	result: LooseToolResult;
	options: LooseRenderOptions;
	theme: ToolRenderTheme;
	context: LooseRenderContext | undefined;
	config: PiGoodThemesConfig;
	width: number;
	measure?: TextMeasure;
}

export function buildWriteResultLines(input: WriteRenderInput): string[] {
	const { result, options, theme, context, config, width } = input;
	const measure = input.measure ?? DEFAULT_MEASURE;
	const isPartial = Boolean(options?.isPartial ?? context?.isPartial);
	const expanded = Boolean(options?.expanded ?? context?.expanded);
	const isError = Boolean(options?.isError ?? context?.isError ?? result.isError);

	if (isPartial) return [theme.fg("warning", "writing…")];
	if (isError) return renderErrorBlock("write failed", result, expanded, context, theme);

	const args = (context?.args ?? {}) as { content?: unknown };
	const content = typeof args.content === "string" ? args.content : resultErrorText(result);
	const diffLines = content ? diffFromWriteContent(content) : [];
	if (diffLines.length === 0) {
		const fallback = resultErrorText(result).split(/\r?\n/)[0] || "written";
		return [theme.fg("success", fallback)];
	}

	const maxLines = expanded ? config.diff.expandedMaxLines : config.diff.maxLines;
	const rendered = renderDiffLines(
		diffLines,
		theme,
		width,
		{
			maxLines: Math.max(1, maxLines),
			tabWidth: config.diff.tabWidth,
			inlineChanges: config.diff.inlineChanges,
			pairChanges: config.diff.pairChanges,
			lineNumbers: config.diff.lineNumbers,
			rowBackgrounds: config.diff.rowBackgrounds,
			gutter: config.diff.gutter,
			fullWidthBackground: config.diff.fullWidthBackground,
			colors: config.diff.colors,
		},
		measure,
	);

	const headerParts: string[] = [];
	if (config.diff.showStats) headerParts.push(formatDiffStats(rendered.stats, theme));
	headerParts.push(theme.fg("dim", `${formatSize(utf8ByteLength(content))} · ${countLines(content)} lines`));

	const out: string[] = [headerParts.join("  "), ...rendered.lines];
	if (rendered.hiddenCount > 0) {
		const suffix = expanded ? " (truncated)" : ` (${expandHint(context)})`;
		out.push(theme.fg("dim", `… ${rendered.hiddenCount} more lines${suffix}`));
	}
	return out;
}

export function renderWriteResult(
	result: LooseToolResult,
	options: LooseRenderOptions,
	theme: ToolRenderTheme,
	context: LooseRenderContext | undefined,
	config: PiGoodThemesConfig,
	measure?: TextMeasure,
): RendererComponent {
	return createLineComponent((width) =>
		buildWriteResultLines({ result, options, theme, context, config, width, measure }),
	);
}


