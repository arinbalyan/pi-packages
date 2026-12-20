import type { TextMeasure } from "./footer.ts";
import { DEFAULT_MEASURE } from "./footer.ts";
import type { DiffColorOverrides, DiffGutterStyle, DiffInlineEmphasis } from "./config.ts";

export type DiffLineKind = "meta" | "hunk" | "context" | "add" | "remove" | "ellipsis";

export interface DiffLine {
	kind: DiffLineKind;
	text: string;
	oldLine?: number;
	newLine?: number;
}

export interface DiffStats {
	added: number;
	removed: number;
}

export interface DiffThemeStyler {
	fg(token: string, text: string): string;
	bg(token: string, text: string): string;
	bold(text: string): string;
	style?(text: string, opts: { fg?: string; bg?: string; bold?: boolean; italic?: boolean }): string;
	getBgAnsi?(token: string): string;
}

export interface RenderDiffOptions {
	maxLines?: number;
	tabWidth?: number;
	inlineChanges?: boolean;
	pairChanges?: boolean;
	lineNumbers?: boolean;
	rowBackgrounds?: boolean;
	gutter?: DiffGutterStyle;
	fullWidthBackground?: boolean;
	showStats?: boolean;
	colors?: DiffColorOverrides;
}

export interface RenderedDiff {
	lines: string[];
	hiddenCount: number;
	stats: DiffStats;
}

/** A slice of one line that either changed or stayed the same. */
export interface InlineSpan {
	text: string;
	changed: boolean;
}

export interface InlineDiff {
	oldSpans: InlineSpan[];
	newSpans: InlineSpan[];
}

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/;
const PI_NUMBERED_DIFF_RE = /^([+\-\s])\s*(\d+)\s?(.*)$/;
const PI_ELLIPSIS_RE = /^\s*\.{3}\s*$/;
const TOKEN_RE = /\s+|\w+|[^\s\w]+/g;

/** Lines must share at least this much structure before they are paired. */
const PAIR_SIMILARITY_THRESHOLD = 0.4;
/** Cap for the token LCS table so pathological lines never stall rendering. */
const LCS_CELL_LIMIT = 40_000;

export function shortenDisplayPath(filePath: string, cwd?: string, home?: string): string {
	if (!filePath) return "...";
	const clean = filePath.startsWith("@") ? filePath.slice(1) : filePath;
	if (cwd) {
		const normalizedCwd = cwd.length > 1 && cwd.endsWith("/") ? cwd.slice(0, -1) : cwd;
		if (clean === normalizedCwd) return ".";
		if (clean.startsWith(`${normalizedCwd}/`)) return clean.slice(normalizedCwd.length + 1);
	}
	if (home) {
		const normalizedHome = home.length > 1 && home.endsWith("/") ? home.slice(0, -1) : home;
		if (clean === normalizedHome) return "~";
		if (clean.startsWith(`${normalizedHome}/`)) return `~${clean.slice(normalizedHome.length)}`;
	}
	return clean;
}

export function utf8ByteLength(text: string): number {
	return new TextEncoder().encode(text).length;
}

export function splitNormalizedLines(text: string): string[] {
	if (!text) return [];
	const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
	const lines = normalized.split("\n");
	if (lines.length > 1 && lines[lines.length - 1] === "") {
		lines.pop();
	}
	return lines;
}

export function expandTabs(text: string, tabWidth = 2): string {
	if (!text.includes("\t")) return text;
	return text.replaceAll("\t", " ".repeat(Math.max(1, tabWidth)));
}

