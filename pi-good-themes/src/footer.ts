import {
	DEFAULT_FOOTER_CONFIG,
	type FooterColorOverrides,
	type FooterConfig,
	type FooterLayoutPreset,
	type FooterLineToken,
	type FooterSegmentId,
} from "./config.ts";

export interface FooterUsageTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
}

export interface GitDiffStats {
	added: number;
	removed: number;
}

export interface FooterStatusItem {
	key: string;
	text: string;
}

export interface TextMeasure {
	visibleWidth(text: string): number;
	truncateToWidth(text: string, maxWidth: number): string;
}

export interface ThemeStyler {
	fg(token: string, text: string): string;
	bold(text: string): string;
}

export interface FooterRenderInput {
	cwd: string;
	home?: string;
	gitBranch?: string | null;
	gitStats?: GitDiffStats | null;
	speed?: number | null;
	provider?: string | null;
	modelId?: string | null;
	thinkingLevel?: string | null;
	totals: FooterUsageTotals;
	contextTokens?: number | null;
	contextWindow?: number | null;
	contextPercent?: number | null;
	autoCompactEnabled: boolean;
	statuses: FooterStatusItem[];
}

const ANSI_PATTERN = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~])/g;

export const DEFAULT_MEASURE: TextMeasure = {
	visibleWidth(text: string): number {
		return Array.from(text.replace(ANSI_PATTERN, "")).length;
	},
	truncateToWidth(text: string, maxWidth: number): string {
		if (maxWidth <= 0) return "";
		if (DEFAULT_MEASURE.visibleWidth(text) <= maxWidth) return text;
		const plain = text.replace(ANSI_PATTERN, "");
		const chars = Array.from(plain);
		if (maxWidth <= 1) return "…";
		return `${chars.slice(0, maxWidth - 1).join("")}…`;
	},
};

