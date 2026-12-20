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

export function renderContextBar(percent: number, barWidth = 8): string {
	const width = Math.max(1, Math.floor(barWidth));
	const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
	const filled = clamped > 0 ? Math.max(1, Math.round((clamped / 100) * width)) : 0;
	const safeFilled = Math.min(width, filled);
	return `${"━".repeat(safeFilled)}${"─".repeat(width - safeFilled)}`;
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
	return measure.truncateToWidth(`${left}  ${right}`, width);
}

function formatModelSegment(input: FooterRenderInput, theme: ThemeStyler, includeProvider: boolean): string {
	const modelId = input.modelId?.trim() || "no-model";
	const provider = input.provider?.trim();
	const prefix = includeProvider && provider ? `${theme.fg("muted", `(${provider})`)} ` : "";
	const modelText = theme.fg("accent", modelId);
	const thinking = input.thinkingLevel?.trim();
	if (!thinking) return `${prefix}${modelText}`;
	const thinkingToken = thinkingTokenForLevel(thinking);
	return `${prefix}${modelText}${theme.fg("dim", " • ")}${theme.fg(thinkingToken, thinking)}`;
}

function formatGitDiffBadge(stats: GitDiffStats | null | undefined, theme: ThemeStyler): string {
	if (!stats) return "";
	if (stats.added === 0 && stats.removed === 0) return "";
	const parts: string[] = [];
	if (stats.added > 0) parts.push(theme.fg("toolDiffAdded", `+${stats.added}`));
	if (stats.removed > 0) parts.push(theme.fg("toolDiffRemoved", `-${stats.removed}`));
	return parts.join(" ");
}

function formatLocationLine(
	input: FooterRenderInput,
	theme: ThemeStyler,
	width: number,
	measure: TextMeasure,
): string {
	const displayPath = abbreviateHome(input.cwd, input.home);
	const branch = input.gitBranch?.trim() || "";
	const diffBadge = formatGitDiffBadge(input.gitStats, theme);

	const branchSegment = branch ? ` ${theme.fg("dim", "(")}${theme.fg("success", branch)}${theme.fg("dim", ")")}` : "";
	const diffSegment = diffBadge ? ` ${diffBadge}` : "";

	const rightFull = formatModelSegment(input, theme, true);
	const rightCompact = formatModelSegment(input, theme, false);

	const leftFull = `${theme.fg("text", displayPath)}${branchSegment}${diffSegment}`;
	if (measure.visibleWidth(leftFull) + measure.visibleWidth(rightFull) + 2 <= width) {
		return joinPair(leftFull, rightFull, width, measure);
	}

	const leftWithoutDiff = `${theme.fg("text", displayPath)}${branchSegment}`;
	if (measure.visibleWidth(leftFull) + measure.visibleWidth(rightCompact) + 2 <= width) {
		return joinPair(leftFull, rightCompact, width, measure);
	}

	// Shorten the leading path so branch, diff, and model stay visible together.
	const maxRight = Math.min(measure.visibleWidth(rightFull), Math.floor(width * 0.55));
	const rightChosen = measure.visibleWidth(rightFull) <= maxRight ? rightFull : rightCompact;
	const rightW = measure.visibleWidth(rightChosen);
	const availableLeft = width - rightW - 2;
	if (availableLeft >= 12) {
		const fixedW = measure.visibleWidth(branchSegment) + measure.visibleWidth(diffSegment);
		const pathBudget = availableLeft - fixedW;
		if (pathBudget >= 6) {
			const shortPath = shortenLeadingPath(displayPath, pathBudget);
			return joinPair(`${theme.fg("text", shortPath)}${branchSegment}${diffSegment}`, rightChosen, width, measure);
		}
		const pathBudgetNoDiff = availableLeft - measure.visibleWidth(branchSegment);
		if (pathBudgetNoDiff >= 6) {
			const shortPath = shortenLeadingPath(displayPath, pathBudgetNoDiff);
			return joinPair(`${theme.fg("text", shortPath)}${branchSegment}`, rightChosen, width, measure);
		}
	}

	if (measure.visibleWidth(leftFull) <= width) return leftFull;
	if (measure.visibleWidth(leftWithoutDiff) <= width) return leftWithoutDiff;
	return measure.truncateToWidth(leftFull, width);
}

function shortenLeadingPath(path: string, maxLength: number): string {
	const chars = Array.from(path);
	if (chars.length <= maxLength) return path;
	if (maxLength <= 1) return "…";
	const segments = path.split("/").filter(Boolean);
	if (segments.length >= 2) {
		const tail = segments[segments.length - 1];
		const candidate = `…/${tail}`;
		if (Array.from(candidate).length <= maxLength) return candidate;
	}
	return `…${chars.slice(-(maxLength - 1)).join("")}`;
}

