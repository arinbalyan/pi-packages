import { homedir } from "node:os";
import type { ToolDisplayConfig } from "./config.ts";

export interface RenderTheme {
	fg(color: string, text: string): string;
	bold(text: string): string;
}

interface TextLikeContent {
	type: string;
	text?: string;
}

interface ToolResultLike {
	content?: unknown;
}

/**
 * Structural subset of pi's ToolRenderContext used by the renderers.
 *
 * The real context is not part of pi's public type surface, so describe only
 * the fields read here. Every field stays loose so this interface remains a
 * supertype of the real one under strict function types.
 */
export interface ToolRenderContext {
	args: unknown;
	state: unknown;
	lastComponent?: unknown;
	executionStarted: boolean;
	isPartial: boolean;
	isError: boolean;
	invalidate: () => void;
}

export function extractTextOutput(result: ToolResultLike): string {
	const rawBlocks = Array.isArray(result.content) ? result.content : [];
	const texts: string[] = [];
	for (const block of rawBlocks) {
		if (
			typeof block === "object" &&
			block !== null &&
			"type" in block &&
			(block as TextLikeContent).type === "text" &&
			typeof (block as TextLikeContent).text === "string"
		) {
			texts.push((block as TextLikeContent).text ?? "");
		}
	}
	return texts.join("\n");
}

/** Collapse the home directory prefix of a path to `~`. */
export function shortenPath(inputPath: string | undefined): string {
	if (!inputPath) {
		return "";
	}
	const home = homedir();
	if (home && inputPath.startsWith(home)) {
		return `~${inputPath.slice(home.length)}`;
	}
	return inputPath;
}

/**
 * Count the lines in a block of text for display headers.
 *
 * A single trailing newline is the terminator of the final line, not an extra
 * empty line: `"a\\nb"` and `"a\\nb\\n"` both count as 2. Empty text is 0.
 */
export function countLines(text: string): number {
	if (!text) {
		return 0;
	}
	const normalised = text.replace(/\r\n?/g, "\n");
	const withoutTrailingNewline = normalised.endsWith("\n") ? normalised.slice(0, -1) : normalised;
	return withoutTrailingNewline.split("\n").length;
}

/** Split text into lines, normalising CRLF and expanding tabs to `tabWidth` spaces. */
export function splitLines(text: string, tabWidth = 4): string[] {
	if (!text) {
		return [];
	}
	const pad = " ".repeat(Math.max(1, tabWidth));
	return text
		.replace(/\r/g, "")
		.split("\n")
		.map((line) => line.replace(/\t/g, pad));
}

export function previewLines(
	lines: string[],
	maxLines: number,
): { shown: string[]; remaining: number } {
	const limit = Math.max(0, maxLines);
	const shown = lines.slice(0, limit);
	const remaining = Math.max(0, lines.length - shown.length);
	return { shown, remaining };
}

export function getExpandedPreviewLineLimit(
	lines: string[],
	config: Pick<ToolDisplayConfig, "expandedPreviewMaxLines">,
): number {
	const max = config.expandedPreviewMaxLines;
	if (max <= 0) {
		return lines.length;
	}
	return Math.min(max, lines.length);
}

export function collapseForPreview(
	lines: string[],
	expanded: boolean,
	config: Pick<ToolDisplayConfig, "previewLines" | "expandedPreviewMaxLines">,
): { shown: string[]; remaining: number } {
	const limit = expanded ? getExpandedPreviewLineLimit(lines, config) : config.previewLines;
	return previewLines(lines, limit);
}

/**
 * Build the muted `… (N more lines)` hint for a collapsed preview.
 *
 * `opts.total` appends `, <N> total`, and `opts.expandHint` appends a
 * pre-rendered keybinding hint provided by the renderer layer so this module
 * stays free of pi imports.
 */
export function moreHint(
	remaining: number,
	theme: RenderTheme,
	opts: { total?: number; expandHint?: string } = {},
): string {
	if (remaining <= 0) {
		return "";
	}
	let inner = `${remaining} more line${remaining === 1 ? "" : "s"}`;
	if (typeof opts.total === "number") {
		inner += `, ${opts.total} total`;
	}
	if (opts.expandHint) {
		return `${theme.fg("muted", `… (${inner},`)} ${opts.expandHint}${theme.fg("muted", ")")}`;
	}
	return theme.fg("muted", `… (${inner})`);
}

/**
 * Format the `:from-to` range suffix for a read header. `offset` is
 * 1-indexed (default 1) and the end is inclusive (`from + limit - 1`).
 */
export function formatReadRange(offset: number | undefined, limit: number | undefined): string {
	if (typeof offset !== "number" && typeof limit !== "number") {
		return "";
	}
	const from = typeof offset === "number" ? offset : 1;
	if (typeof limit === "number") {
		return `:${from}-${from + limit - 1}`;
	}
	return `:${from}`;
}

export const TOOL_VERBS: Record<string, string> = {
	read: "read",
	grep: "grep",
	find: "find",
	ls: "ls",
	bash: "$",
	edit: "edit",
	write: "write",
};

export function verbFor(toolName: string): string {
	return TOOL_VERBS[toolName] ?? toolName;
}

export function buildHeaderLine(
	verb: string,
	primary: string,
	suffixMuted: string,
	theme: RenderTheme,
): string {
	const verbPart = theme.fg("toolTitle", theme.bold(verb));
	const primaryPart = primary ? ` ${theme.fg("accent", primary)}` : "";
	const suffixPart = suffixMuted ? theme.fg("muted", suffixMuted) : "";
	return `${verbPart}${primaryPart}${suffixPart}`;
}

const DEFAULT_MAX_BYTES = 50 * 1024;
const DEFAULT_MAX_LINES = 2000;

/** Format a byte count like pi: `NB` / `N.NKB` / `N.NMB`. */
export function formatSize(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes}B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)}KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