export function parseDiff(diffText: string): DiffLine[] {
	if (!diffText || !diffText.trim()) return [];
	const rawLines = diffText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
	if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
		rawLines.pop();
	}

	const isUnified = rawLines.some((line) => HUNK_HEADER_RE.test(line));
	const result: DiffLine[] = [];
	let oldLine = 0;
	let newLine = 0;
	let hasHunk = false;

	for (const line of rawLines) {
		const hunkMatch = line.match(HUNK_HEADER_RE);
		if (hunkMatch) {
			hasHunk = true;
			oldLine = Number.parseInt(hunkMatch[1], 10);
			newLine = Number.parseInt(hunkMatch[2], 10);
			result.push({ kind: "hunk", text: line });
			continue;
		}

		if (isUnified) {
			if (line.startsWith("---") || line.startsWith("+++")) {
				result.push({ kind: "meta", text: line });
				continue;
			}
			if (line.startsWith("+")) {
				const entry: DiffLine = { kind: "add", text: line.slice(1) };
				if (hasHunk) entry.newLine = newLine++;
				result.push(entry);
				continue;
			}
			if (line.startsWith("-")) {
				const entry: DiffLine = { kind: "remove", text: line.slice(1) };
				if (hasHunk) entry.oldLine = oldLine++;
				result.push(entry);
				continue;
			}
			if (line.startsWith(" ")) {
				const entry: DiffLine = { kind: "context", text: line.slice(1) };
				if (hasHunk) {
					entry.oldLine = oldLine++;
					entry.newLine = newLine++;
				}
				result.push(entry);
				continue;
			}
			if (line.startsWith("\\")) {
				result.push({ kind: "meta", text: line });
				continue;
			}
		}

		// Pi's numbered diff format, e.g. "+ 12 foo", "- 12 bar", "  11 baz", "   ..."
		if (PI_ELLIPSIS_RE.test(line)) {
			result.push({ kind: "ellipsis", text: "..." });
			continue;
		}
		const numbered = line.match(PI_NUMBERED_DIFF_RE);
		if (numbered) {
			const sign = numbered[1];
			const lineNo = Number.parseInt(numbered[2], 10);
			const text = numbered[3];
			if (sign === "+") {
				result.push({ kind: "add", text, newLine: lineNo });
			} else if (sign === "-") {
				result.push({ kind: "remove", text, oldLine: lineNo });
			} else {
				result.push({ kind: "context", text, oldLine: lineNo, newLine: lineNo });
			}
			continue;
		}

		if (line.startsWith("+++") || line.startsWith("---")) {
			result.push({ kind: "meta", text: line });
		} else if (line.startsWith("+")) {
			result.push({ kind: "add", text: line.slice(1) });
		} else if (line.startsWith("-")) {
			result.push({ kind: "remove", text: line.slice(1) });
		} else {
			result.push({ kind: "context", text: line.startsWith(" ") ? line.slice(1) : line });
		}
	}

	return result;
}

export interface EditBlock {
	oldText?: unknown;
	newText?: unknown;
}

export function extractEditBlocks(args: unknown): Array<{ oldText: string; newText: string }> {
	if (!args || typeof args !== "object") return [];
	const input = args as { edits?: unknown; oldText?: unknown; newText?: unknown };
	const blocks: Array<{ oldText: string; newText: string }> = [];

	if (Array.isArray(input.edits)) {
		for (const raw of input.edits as EditBlock[]) {
			if (!raw || typeof raw !== "object") continue;
			const oldText = typeof raw.oldText === "string" ? raw.oldText : "";
			const newText = typeof raw.newText === "string" ? raw.newText : "";
			if (oldText || newText) blocks.push({ oldText, newText });
		}
	} else if (typeof input.oldText === "string" || typeof input.newText === "string") {
		blocks.push({
			oldText: typeof input.oldText === "string" ? input.oldText : "",
			newText: typeof input.newText === "string" ? input.newText : "",
		});
	}
	return blocks;
}

export function diffFromEdits(blocks: Array<{ oldText: string; newText: string }>): DiffLine[] {
	const lines: DiffLine[] = [];
	for (let i = 0; i < blocks.length; i++) {
		if (i > 0) lines.push({ kind: "ellipsis", text: "..." });
		const oldLines = splitNormalizedLines(blocks[i].oldText);
		const newLines = splitNormalizedLines(blocks[i].newText);
		for (const text of oldLines) lines.push({ kind: "remove", text });
		for (const text of newLines) lines.push({ kind: "add", text });
	}
	return lines;
}

