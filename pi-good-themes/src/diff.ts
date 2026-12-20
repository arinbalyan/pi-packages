import type { TextMeasure } from "./footer.ts";
import { DEFAULT_MEASURE } from "./footer.ts";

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
}

export interface RenderDiffOptions {
	maxLines?: number;
	tabWidth?: number;
}

export interface RenderedDiff {
	lines: string[];
	hiddenCount: number;
	stats: DiffStats;
}

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/;
const PI_NUMBERED_DIFF_RE = /^([+\-\s])\s*(\d+)\s?(.*)$/;
const PI_ELLIPSIS_RE = /^\s*\.{3}\s*$/;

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

function paintRow(
	theme: DiffThemeStyler,
	text: string,
	fgToken: string,
	bgToken?: string,
	bold?: boolean,
): string {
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

export function renderDiffLines(
	lines: DiffLine[],
	theme: DiffThemeStyler,
	width: number,
	options: RenderDiffOptions = {},
	measure: TextMeasure = DEFAULT_MEASURE,
): RenderedDiff {
	const stats = countDiffStats(lines);
	const safeWidth = Math.max(1, Math.floor(width));
	if (lines.length === 0) return { lines: [], hiddenCount: 0, stats };

	const maxLines = Math.max(1, options.maxLines ?? 16);
	const tabWidth = options.tabWidth ?? 2;
	const visible = lines.slice(0, maxLines);
	const hiddenCount = Math.max(0, lines.length - visible.length);
	const gutterW = computeGutterWidth(lines);

	const rendered: string[] = [];
	for (const entry of visible) {
		if (entry.kind === "hunk") {
			const text = measure.truncateToWidth(expandTabs(entry.text, tabWidth), safeWidth);
			rendered.push(theme.fg("accent", text));
			continue;
		}
		if (entry.kind === "meta") {
			const text = measure.truncateToWidth(expandTabs(entry.text, tabWidth), safeWidth);
			rendered.push(theme.fg("muted", text));
			continue;
		}
		if (entry.kind === "ellipsis") {
			const gutter = gutterW > 0 ? `${" ".repeat(gutterW)} │ ` : "";
			rendered.push(theme.fg("dim", measure.truncateToWidth(`${gutter}⋯`, safeWidth)));
			continue;
		}

		const num = entry.kind === "remove" ? entry.oldLine : entry.newLine ?? entry.oldLine;
		const numStr = gutterW > 0 ? `${num !== undefined ? String(num).padStart(gutterW, " ") : " ".repeat(gutterW)} ` : "";
		const sep = gutterW > 0 ? "│ " : "";
		const sign = entry.kind === "add" ? "+ " : entry.kind === "remove" ? "- " : "  ";
		const prefix = `${numStr}${sep}${sign}`;
		const prefixW = measure.visibleWidth(prefix);
		const codeBudget = Math.max(0, safeWidth - prefixW);
		const rawCode = expandTabs(entry.text, tabWidth);
		const clippedCode = codeBudget > 0 ? measure.truncateToWidth(rawCode, codeBudget) : "";
		const usedW = prefixW + measure.visibleWidth(clippedCode);
		const pad = usedW < safeWidth ? " ".repeat(safeWidth - usedW) : "";

		if (entry.kind === "add") {
			const line =
				paintRow(theme, `${numStr}${sep}`, "dim", "toolSuccessBg") +
				paintRow(theme, sign, "toolDiffAdded", "toolSuccessBg", true) +
				paintRow(theme, `${clippedCode}${pad}`, "text", "toolSuccessBg");
			rendered.push(measure.truncateToWidth(line, safeWidth));
		} else if (entry.kind === "remove") {
			const line =
				paintRow(theme, `${numStr}${sep}`, "dim", "toolErrorBg") +
				paintRow(theme, sign, "toolDiffRemoved", "toolErrorBg", true) +
				paintRow(theme, `${clippedCode}${pad}`, "text", "toolErrorBg");
			rendered.push(measure.truncateToWidth(line, safeWidth));
		} else {
			const line =
				theme.fg("dim", `${numStr}${sep}`) +
				theme.fg("toolDiffContext", `${sign}${clippedCode}`);
			rendered.push(measure.truncateToWidth(line, safeWidth));
		}
	}

	return { lines: rendered, hiddenCount, stats };
}