function finiteNonNegative(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function abbreviateHome(cwd: string, home?: string): string {
	if (!cwd) return "";
	if (!home) return cwd;
	const normalizedCwd = cwd.length > 1 && cwd.endsWith("/") ? cwd.slice(0, -1) : cwd;
	const normalizedHome = home.length > 1 && home.endsWith("/") ? home.slice(0, -1) : home;
	if (normalizedCwd === normalizedHome) return "~";
	if (normalizedCwd.startsWith(`${normalizedHome}/`)) return `~${normalizedCwd.slice(normalizedHome.length)}`;
	return cwd;
}

export function formatTokenCount(count: number): string {
	const value = finiteNonNegative(count);
	if (value < 1000) return `${Math.round(value)}`;
	if (value < 10_000) return `${(value / 1000).toFixed(1)}k`;
	if (value < 1_000_000) return `${Math.round(value / 1000)}k`;
	if (value < 10_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
	return `${Math.round(value / 1_000_000)}M`;
}

export function formatCost(cost: number): string {
	const value = finiteNonNegative(cost);
	return value >= 10 ? `$${value.toFixed(2)}` : `$${value.toFixed(3)}`;
}

export function formatTokensPerSecond(speed: number | null | undefined): string {
	if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) return "";
	const value = speed >= 100 ? `${Math.round(speed)}` : speed.toFixed(1);
	return `${value} tok/s`;
}

export function computeCacheHitRate(input: number, cacheRead: number, cacheWrite = 0): number | null {
	const read = finiteNonNegative(cacheRead);
	if (read <= 0) return null;
	const total = finiteNonNegative(input) + read + finiteNonNegative(cacheWrite);
	if (total <= 0) return null;
	return (read / total) * 100;
}

export function parseGitNumstat(stdout: string): GitDiffStats | null {
	if (typeof stdout !== "string") return null;
	const trimmed = stdout.trim();
	if (!trimmed) return { added: 0, removed: 0 };

	let added = 0;
	let removed = 0;
	for (const line of trimmed.split(/\r?\n/)) {
		if (!line) continue;
		const parts = line.split("\t");
		if (parts.length < 3) continue;
		const a = parts[0] === "-" ? 0 : Number.parseInt(parts[0], 10);
		const r = parts[1] === "-" ? 0 : Number.parseInt(parts[1], 10);
		if (Number.isFinite(a) && a > 0) added += a;
		if (Number.isFinite(r) && r > 0) removed += r;
	}
	return { added, removed };
}

interface LooseUsage {
	input?: unknown;
	output?: unknown;
	cacheRead?: unknown;
	cacheWrite?: unknown;
	cost?: { total?: unknown } | null;
}

interface LooseEntry {
	type?: unknown;
	usage?: LooseUsage | null;
	message?: {
		role?: unknown;
		usage?: LooseUsage | null;
		durationMs?: unknown;
	} | null;
}

function addUsage(target: FooterUsageTotals, usage: LooseUsage | null | undefined): void {
	if (!usage || typeof usage !== "object") return;
	target.input += finiteNonNegative(usage.input);
	target.output += finiteNonNegative(usage.output);
	target.cacheRead += finiteNonNegative(usage.cacheRead);
	target.cacheWrite += finiteNonNegative(usage.cacheWrite);
	target.cost += finiteNonNegative(usage.cost?.total);
}

export function extractSessionTotals(entries: unknown): FooterUsageTotals {
	const totals: FooterUsageTotals = {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		cost: 0,
	};
	if (!Array.isArray(entries)) return totals;

	for (const raw of entries as LooseEntry[]) {
		if (!raw || typeof raw !== "object") continue;
		if (raw.type === "usage") {
			addUsage(totals, raw.usage);
			continue;
		}
		if (raw.type === "message" && raw.message && typeof raw.message === "object") {
			if (raw.message.role === "assistant" || raw.message.role === "toolResult") {
				addUsage(totals, raw.message.usage);
			}
		}
	}
	return totals;
}

export function computeResponseSpeed(usage: LooseUsage | null | undefined, durationMs: unknown): number | null {
	const output = finiteNonNegative(usage?.output);
	const ms = typeof durationMs === "number" && Number.isFinite(durationMs) ? durationMs : 0;
	if (output <= 0 || ms <= 0) return null;
	return (output / ms) * 1000;
}

export function extractLatestResponseSpeed(entries: unknown): number | null {
	if (!Array.isArray(entries)) return null;
	let speed: number | null = null;
	for (const raw of entries as LooseEntry[]) {
		if (!raw || typeof raw !== "object") continue;
		if (raw.type !== "message" || !raw.message || typeof raw.message !== "object") continue;
		if (raw.message.role !== "assistant") continue;
		const next = computeResponseSpeed(raw.message.usage, raw.message.durationMs);
		if (next !== null) speed = next;
	}
	return speed;
}

export function thinkingTokenForLevel(level: string | null | undefined): string {
	switch ((level ?? "off").toLowerCase()) {
		case "minimal":
			return "thinkingMinimal";
		case "low":
			return "thinkingLow";
		case "medium":
			return "thinkingMedium";
		case "high":
			return "thinkingHigh";
		case "xhigh":
			return "thinkingXhigh";
		case "max":
			return "thinkingMax";
		default:
			return "thinkingOff";
	}
}

export function contextColorToken(percent: number | null | undefined): string {
	if (typeof percent !== "number" || !Number.isFinite(percent)) return "muted";
	if (percent >= 85) return "error";
	if (percent >= 60) return "warning";
	return "muted";
}

export function renderContextBar(
	percent: number,
	barWidth = 8,
	filledChar = "━",
	emptyChar = "─",
): string {
	const width = Math.max(1, Math.floor(barWidth));
	const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
	const filled = clamped > 0 ? Math.max(1, Math.round((clamped / 100) * width)) : 0;
	const safeFilled = Math.min(width, filled);
	return `${filledChar.repeat(safeFilled)}${emptyChar.repeat(width - safeFilled)}`;
}

export function normalizeExtensionStatuses(
	statuses: ReadonlyMap<string, string> | Iterable<[string, string]> | null | undefined,
): FooterStatusItem[] {
	if (!statuses) return [];
	const items: FooterStatusItem[] = [];
	for (const [key, rawValue] of statuses) {
		if (typeof rawValue !== "string") continue;
		const cleaned = rawValue.replace(/\r?\n/g, " ").trim();
		const plainCheck = cleaned.replace(ANSI_PATTERN, "").trim();
		if (!plainCheck) continue;
		items.push({ key, text: cleaned });
	}
	return items;
}

export function wrapStatusItems(
	items: FooterStatusItem[],
	width: number,
	separator: string,
	measure: TextMeasure = DEFAULT_MEASURE,
): string[] {
	if (items.length === 0 || width <= 0) return [];
	const sepWidth = measure.visibleWidth(separator);
	const lines: string[] = [];
	let current = "";
	let currentWidth = 0;

	for (const item of items) {
		const text = measure.visibleWidth(item.text) > width ? measure.truncateToWidth(item.text, width) : item.text;
		const itemWidth = measure.visibleWidth(text);
		if (!current) {
			current = text;
			currentWidth = itemWidth;
			continue;
		}
		if (currentWidth + sepWidth + itemWidth <= width) {
			current += separator + text;
			currentWidth += sepWidth + itemWidth;
		} else {
			lines.push(current);
			current = text;
			currentWidth = itemWidth;
		}
	}
	if (current) lines.push(current);
	return lines;
}

function joinPair(left: string, right: string, width: number, measure: TextMeasure): string {
	if (!right) return measure.truncateToWidth(left, width);
	if (!left) return measure.truncateToWidth(right, width);
	const leftW = measure.visibleWidth(left);
	const rightW = measure.visibleWidth(right);
	if (leftW + rightW + 2 <= width) {
		return `${left}${" ".repeat(width - leftW - rightW)}${right}`;
	}
	// Keep the right-hand (usually critical) segment visible when possible.
	const rightBudget = Math.min(rightW, Math.max(0, width - 4));
	const clippedRight = measure.truncateToWidth(right, rightBudget);
	const clippedRightW = measure.visibleWidth(clippedRight);
	const leftBudget = Math.max(0, width - clippedRightW - 2);
	if (leftBudget > 1) {
		const clippedLeft = measure.truncateToWidth(left, leftBudget);
		return `${clippedLeft}${" ".repeat(Math.max(0, width - measure.visibleWidth(clippedLeft) - clippedRightW))}${clippedRight}`;
	}
	return measure.truncateToWidth(`${left}  ${right}`, width);
}

interface SegmentContext {
	input: FooterRenderInput;
	theme: ThemeStyler;
	config: FooterConfig;
	measure: TextMeasure;
}

function colorToken(config: FooterConfig, role: keyof FooterColorOverrides, fallback: string): string {
	return config.colors[role] ?? fallback;
}

function modelText(input: FooterRenderInput, theme: ThemeStyler, config: FooterConfig): string {
	const modelId = input.modelId?.trim() || "no-model";
	return theme.fg(colorToken(config, "model", "accent"), modelId);
}

function providerText(input: FooterRenderInput, theme: ThemeStyler, config: FooterConfig): string {
	const provider = input.provider?.trim();
	if (!provider) return "";
	return theme.fg(colorToken(config, "provider", "muted"), `(${provider})`);
}

function thinkingText(input: FooterRenderInput, theme: ThemeStyler, config: FooterConfig): string {
	const thinking = input.thinkingLevel?.trim();
	if (!thinking) return "";
	const token = config.colors.thinking ?? thinkingTokenForLevel(thinking);
	return theme.fg(token, thinking);
}

function branchText(input: FooterRenderInput, theme: ThemeStyler, config: FooterConfig): string {
	const branch = input.gitBranch?.trim();
	if (!branch) return "";
	return `${theme.fg("dim", "(")}${theme.fg(colorToken(config, "branch", "success"), branch)}${theme.fg("dim", ")")}`;
}

function gitDiffText(input: FooterRenderInput, theme: ThemeStyler, config: FooterConfig): string {
	const stats = input.gitStats;
	if (!stats) return "";
	const parts: string[] = [];
	if (stats.added > 0) parts.push(theme.fg(colorToken(config, "gitAdded", "toolDiffAdded"), `+${stats.added}`));
	if (stats.removed > 0) parts.push(theme.fg(colorToken(config, "gitRemoved", "toolDiffRemoved"), `-${stats.removed}`));
	return parts.join(" ");
}

function resolveContextPercent(input: FooterRenderInput): number | null {
	if (typeof input.contextPercent === "number" && Number.isFinite(input.contextPercent)) {
		return input.contextPercent;
	}
	if (
		typeof input.contextTokens === "number" &&
		typeof input.contextWindow === "number" &&
		input.contextWindow > 0
	) {
		return (input.contextTokens / input.contextWindow) * 100;
	}
	return null;
}

function contextColor(input: FooterRenderInput, config: FooterConfig): string {
	return config.colors.context ?? contextColorToken(resolveContextPercent(input));
}

function formatSegment(id: FooterSegmentId, ctx: SegmentContext): string {
	const { input, theme, config, measure } = ctx;
	switch (id) {
		case "cwd": {
			const displayPath = abbreviateHome(input.cwd, input.home);
			return theme.fg(colorToken(config, "cwd", "text"), displayPath);
		}
		case "branch":
			return branchText(input, theme, config);
		case "gitDiff":
			return gitDiffText(input, theme, config);
		case "speed": {
			const text = formatTokensPerSecond(input.speed);
			return text ? theme.fg(colorToken(config, "speed", "muted"), text) : "";
		}
		case "provider":
			return providerText(input, theme, config);
		case "model":
			return modelText(input, theme, config);
		case "thinking":
			return thinkingText(input, theme, config);
		case "tokens":
			return `${theme.fg(colorToken(config, "tokens", "muted"), `↑${formatTokenCount(input.totals.input)}`)} ${theme.fg(colorToken(config, "tokens", "muted"), `↓${formatTokenCount(input.totals.output)}`)}`;
		case "cacheRead":
			return input.totals.cacheRead > 0
				? theme.fg(colorToken(config, "cacheRead", "dim"), `R${formatTokenCount(input.totals.cacheRead)}`)
				: "";
		case "cacheHit": {
			const rate = computeCacheHitRate(input.totals.input, input.totals.cacheRead, input.totals.cacheWrite);
			if (rate === null) return "";
			const fallback = rate >= 70 ? "success" : rate >= 35 ? "muted" : "warning";
			return theme.fg(colorToken(config, "cacheHit", fallback), `CH${rate.toFixed(1)}%`);
		}
		case "cost": {
			const showCost = input.totals.cost > 0 || (input.totals.input === 0 && input.totals.output === 0);
			return showCost ? theme.fg(colorToken(config, "cost", "text"), formatCost(input.totals.cost)) : "";
		}
		case "contextBar": {
			const pct = resolveContextPercent(input);
			if (pct === null || typeof input.contextWindow !== "number" || input.contextWindow <= 0) return "";
			const bar = renderContextBar(
				pct,
				config.contextBar.width,
				config.contextBar.filled,
				config.contextBar.empty,
			);
			return theme.fg(contextColor(input, config), bar);
		}
		case "context": {
			if (typeof input.contextWindow !== "number" || input.contextWindow <= 0) return "";
			const pct = resolveContextPercent(input);
			const pctText = pct !== null ? `${pct.toFixed(1)}%` : "?%";
			return theme.fg(contextColor(input, config), `${pctText}/${formatTokenCount(input.contextWindow)}`);
		}
		case "autoCompact":
			return theme.fg(
				colorToken(config, "autoCompact", "dim"),
				input.autoCompactEnabled ? config.autoCompactLabel : config.manualCompactLabel,
			);
		case "statuses":
			return "";
		default:
			return "";
	}
}

const LAYOUT_PRESETS: Record<FooterLayoutPreset, FooterLineToken[][]> = {
	full: [
		["cwd", "branch", "gitDiff", "spacer", "speed", "provider", "model", "thinking"],
		["tokens", "cacheRead", "cacheHit", "cost", "spacer", "contextBar", "context", "autoCompact"],
		["statuses"],
	],
	compact: [
		["cwd", "branch", "spacer", "speed", "model", "thinking"],
		["tokens", "cost", "spacer", "contextBar", "context", "autoCompact"],
		["statuses"],
	],
	minimal: [
		["cwd", "spacer", "speed", "model"],
		["cost", "context"],
		["statuses"],
	],
};

export function footerLinesForLayout(config: FooterConfig): FooterLineToken[][] {
	if (config.lines && config.lines.length > 0) return config.lines;
	return LAYOUT_PRESETS[config.layout] ?? LAYOUT_PRESETS.full;
}

function separatorFor(ctx: SegmentContext): string {
	const sep = ctx.config.separator;
	if (!sep) return "";
	const token = ctx.config.colors.separator;
	return token ? ctx.theme.fg(token, sep) : sep;
}

function statusSeparatorFor(theme: ThemeStyler, config: FooterConfig): string {
	const sep = config.statusSeparator;
	if (!sep) return "  ";
	return theme.fg(config.colors.separator ?? "dim", sep);
}

interface FooterLineParts {
	left: string;
	right: string;
	hasSpacer: boolean;
}

function footerLineParts(tokens: FooterLineToken[], ctx: SegmentContext): FooterLineParts {
	const { config } = ctx;
	const kept: Array<FooterSegmentId | "spacer"> = [];
	for (const token of tokens) {
		if (token === "spacer") {
			if (!kept.includes("spacer")) kept.push("spacer");
			continue;
		}
		if (config.show[token]) kept.push(token);
	}

	const renderToken = (token: FooterSegmentId): string => formatSegment(token, ctx);
	// Keep the familiar "model • thinking" grouping: only add the dot when a
	// model segment was actually rendered earlier on the same line.
	const renderSequence = (tokens: Array<FooterSegmentId | "spacer">): string => {
		const parts: string[] = [];
		let sawModel = false;
		for (const token of tokens) {
			if (token === "spacer") continue;
			const text = renderToken(token);
			if (token === "model") sawModel = true;
			if (!text) continue;
			if (token === "thinking" && sawModel) {
				parts.push(`${ctx.theme.fg("dim", "•")} ${text}`);
			} else {
				parts.push(text);
			}
		}
		return parts.join(separatorFor(ctx));
	};
	const spacerIndex = kept.indexOf("spacer");
	if (spacerIndex >= 0) {
		return {
			left: renderSequence(kept.slice(0, spacerIndex)),
			right: renderSequence(kept.slice(spacerIndex + 1)),
			hasSpacer: true,
		};
	}
	return { left: renderSequence(kept), right: "", hasSpacer: false };
}

function renderFooterLine(
	tokens: FooterLineToken[],
	ctx: SegmentContext,
	width: number,
): string {
	const { measure } = ctx;
	const parts = footerLineParts(tokens, ctx);
	if (parts.hasSpacer) {
		return joinPair(parts.left, parts.right, width, measure);
	}
	return measure.truncateToWidth(parts.left, width);
}

export interface FooterBorderLabels {
	topLeft: string;
	topRight: string;
	bottomLeft: string;
	bottomRight: string;
}

/**
 * Format the two footer lines for the rounded editor border: line one fills
 * the top corners and line two fills the bottom corners. Extension statuses
 * are not moved into the border.
 */
export function renderFooterBorderLabels(
	input: FooterRenderInput,
	theme: ThemeStyler,
	config: FooterConfig = DEFAULT_FOOTER_CONFIG,
	measure: TextMeasure = DEFAULT_MEASURE,
): FooterBorderLabels {
	const ctx: SegmentContext = { input, theme, config, measure };
	const layoutLines = footerLinesForLayout(config).filter((tokens) => !tokens.includes("statuses"));
	const labels: FooterBorderLabels = { topLeft: "", topRight: "", bottomLeft: "", bottomRight: "" };
	const first = layoutLines[0] ? footerLineParts(layoutLines[0], ctx) : undefined;
	if (first) {
		labels.topLeft = first.left;
		labels.topRight = first.hasSpacer ? first.right : "";
	}
	const second = layoutLines[1] ? footerLineParts(layoutLines[1], ctx) : undefined;
	if (second) {
		labels.bottomLeft = second.left;
		labels.bottomRight = second.hasSpacer ? second.right : "";
	}
	return labels;
}

export function layoutFooter(
	input: FooterRenderInput,
	theme: ThemeStyler,
	width: number,
	measure: TextMeasure = DEFAULT_MEASURE,
	config: FooterConfig = DEFAULT_FOOTER_CONFIG,
): string[] {
	const safeWidth = Math.max(1, Math.floor(width));
	const ctx: SegmentContext = { input, theme, config, measure };
	const lines: string[] = [];
	const layoutLines = footerLinesForLayout(config);

	let statusesRequested = false;
	for (const tokens of layoutLines) {
		if (tokens.includes("statuses")) statusesRequested = true;
		lines.push(renderFooterLine(tokens, ctx, safeWidth));
	}

	const normalizedStatuses = input.statuses.filter(
		(s) => typeof s.text === "string" && s.text.replace(ANSI_PATTERN, "").trim().length > 0,
	);
	if (statusesRequested && config.show.statuses && normalizedStatuses.length > 0) {
		const separator = statusSeparatorFor(theme, config);
		lines.push(...wrapStatusItems(normalizedStatuses, safeWidth, separator, measure));
	}

	return lines.filter((line) => line.length > 0).map((line) => measure.truncateToWidth(line, safeWidth));
}