export function diffFromWriteContent(content: string): DiffLine[] {
	const textLines = splitNormalizedLines(content);
	return textLines.map((text, index) => ({
		kind: "add",
		newLine: index + 1,
		text,
	}));
}

export function countDiffStats(lines: DiffLine[]): DiffStats {
	let added = 0;
	let removed = 0;
	for (const line of lines) {
		if (line.kind === "add") added++;
		else if (line.kind === "remove") removed++;
	}
	return { added, removed };
}

export function formatDiffStats(stats: DiffStats, theme: Pick<DiffThemeStyler, "fg" | "bold">): string {
	const parts: string[] = [];
	if (stats.added > 0) parts.push(theme.fg("toolDiffAdded", theme.bold(`+${stats.added}`)));
	if (stats.removed > 0) parts.push(theme.fg("toolDiffRemoved", theme.bold(`-${stats.removed}`)));
	if (parts.length === 0) return theme.fg("dim", "no line changes");
	return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Inline diff and pairing
// ---------------------------------------------------------------------------

function tokenize(text: string): string[] {
	return text.match(TOKEN_RE) ?? [];
}

/**
 * Similarity between two lines in the range 0..1.
 *
 * Combines the shared character prefix/suffix with the Dice coefficient of the
 * word tokens. Both signals are cheap and deterministic, and unrelated lines
 * (different words, no shared prefix) score near zero.
 */
export function similarityScore(a: string, b: string): number {
	if (a === b) return 1;
	if (!a || !b) return 0;

	const charsA = Array.from(a);
	const charsB = Array.from(b);
	let prefix = 0;
	while (prefix < charsA.length && prefix < charsB.length && charsA[prefix] === charsB[prefix]) prefix++;
	let suffix = 0;
	while (
		suffix < charsA.length - prefix &&
		suffix < charsB.length - prefix &&
		charsA[charsA.length - 1 - suffix] === charsB[charsB.length - 1 - suffix]
	) {
		suffix++;
	}
	const charScore = (prefix + suffix) / Math.max(charsA.length, charsB.length);

	const tokensA = new Set(tokenize(a).filter((token) => token.trim().length > 0));
	const tokensB = new Set(tokenize(b).filter((token) => token.trim().length > 0));
	let shared = 0;
	for (const token of tokensA) {
		if (tokensB.has(token)) shared++;
	}
	const dice = tokensA.size + tokensB.size > 0 ? (2 * shared) / (tokensA.size + tokensB.size) : 0;

	return Math.min(1, Math.max(charScore, dice));
}

/**
 * Pair removed lines with related added lines inside each change block.
 *
 * Returns a map from a line index to its partner's index (both directions are
 * recorded). Unrelated lines stay unpaired so they render as plain rows.
 */
export function pairChangeBlocks(lines: DiffLine[]): Map<number, number> {
	const pairs = new Map<number, number>();
	let runStart = 0;

	const flushRun = (end: number): void => {
		const removed: number[] = [];
		const added: number[] = [];
		for (let i = runStart; i < end; i++) {
			if (lines[i].kind === "remove") removed.push(i);
			else if (lines[i].kind === "add") added.push(i);
		}
		if (removed.length === 0 || added.length === 0) return;

		const usedAdded = new Set<number>();
		for (const removeIndex of removed) {
			let bestIndex = -1;
			let bestScore = PAIR_SIMILARITY_THRESHOLD;
			for (const addIndex of added) {
				if (usedAdded.has(addIndex)) continue;
				const score = similarityScore(lines[removeIndex].text, lines[addIndex].text);
				if (score > bestScore) {
					bestScore = score;
					bestIndex = addIndex;
				}
			}
			if (bestIndex >= 0) {
				usedAdded.add(bestIndex);
				pairs.set(removeIndex, bestIndex);
				pairs.set(bestIndex, removeIndex);
			}
		}
	};

	for (let i = 0; i < lines.length; i++) {
		const kind = lines[i].kind;
		const inRun = kind === "remove" || kind === "add";
		if (inRun) continue;
		if (runStart < i) flushRun(i);
		runStart = i + 1;
	}
	if (runStart < lines.length) flushRun(lines.length);

	return pairs;
}

function pushSpan(spans: InlineSpan[], text: string, changed: boolean): void {
	if (!text) return;
	const last = spans[spans.length - 1];
	if (last && last.changed === changed) {
		last.text += text;
	} else {
		spans.push({ text, changed });
	}
}

function lcsTokenPairs(a: string[], b: string[]): Array<[number, number]> {
	if (a.length * b.length > LCS_CELL_LIMIT) return [];
	const width = b.length + 1;
	const table = new Uint32Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i * width + j] =
				a[i] === b[j]
					? table[(i + 1) * width + (j + 1)] + 1
					: Math.max(table[(i + 1) * width + j], table[i * width + (j + 1)]);
		}
	}
	const pairs: Array<[number, number]> = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			pairs.push([i, j]);
			i++;
			j++;
		} else if (table[(i + 1) * width + j] >= table[i * width + (j + 1)]) {
			i++;
		} else {
			j++;
		}
	}
	return pairs;
}