interface TruncatableDetails {
	truncation?: {
		truncated?: boolean;
		truncatedBy?: "lines" | "bytes" | null;
		totalLines?: number;
		outputLines?: number;
		firstLineExceedsLimit?: boolean;
		maxLines?: number;
		maxBytes?: number;
	};
	matchLimitReached?: number;
	resultLimitReached?: number;
	entryLimitReached?: number;
	linesTruncated?: boolean;
}

export type TruncatableKind = "read" | "ls" | "grep" | "find";

export function truncationHint(
	kind: TruncatableKind,
	details: TruncatableDetails | undefined | null,
	theme: RenderTheme,
): string {
	if (!details) {
		return "";
	}
	const t = details.truncation;
	const byteLimit = (): string => `${formatSize(t?.maxBytes ?? DEFAULT_MAX_BYTES)} limit`;
	let message = "";

	if (kind === "read") {
		if (t?.truncated) {
			if (t.firstLineExceedsLimit) {
				message = `[First line exceeds ${formatSize(t.maxBytes ?? DEFAULT_MAX_BYTES)} limit]`;
			} else if (t.truncatedBy === "lines") {
				message = `[Truncated: showing ${t.outputLines} of ${t.totalLines} lines (${t.maxLines ?? DEFAULT_MAX_LINES} line limit)]`;
			} else {
				message = `[Truncated: ${t.outputLines} lines shown (${byteLimit()})]`;
			}
		}
	} else {
		const warnings: string[] = [];
		if (kind === "ls" && typeof details.entryLimitReached === "number") {
			warnings.push(`${details.entryLimitReached} entries limit`);
		}
		if (kind === "grep" && typeof details.matchLimitReached === "number") {
			warnings.push(`${details.matchLimitReached} matches limit`);
		}
		if (kind === "find" && typeof details.resultLimitReached === "number") {
			warnings.push(`${details.resultLimitReached} results limit`);
		}
		if (t?.truncated) {
			warnings.push(byteLimit());
		}
		if (kind === "grep" && details.linesTruncated) {
			warnings.push("some lines truncated");
		}
		if (warnings.length > 0) {
			message = `[Truncated: ${warnings.join(", ")}]`;
		}
	}

	return message ? theme.fg("warning", message) : "";
}

interface BashTruncatableDetails {
	truncation?: TruncatableDetails["truncation"];
	fullOutputPath?: string;
}

export function bashTruncationHint(
	details: BashTruncatableDetails | undefined | null,
	theme: RenderTheme,
): string {
	const t = details?.truncation;
	const fullOutputPath = details?.fullOutputPath;
	if (!t?.truncated && !fullOutputPath) {
		return "";
	}
	const warnings: string[] = [];
	if (fullOutputPath) {
		warnings.push(`Full output: ${shortenPath(fullOutputPath)}`);
	}
	if (t?.truncated) {
		warnings.push(
			t.truncatedBy === "lines"
				? `Truncated: showing ${t.outputLines} of ${t.totalLines} lines`
				: `Truncated: ${t.outputLines} lines shown (${formatSize(t.maxBytes ?? DEFAULT_MAX_BYTES)} limit)`,
		);
	}
	return theme.fg("warning", `[${warnings.join(". ")}]`);
}

export function statusIcon(isError: boolean): string {
	return isError ? "✗" : "✓";
}

export function statusColor(isError: boolean): "error" | "success" {
	return isError ? "error" : "success";
}

export const BASH_SPINNER_FRAMES = [
	"⠋",
	"⠙",
	"⠹",
	"⠸",
	"⠼",
	"⠴",
	"⠦",
	"⠧",
	"⠇",
	"⠏",
] as const;

export const BASH_SPINNER_INTERVAL_MS = 80;

/** Property key under which spinner state is stashed on the shared state object. */
const BASH_SPINNER_STATE_KEY = "__piGoodThemesBashSpinner";

export interface BashSpinnerState {
	frameIndex: number;
	startedAt?: number;
	timer?: ReturnType<typeof setInterval>;
}

interface BashSpinnerStateCarrier {
	[BASH_SPINNER_STATE_KEY]?: BashSpinnerState;
}

function toStateCarrier(value: unknown): BashSpinnerStateCarrier | undefined {
	if (!value || typeof value !== "object") {
		return undefined;
	}
	return value as BashSpinnerStateCarrier;
}

export function getOrCreateSpinnerState(value: unknown): BashSpinnerState | undefined {
	const carrier = toStateCarrier(value);
	if (!carrier) {
		return undefined;
	}
	const existing = carrier[BASH_SPINNER_STATE_KEY];
	if (existing) {
		return existing;
	}
	const created: BashSpinnerState = { frameIndex: 0 };
	carrier[BASH_SPINNER_STATE_KEY] = created;
	return created;
}

export function stopSpinner(state: BashSpinnerState | undefined): void {
	if (!state) {
		return;
	}
	if (state.timer) {
		clearInterval(state.timer);
		state.timer = undefined;
	}
	state.frameIndex = 0;
	state.startedAt = undefined;
}

export function formatElapsed(elapsedMs: number): string {
	const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
	if (totalSeconds < 60) {
		return `${totalSeconds}s`;
	}
	const totalMinutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	if (totalMinutes < 60) {
		return `${totalMinutes}m ${seconds}s`;
	}
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return `${hours}h ${minutes}m`;
}

