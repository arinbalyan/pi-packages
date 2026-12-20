import assert from "node:assert/strict";
import test from "node:test";
import {
	computeInlineDiff,
	countDiffStats,
	diffFromEdits,
	diffFromWriteContent,
	parseDiff,
	pairChangeBlocks,
	renderDiffLines,
	similarityScore,
	type DiffLine,
	type DiffThemeStyler,
} from "../src/diff.ts";
import { DEFAULT_MEASURE, type TextMeasure } from "../src/footer.ts";

const PLAIN_THEME: DiffThemeStyler = {
	fg: (_token, text) => text,
	bg: (_token, text) => text,
	bold: (text) => text,
};

const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const TAG_RE = /<\/?(?:fg|bg|b|s)(?::[a-zA-Z]+)?>/g;

const TAG_THEME: DiffThemeStyler = {
	fg: (token, text) => `<fg:${token}>${text}</fg>`,
	bg: (token, text) => `<bg:${token}>${text}</bg>`,
	bold: (text) => `<b>${text}</b>`,
	style: (text, opts) =>
		`<s:${opts.fg ?? ""}>${opts.bold ? `<b>${text}</b>` : text}</s>`,
};

const TAG_MEASURE: TextMeasure = {
	visibleWidth(text: string): number {
		return Array.from(text.replace(ANSI_RE, "").replace(TAG_RE, "")).length;
	},
	truncateToWidth(text: string, maxWidth: number): string {
		if (maxWidth <= 0) return "";
		if (TAG_MEASURE.visibleWidth(text) <= maxWidth) return text;
		const plain = text.replace(ANSI_RE, "").replace(TAG_RE, "");
		if (maxWidth <= 1) return "…";
		return `${Array.from(plain).slice(0, maxWidth - 1).join("")}…`;
	},
};

const ANSI_CODES: Record<string, number> = {
	toolDiffAdded: 32,
	toolDiffRemoved: 31,
	toolDiffContext: 30,
};

/** An ANSI theme whose emphasis is a distinct escape so tests can detect it. */
const EMPHASIS_THEME: DiffThemeStyler = {
	fg: (token, text) => `\x1b[${ANSI_CODES[token] ?? 36}m${text}\x1b[39m`,
	bg: (_token, text) => text,
	bold: (text) => `\x1b[1m${text}\x1b[22m`,
};

function plainSpans(spans: Array<{ text: string; changed: boolean }>): string {
	return spans.map((span) => (span.changed ? `[${span.text}]` : span.text)).join("");
}

test("computeInlineDiff marks only the changed word, preserving shared text", () => {
	const inline = computeInlineDiff("const value = compute(a);", "const value = compute(b);");
	assert.equal(plainSpans(inline.oldSpans), "const value = compute([a]);");
	assert.equal(plainSpans(inline.newSpans), "const value = compute([b]);");
});

test("computeInlineDiff keeps common prefix and suffix even for long unrelated middles", () => {
	const oldText = `prefix ${"x ".repeat(400)}suffix`;
	const newText = `prefix ${"y ".repeat(400)}suffix`;
	const inline = computeInlineDiff(oldText, newText);
	assert.ok(inline.oldSpans[0].text.startsWith("prefix"));
	assert.ok(inline.oldSpans.at(-1)?.text.endsWith("suffix"));
	assert.ok(inline.oldSpans.some((span) => span.changed));
});

test("computeInlineDiff treats identical lines as unchanged", () => {
	const inline = computeInlineDiff("same line", "same line");
	assert.equal(plainSpans(inline.oldSpans), "same line");
	assert.ok(inline.oldSpans.every((span) => !span.changed));
});

test("similarityScore ranks related lines above unrelated ones", () => {
	const related = similarityScore("const total = price * quantity;", "const total = price * count;");
	const unrelated = similarityScore("import { readFile } from 'node:fs';", "return requestAnimationFrame(cb);");
	assert.ok(related > unrelated);
	assert.ok(related > 0.4);
	assert.equal(similarityScore("identical", "identical"), 1);
	assert.equal(similarityScore("", "something"), 0);
});