/**
 * Word-level inline diff between an old and a new line.
 *
 * Tokens shared by both lines keep the normal row styling. Everything else is
 * marked changed so the renderer can emphasise it. Common leading/trailing
 * tokens are always preserved even when the LCS table is too large.
 */
export function computeInlineDiff(oldText: string, newText: string): InlineDiff {
	const oldTokens = tokenize(oldText);
	const newTokens = tokenize(newText);

	let prefix = 0;
	while (
		prefix < oldTokens.length &&
		prefix < newTokens.length &&
		oldTokens[prefix] === newTokens[prefix]
	) {
		prefix++;
	}
	let suffix = 0;
	while (
		suffix < oldTokens.length - prefix &&
		suffix < newTokens.length - prefix &&
		oldTokens[oldTokens.length - 1 - suffix] === newTokens[newTokens.length - 1 - suffix]
	) {
		suffix++;
	}

	const oldMiddle = oldTokens.slice(prefix, oldTokens.length - suffix);
	const newMiddle = newTokens.slice(prefix, newTokens.length - suffix);
	const matched = lcsTokenPairs(oldMiddle, newMiddle);
	const oldMatched = new Set(matched.map(([i]) => i));
	const newMatched = new Set(matched.map(([, j]) => j));

	const oldSpans: InlineSpan[] = [];
	const newSpans: InlineSpan[] = [];

	for (const token of oldTokens.slice(0, prefix)) pushSpan(oldSpans, token, false);
	for (const token of newTokens.slice(0, prefix)) pushSpan(newSpans, token, false);

	for (let i = 0; i < oldMiddle.length; i++) pushSpan(oldSpans, oldMiddle[i], !oldMatched.has(i));
	for (let j = 0; j < newMiddle.length; j++) pushSpan(newSpans, newMiddle[j], !newMatched.has(j));

	const oldSuffix = oldTokens.slice(oldTokens.length - suffix);
	const newSuffix = newTokens.slice(newTokens.length - suffix);
	for (const token of oldSuffix) pushSpan(oldSpans, token, false);
	for (const token of newSuffix) pushSpan(newSpans, token, false);

	return { oldSpans, newSpans };
}

// ---------------------------------------------------------------------------
// Row rendering
// ---------------------------------------------------------------------------

const ANSI_CSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;

function stripAnsi(text: string): string {
	return text.replace(ANSI_CSI_RE, "");
}

function truncatePlain(text: string, width: number, measure: TextMeasure): string {
	return stripAnsi(measure.truncateToWidth(stripAnsi(text), width));
}