function formatMetricsLine(
	input: FooterRenderInput,
	theme: ThemeStyler,
	width: number,
	measure: TextMeasure,
): string {
	const { totals } = input;
	const tokenParts: string[] = [];
	tokenParts.push(theme.fg("muted", `↑${formatTokenCount(totals.input)}`));
	tokenParts.push(theme.fg("muted", `↓${formatTokenCount(totals.output)}`));
	if (totals.cacheRead > 0) {
		tokenParts.push(theme.fg("dim", `R${formatTokenCount(totals.cacheRead)}`));
	}
	const hitRate = computeCacheHitRate(totals.input, totals.cacheRead, totals.cacheWrite);
	if (hitRate !== null) {
		const hitColor = hitRate >= 70 ? "success" : hitRate >= 35 ? "muted" : "warning";
		tokenParts.push(theme.fg(hitColor, `CH${hitRate.toFixed(1)}%`));
	}
	const showCost = totals.cost > 0 || (totals.input === 0 && totals.output === 0);
	if (showCost) {
		tokenParts.push(theme.fg("text", formatCost(totals.cost)));
	}

	const leftFull = tokenParts.join(" ");

	const pct =
		typeof input.contextPercent === "number" && Number.isFinite(input.contextPercent)
			? input.contextPercent
			: typeof input.contextTokens === "number" &&
				  typeof input.contextWindow === "number" &&
				  input.contextWindow > 0
				? (input.contextTokens / input.contextWindow) * 100
				: null;
	const ctxColor = contextColorToken(pct);
	const modeLabel = input.autoCompactEnabled ? theme.fg("dim", "(auto)") : theme.fg("dim", "(manual)");

	let rightWithBar = "";
	let rightCompact = "";
	if (typeof input.contextWindow === "number" && input.contextWindow > 0) {
		const windowText = formatTokenCount(input.contextWindow);
		const pctText = pct !== null ? `${pct.toFixed(1)}%` : "?%";
		const bar = pct !== null ? `${theme.fg(ctxColor, renderContextBar(pct, 8))} ` : "";
		rightWithBar = `${bar}${theme.fg(ctxColor, `${pctText}/${windowText}`)} ${modeLabel}`;
		rightCompact = `${theme.fg(ctxColor, `${pctText}/${windowText}`)} ${modeLabel}`;
	} else {
		rightCompact = modeLabel;
		rightWithBar = modeLabel;
	}

	if (measure.visibleWidth(leftFull) + measure.visibleWidth(rightWithBar) + 2 <= width) {
		return joinPair(leftFull, rightWithBar, width, measure);
	}
	if (measure.visibleWidth(leftFull) + measure.visibleWidth(rightCompact) + 2 <= width) {
		return joinPair(leftFull, rightCompact, width, measure);
	}

	// Medium-narrow fallback: drop cache hit rate and cache read before tokens/cost/context.
	const minimalParts = [
		theme.fg("muted", `↑${formatTokenCount(totals.input)}`),
		theme.fg("muted", `↓${formatTokenCount(totals.output)}`),
	];
	if (showCost) minimalParts.push(theme.fg("text", formatCost(totals.cost)));
	const leftMinimal = minimalParts.join(" ");
	if (measure.visibleWidth(leftMinimal) + measure.visibleWidth(rightCompact) + 2 <= width) {
		return joinPair(leftMinimal, rightCompact, width, measure);
	}

	// Very narrow terminal: prioritize cost (when shown) and context usage.
	if (showCost) {
		const costOnly = theme.fg("text", formatCost(totals.cost));
		if (measure.visibleWidth(costOnly) + measure.visibleWidth(rightCompact) + 2 <= width) {
			return joinPair(costOnly, rightCompact, width, measure);
		}
	}
	return measure.truncateToWidth(`${leftMinimal} ${rightCompact}`, width);
}

export function layoutFooter(
	input: FooterRenderInput,
	theme: ThemeStyler,
	width: number,
	measure: TextMeasure = DEFAULT_MEASURE,
): string[] {
	const safeWidth = Math.max(1, Math.floor(width));
	const lines: string[] = [
		formatLocationLine(input, theme, safeWidth, measure),
		formatMetricsLine(input, theme, safeWidth, measure),
	];

	const normalizedStatuses = input.statuses.filter(
		(s) => typeof s.text === "string" && s.text.replace(ANSI_PATTERN, "").trim().length > 0,
	);
	if (normalizedStatuses.length > 0) {
		const separator = theme.fg("dim", "  │  ");
		const statusLines = wrapStatusItems(normalizedStatuses, safeWidth, separator, measure);
		lines.push(...statusLines);
	}

	return lines.map((line) => measure.truncateToWidth(line, safeWidth));
}