test("pairChangeBlocks pairs related remove/add lines in a run", () => {
	const lines: DiffLine[] = [
		{ kind: "remove", oldLine: 1, text: "const total = price * quantity;" },
		{ kind: "add", newLine: 1, text: "const total = price * count;" },
		{ kind: "remove", oldLine: 2, text: "unrelated completely different thing" },
		{ kind: "add", newLine: 2, text: "another wholly separate statement" },
	];
	const pairs = pairChangeBlocks(lines);
	assert.equal(pairs.get(0), 1);
	assert.equal(pairs.get(1), 0);
	assert.equal(pairs.get(2), undefined);
	assert.equal(pairs.get(3), undefined);
});

test("pairChangeBlocks does not pair across context lines", () => {
	const lines: DiffLine[] = [
		{ kind: "remove", oldLine: 1, text: "const a = 1;" },
		{ kind: "context", oldLine: 2, newLine: 2, text: "between" },
		{ kind: "add", newLine: 3, text: "const a = 2;" },
	];
	const pairs = pairChangeBlocks(lines);
	assert.equal(pairs.size, 0);
});

test("renderDiffLines emits emphasis for inline changes on paired lines", () => {
	const diff = diffFromEdits([{ oldText: "let value = compute(old);", newText: "let value = compute(new);" }]);
	const rendered = renderDiffLines(
		diff,
		TAG_THEME,
		60,
		{},
		TAG_MEASURE,
	);
	const removeRow = rendered.lines.find((line) => line.includes("old"));
	const addRow = rendered.lines.find((line) => line.includes("new"));
	assert.ok(removeRow && addRow);
	// The emphasis theme wraps changed spans in the styled-span tag.
	assert.match(removeRow, /<s:toolDiffRemoved>/);
	assert.match(addRow, /<s:toolDiffAdded>/);
	// Unchanged text is preserved verbatim inside the row.
	assert.match(removeRow.replace(TAG_RE, ""), /let value = compute\(old\);/);
	assert.match(addRow.replace(TAG_RE, ""), /let value = compute\(new\);/);
});

test("renderDiffLines can disable inline changes and pairing", () => {
	const diff = diffFromEdits([{ oldText: "let value = old;", newText: "let value = new;" }]);
	const rendered = renderDiffLines(diff, TAG_THEME, 40, { inlineChanges: false }, TAG_MEASURE);
	for (const line of rendered.lines) {
		assert.doesNotMatch(line, /bold/);
	}
});

test("renderDiffLines supports gutter modes and line-number toggling", () => {
	const diff = parseDiff(["@@ -1 +1 @@", "-old", "+new"].join("\n"));
	const pipe = renderDiffLines(diff, PLAIN_THEME, 40, { gutter: "pipe" });
	const bar = renderDiffLines(diff, PLAIN_THEME, 40, { gutter: "bar" });
	const none = renderDiffLines(diff, PLAIN_THEME, 40, { gutter: "none" });
	const noNums = renderDiffLines(diff, PLAIN_THEME, 40, { lineNumbers: false });

	assert.match(pipe.lines[1], /1 │ - old/);
	assert.match(bar.lines[1], /1 ▌ - old/);
	assert.doesNotMatch(none.lines[1], /│|▌/);
	assert.doesNotMatch(noNums.lines[1], /^1 /);
	assert.match(noNums.lines[1], /- old/);
});

test("renderDiffLines tints full-width rows across the exact width", () => {
	const rendered = renderDiffLines(
		[{ kind: "add", newLine: 5, text: "hi" }],
		TAG_THEME,
		20,
		{},
		TAG_MEASURE,
	);
	assert.equal(TAG_MEASURE.visibleWidth(rendered.lines[0]), 20);
	assert.match(rendered.lines[0], /<s:toolDiffAdded>/);

	const noFullWidth = renderDiffLines(
		[{ kind: "add", newLine: 5, text: "hi" }],
		TAG_THEME,
		20,
		{ fullWidthBackground: false },
		TAG_MEASURE,
	);
	assert.ok(TAG_MEASURE.visibleWidth(noFullWidth.lines[0]) < 20);

	const noBackground = renderDiffLines(
		[{ kind: "add", newLine: 5, text: "hi" }],
		TAG_THEME,
		20,
		{ rowBackgrounds: false },
		TAG_MEASURE,
	);
	assert.doesNotMatch(noBackground.lines[0], /<s:/);
});