function paint(
	theme: DiffThemeStyler,
	text: string,
	fgToken: string,
	bgToken: string | undefined,
	bold: boolean,
	keepBackground = false,
): string {
	if (!text) return text;
	if (keepBackground && bgToken) {
		if (typeof theme.style === "function") {
			return theme.style(text, { fg: fgToken, bold });
		}
		return bold ? theme.fg(fgToken, theme.bold(text)) : theme.fg(fgToken, text);
	}
	if (bgToken && typeof theme.style === "function") {
		return theme.style(text, { fg: fgToken, bg: bgToken, bold });
	}
	const styled = bold ? theme.fg(fgToken, theme.bold(text)) : theme.fg(fgToken, text);
	return bgToken ? theme.bg(bgToken, styled) : styled;
}

function computeGutterWidth(lines: DiffLine[]): number {
	let maxNum = 0;
	for (const line of lines) {
		if (typeof line.oldLine === "number" && line.oldLine > maxNum) maxNum = line.oldLine;
		if (typeof line.newLine === "number" && line.newLine > maxNum) maxNum = line.newLine;
	}
	return maxNum > 0 ? Math.max(2, String(maxNum).length) : 0;
}

function clipSpans(spans: InlineSpan[], budget: number, measure: TextMeasure): InlineSpan[] {
	if (budget <= 0) return [];
	const out: InlineSpan[] = [];
	let remaining = budget;
	for (const span of spans) {
		if (remaining <= 0) break;
		const plain = stripAnsi(span.text);
		const width = measure.visibleWidth(plain);
		if (width <= remaining) {
			pushSpan(out, plain, span.changed);
			remaining -= width;
			continue;
		}
		const clipped = truncatePlain(plain, remaining, measure);
		pushSpan(out, clipped, span.changed);
		remaining = 0;
	}
	return out;
}

export function renderDiffLines(
	lines: DiffLine[],
	theme: DiffThemeStyler,
	width: number,
	options: RenderDiffOptions = {},
	measure: TextMeasure = DEFAULT_MEASURE,
): RenderedDiff {
	const stats = countDiffStats(lines);
	const safeWidth = Math.max(0, Math.floor(width));
	if (lines.length === 0) return { lines: [], hiddenCount: 0, stats };

	const maxLines = Math.max(1, options.maxLines ?? 16);
	const tabWidth = Math.max(1, options.tabWidth ?? 2);
	const inlineChanges = options.inlineChanges ?? true;
	const pairChanges = options.pairChanges ?? true;
	const lineNumbers = options.lineNumbers ?? true;
	const rowBackgrounds = options.rowBackgrounds ?? true;
	const gutterStyle = options.gutter ?? "pipe";
	const fullWidth = options.fullWidthBackground ?? true;
	const colors = options.colors ?? {};
	const emphasis: DiffInlineEmphasis = colors.inlineEmphasis ?? "bold";

	const visible = lines.slice(0, maxLines);
	const hiddenCount = Math.max(0, lines.length - visible.length);
	const gutterW = lineNumbers ? computeGutterWidth(lines) : 0;
	const pairs = pairChanges ? pairChangeBlocks(lines) : new Map<number, number>();

	if (safeWidth === 0) {
		return { lines: visible.map(() => ""), hiddenCount, stats };
	}

	const rendered: string[] = [];
	for (let index = 0; index < visible.length; index++) {
		const entry = visible[index];

		if (entry.kind === "hunk") {
			rendered.push(theme.fg(colors.hunkFg ?? "accent", truncatePlain(expandTabs(entry.text, tabWidth), safeWidth, measure)));
			continue;
		}
		if (entry.kind === "meta") {
			rendered.push(theme.fg(colors.metaFg ?? "muted", truncatePlain(expandTabs(entry.text, tabWidth), safeWidth, measure)));
			continue;
		}
		if (entry.kind === "ellipsis") {
			const gutter = gutterW > 0 ? `${" ".repeat(gutterW)} │ ` : "";
			rendered.push(theme.fg("dim", truncatePlain(`${gutter}⋯`, safeWidth, measure)));
			continue;
		}

		const isAdd = entry.kind === "add";
		const isRemove = entry.kind === "remove";
		const rowFg = isAdd ? colors.addedFg ?? "toolDiffAdded" : isRemove ? colors.removedFg ?? "toolDiffRemoved" : colors.contextFg ?? "toolDiffContext";
		const rowBg = rowBackgrounds
			? isAdd
				? colors.addedBg ?? "toolSuccessBg"
				: isRemove
					? colors.removedBg ?? "toolErrorBg"
					: undefined
			: undefined;

		const num = isRemove ? entry.oldLine : entry.newLine ?? entry.oldLine;
		const numStr =
			gutterW > 0
				? `${num !== undefined ? String(num).padStart(gutterW, " ") : " ".repeat(gutterW)} `
				: "";
		let gutterText = "";
		if (gutterStyle === "pipe" && gutterW > 0) gutterText = "│ ";
		else if (gutterStyle === "bar") gutterText = isAdd || isRemove ? "▌ " : "│ ";
		const sign = isAdd ? "+ " : isRemove ? "- " : "  ";

		const prefixWidth = measure.visibleWidth(numStr) + measure.visibleWidth(gutterText) + measure.visibleWidth(sign);
		const codeBudget = Math.max(0, safeWidth - prefixWidth);
		const rawCode = expandTabs(entry.text, tabWidth);

		let spans: InlineSpan[];
		const partnerIndex = pairs.get(index);
		if (inlineChanges && partnerIndex !== undefined) {
			const partner = lines[partnerIndex];
			const inline = isRemove
				? computeInlineDiff(rawCode, expandTabs(partner.text, tabWidth)).oldSpans
				: computeInlineDiff(expandTabs(partner.text, tabWidth), rawCode).newSpans;
			spans = clipSpans(inline, codeBudget, measure);
		} else {
			spans = [{ text: truncatePlain(rawCode, codeBudget, measure), changed: false }];
		}

		const codeWidth = spans.reduce((sum, span) => sum + measure.visibleWidth(span.text), 0);
		const usedWidth = prefixWidth + codeWidth;
		const padWidth = fullWidth ? Math.max(0, safeWidth - usedWidth) : 0;

		// Keep the background open across the row so the enclosing tool Box
		// colors its right padding and truncation ellipsis too. A reset here
		// leaves ragged dark gaps at the right edge.
		const keepBackground = Boolean(rowBg && typeof theme.getBgAnsi === "function");
		const lineNumberFg = colors.lineNumberFg ?? "dim";
		let row = keepBackground && rowBg ? theme.getBgAnsi!(rowBg) : "";
		row += paint(theme, numStr, lineNumberFg, rowBg, false, keepBackground);
		if (gutterText) {
			const gutterFg = gutterStyle === "bar" && (isAdd || isRemove) ? rowFg : lineNumberFg;
			row += paint(theme, gutterText, gutterFg, rowBg, false, keepBackground);
		}
		row += paint(theme, sign, rowFg, rowBg, isAdd || isRemove, keepBackground);

		for (const span of spans) {
			if (span.changed) {
				const emphasisFg = isAdd
					? colors.inlineAddedFg ?? rowFg
					: isRemove
						? colors.inlineRemovedFg ?? rowFg
						: rowFg;
				const useBold = emphasis !== "none";
				row += paint(theme, span.text, emphasisFg, rowBg, useBold, keepBackground);
			} else {
				row += paint(theme, span.text, isAdd || isRemove ? "text" : rowFg, rowBg, false, keepBackground);
			}
		}
		if (padWidth > 0) {
			row += keepBackground ? " ".repeat(padWidth) : paint(theme, " ".repeat(padWidth), "text", rowBg, false);
		}
		rendered.push(measure.truncateToWidth(row, safeWidth));
	}

	return { lines: rendered, hiddenCount, stats };
}