test("renderDiffLines honours maxLines and reports the hidden count", () => {
	const lines = Array.from({ length: 30 }, (_, index) => ({
		kind: "add" as const,
		newLine: index + 1,
		text: `line ${index + 1}`,
	}));
	const rendered = renderDiffLines(lines, PLAIN_THEME, 40, { maxLines: 5 });
	assert.equal(rendered.lines.length, 5);
	assert.equal(rendered.hiddenCount, 25);
	assert.deepEqual(rendered.stats, { added: 30, removed: 0 });

	const all = renderDiffLines(lines, PLAIN_THEME, 40, { maxLines: 1000 });
	assert.equal(all.hiddenCount, 0);
});

test("renderDiffLines handles tabs, CRLF, zero width, and ANSI truncation", () => {
	const tabbed = renderDiffLines(
		[{ kind: "add", text: "\treturn 1;" }],
		PLAIN_THEME,
		30,
		{ tabWidth: 4 },
	);
	assert.match(tabbed.lines[0], /    return 1;/);

	const crlf = parseDiff("@@ -1 +1 @@\r\n-old\r\n+new\r\n");
	assert.equal(crlf.filter((line) => line.kind === "add").length, 1);
	assert.equal(crlf.find((line) => line.kind === "add")?.text, "new");

	const zero = renderDiffLines([{ kind: "add", text: "x" }], PLAIN_THEME, 0);
	assert.deepEqual(zero.lines, [""]);
	const negative = renderDiffLines([{ kind: "add", text: "x" }], PLAIN_THEME, -10);
	assert.deepEqual(negative.lines, [""]);

	const long = renderDiffLines([{ kind: "add", text: "word ".repeat(60) }], PLAIN_THEME, 24);
	assert.ok(DEFAULT_MEASURE.visibleWidth(long.lines[0]) <= 24);

	const empty = renderDiffLines([], PLAIN_THEME, 20);
	assert.deepEqual(empty, { lines: [], hiddenCount: 0, stats: { added: 0, removed: 0 } });
});

test("renderDiffLines keeps ANSI-themed rows at exact width", () => {
	const rendered = renderDiffLines(
		[{ kind: "remove", oldLine: 3, text: "old value" }],
		EMPHASIS_THEME,
		18,
	);
	assert.equal(DEFAULT_MEASURE.visibleWidth(rendered.lines[0]), 18);
	assert.match(rendered.lines[0], /\x1b\[1m/);
});

test("multi-edit and write diffs render with correct stats", () => {
	const multi = diffFromEdits([
		{ oldText: "a\nb", newText: "a\nc" },
		{ oldText: "x", newText: "x\ny" },
	]);
	assert.deepEqual(countDiffStats(multi), { added: 4, removed: 3 });
	const rendered = renderDiffLines(multi, PLAIN_THEME, 40);
	assert.equal(rendered.lines.length, multi.length);

	const write = diffFromWriteContent("one\ntwo\nthree\n");
	const writeRendered = renderDiffLines(write, PLAIN_THEME, 40);
	assert.deepEqual(writeRendered.stats, { added: 3, removed: 0 });
	assert.match(writeRendered.lines[0], /1 │ \+ one/);
});

test("unified and numbered diffs produce the same inline pairing", () => {
	const unified = parseDiff(["@@ -1,1 +1,1 @@", "-const x = 1;", "+const x = 2;"].join("\n"));
	const numbered = parseDiff(["- 1 const x = 1;", "+ 1 const x = 2;"].join("\n"));
	const unifiedPairs = pairChangeBlocks(unified);
	const numberedPairs = pairChangeBlocks(numbered);
	assert.equal(unifiedPairs.get(1), 2);
	assert.equal(numberedPairs.get(0), 1);
});

