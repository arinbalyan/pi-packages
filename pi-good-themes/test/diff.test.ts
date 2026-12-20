import assert from "node:assert/strict";
import test from "node:test";
import {
	countDiffStats,
	diffFromEdits,
	diffFromWriteContent,
	extractEditBlocks,
	formatDiffStats,
	parseDiff,
	renderDiffLines,
	shortenDisplayPath,
	splitNormalizedLines,
	utf8ByteLength,
	type DiffThemeStyler,
} from "../src/diff.ts";
import { DEFAULT_MEASURE, type TextMeasure } from "../src/footer.ts";

const PLAIN_THEME: DiffThemeStyler = {
	fg: (_token, text) => text,
	bg: (_token, text) => text,
	bold: (text) => text,
};

const TAG_RE = /<\/?s(?:\s[^>]*)?>|<\/?(?:fg|bg)(?::[a-zA-Z]+)?>|<\/?b>/g;
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;

const TAG_THEME: DiffThemeStyler = {
	fg: (token, text) => `<fg:${token}>${text}</fg>`,
	bg: (token, text) => `<bg:${token}>${text}</bg>`,
	bold: (text) => `<b>${text}</b>`,
	style: (text, opts) => `<s fg="${opts.fg ?? ""}" bg="${opts.bg ?? ""}" bold="${opts.bold ? 1 : 0}">${text}</s>`,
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

test("shortenDisplayPath prefers cwd-relative, then home-abbreviated paths", () => {
	assert.equal(shortenDisplayPath("/repo/src/index.ts", "/repo", "/home/alice"), "src/index.ts");
	assert.equal(shortenDisplayPath("@/repo/README.md", "/repo", "/home/alice"), "README.md");
	assert.equal(shortenDisplayPath("/home/alice/notes.md", "/repo", "/home/alice"), "~/notes.md");
	assert.equal(shortenDisplayPath("/etc/hosts", "/repo", "/home/alice"), "/etc/hosts");
	assert.equal(shortenDisplayPath("", "/repo", "/home/alice"), "...");
});

test("splitNormalizedLines and utf8ByteLength handle CRLF and trailing newline", () => {
	assert.deepEqual(splitNormalizedLines("a\r\nb\r\n"), ["a", "b"]);
	assert.deepEqual(splitNormalizedLines(""), []);
	assert.equal(utf8ByteLength("héllo"), 6);
});

test("parseDiff parses unified diffs with hunk line numbers", () => {
	const parsed = parseDiff(
		[
			"--- a/file.ts",
			"+++ b/file.ts",
			"@@ -10,3 +10,4 @@",
			" const a = 1;",
			"-const b = 2;",
			"+const b = 3;",
			"+const c = 4;",
		].join("\n"),
	);
	assert.equal(parsed[0].kind, "meta");
	assert.equal(parsed[2].kind, "hunk");
	assert.deepEqual(parsed[3], { kind: "context", text: "const a = 1;", oldLine: 10, newLine: 10 });
	assert.deepEqual(parsed[4], { kind: "remove", text: "const b = 2;", oldLine: 11 });
	assert.deepEqual(parsed[5], { kind: "add", text: "const b = 3;", newLine: 11 });
	assert.deepEqual(parsed[6], { kind: "add", text: "const c = 4;", newLine: 12 });
	assert.deepEqual(countDiffStats(parsed), { added: 2, removed: 1 });
});

test("parseDiff parses pi numbered edit diff format", () => {
	const parsed = parseDiff(
		["  10 const a = 1;", "- 11 const b = 2;", "+ 11 const b = 3;", "   ...", "+ 42 export default b;"].join("\n"),
	);
	assert.deepEqual(parsed[0], { kind: "context", text: "const a = 1;", oldLine: 10, newLine: 10 });
	assert.deepEqual(parsed[1], { kind: "remove", text: "const b = 2;", oldLine: 11 });
	assert.deepEqual(parsed[2], { kind: "add", text: "const b = 3;", newLine: 11 });
	assert.deepEqual(parsed[3], { kind: "ellipsis", text: "..." });
	assert.deepEqual(parsed[4], { kind: "add", text: "export default b;", newLine: 42 });
});

test("extractEditBlocks and diffFromEdits handle multi-edit and legacy args", () => {
	const multi = extractEditBlocks({
		path: "a.ts",
		edits: [
			{ oldText: "old1", newText: "new1" },
			{ oldText: "old2", newText: "new2\nextra" },
		],
	});
	assert.equal(multi.length, 2);
	const lines = diffFromEdits(multi);
	assert.deepEqual(countDiffStats(lines), { added: 3, removed: 2 });
	assert.equal(lines.some((line) => line.kind === "ellipsis"), true);

	const legacy = extractEditBlocks({ path: "a.ts", oldText: "foo", newText: "bar" });
	assert.deepEqual(legacy, [{ oldText: "foo", newText: "bar" }]);
});

test("diffFromWriteContent creates numbered add lines", () => {
	const lines = diffFromWriteContent("line one\nline two\n");
	assert.deepEqual(lines, [
		{ kind: "add", newLine: 1, text: "line one" },
		{ kind: "add", newLine: 2, text: "line two" },
	]);
});

test("renderDiffLines formats gutters, theme backgrounds, truncation, and stats", () => {
	// In unified diff format, @@ -1,2 +1,4 @@ starts old and new lines at 1:
	//   " keep" -> old 1, new 1 (advances both to 2)
	//   "-drop" -> old 2 (advances old to 3)
	//   "+add1" -> new 2 (advances new to 3)
	const diff = parseDiff(["@@ -1,2 +1,4 @@", " keep", "-drop", "+add1", "+add2", "+add3"].join("\n"));
	const rendered = renderDiffLines(diff, PLAIN_THEME, 40, { maxLines: 4 });
	assert.deepEqual(rendered.stats, { added: 3, removed: 1 });
	assert.equal(rendered.lines.length, 4);
	assert.equal(rendered.hiddenCount, 2);
	assert.match(rendered.lines[0], /^@@ -1,2 \+1,4 @@$/);
	assert.match(rendered.lines[1], /1 │   keep/);
	assert.match(rendered.lines[2], /2 │ - drop/);
	assert.match(rendered.lines[3], /2 │ \+ add1/);
	for (const line of rendered.lines) {
		assert.ok(Array.from(line).length <= 40);
	}

	const themed = renderDiffLines(
		[
			{ kind: "add", newLine: 5, text: "hi" },
			{ kind: "remove", oldLine: 5, text: "bye" },
		],
		TAG_THEME,
		20,
		{},
		TAG_MEASURE,
	);
	assert.match(themed.lines[0], /bg="toolSuccessBg"/);
	assert.match(themed.lines[0], /fg="toolDiffAdded"/);
	assert.match(themed.lines[1], /bg="toolErrorBg"/);
	assert.match(themed.lines[1], /fg="toolDiffRemoved"/);
	assert.equal(TAG_MEASURE.visibleWidth(themed.lines[0]), 20);
	assert.equal(TAG_MEASURE.visibleWidth(themed.lines[1]), 20);
	assert.equal(formatDiffStats({ added: 3, removed: 1 }, PLAIN_THEME), "+3 -1");
	assert.equal(formatDiffStats({ added: 0, removed: 0 }, PLAIN_THEME), "no line changes");
});

test("parseDiff and renderDiffLines handle edge cases cleanly", () => {
	assert.deepEqual(parseDiff(""), []);
	assert.deepEqual(parseDiff("   \n  "), []);

	// Unified hunk header with omitted ,count (defaults to 1 line)
	const single = parseDiff(["@@ -5 +5 @@", "-old", "+new"].join("\n"));
	assert.deepEqual(single[1], { kind: "remove", text: "old", oldLine: 5 });
	assert.deepEqual(single[2], { kind: "add", text: "new", newLine: 5 });

	// Tab expansion, fallback fg/bg styling (without theme.style), and narrow width clipping
	const fallbackThemed = renderDiffLines(
		[{ kind: "add", text: "\treturn 1;" }],
		{
			fg: (token, text) => `<fg:${token}>${text}</fg>`,
			bg: (token, text) => `<bg:${token}>${text}</bg>`,
			bold: (text) => text,
		},
		18,
		{ tabWidth: 2 },
		TAG_MEASURE,
	);
	assert.match(fallbackThemed.lines[0], /<bg:toolSuccessBg>/);
	assert.match(fallbackThemed.lines[0], /<fg:toolDiffAdded>\+ <\/fg>/);
	assert.match(fallbackThemed.lines[0], /  return 1;/);

	// Real ANSI escape sequences stay intact and measure to exact terminal width.
	const ansiThemed = renderDiffLines(
		[{ kind: "add", newLine: 1, text: "ok" }],
		{
			fg: (_token, text) => `\x1b[32m${text}\x1b[39m`,
			bg: (_token, text) => `\x1b[42m${text}\x1b[49m`,
			bold: (text) => `\x1b[1m${text}\x1b[22m`,
		},
		16,
	);
	assert.equal(DEFAULT_MEASURE.visibleWidth(ansiThemed.lines[0]), 16);
	assert.match(ansiThemed.lines[0], /\x1b\[42m/);

	// Gutterless diff from diffFromEdits at ultra-narrow width
	const narrow = renderDiffLines(diffFromEdits([{ oldText: "long removed line", newText: "long added line" }]), PLAIN_THEME, 8);
	for (const line of narrow.lines) {
		assert.ok(Array.from(line).length <= 8, `line exceeded width 8: ${line}`);
	}
});

test("renderDiffLines keeps pi Box background open across row padding and ellipsis", () => {
	const BG = "\x1b[48;5;22m";
	const PI_THEME: DiffThemeStyler = {
		fg: (_token, text) => `\x1b[32m${text}\x1b[39m`,
		bg: (_token, text) => `${BG}${text}\x1b[49m`,
		bold: (text) => `\x1b[1m${text}\x1b[22m`,
		getBgAnsi: () => BG,
		style: (text, opts) => {
			let prefix = "";
			let suffix = "";
			if (opts.fg) {
				prefix += "\x1b[32m";
				suffix = `\x1b[39m${suffix}`;
			}
			if (opts.bg) {
				prefix += BG;
				suffix = `\x1b[49m${suffix}`;
			}
			if (opts.bold) {
				prefix += "\x1b[1m";
				suffix = `\x1b[22m${suffix}`;
			}
			return `${prefix}${text}${suffix}`;
		},
	};
	const PI_MEASURE: TextMeasure = {
		visibleWidth: (text) => Array.from(text.replace(ANSI_RE, "")).length,
		truncateToWidth: (text, maxWidth) => {
			const plain = text.replace(ANSI_RE, "");
			if (Array.from(plain).length <= maxWidth) return text;
			if (maxWidth <= 3) return "…";
			return `${plain.slice(0, maxWidth - 3)}\x1b[0m...\x1b[0m`;
		},
	};

	const long = renderDiffLines(
		[{ kind: "add", newLine: 12, text: "EXPECT_THROW(gemm::gemm(gemm::Kernel::Naive, A, B, C), std::invalid_argument);" }],
		PI_THEME,
		20,
		{},
		PI_MEASURE,
	).lines[0];
	assert.equal(PI_MEASURE.visibleWidth(long), 20);
	assert.equal(long.startsWith(BG), true);
	assert.equal(long.includes("\x1b[49m"), false);
	assert.equal(long.includes("\x1b[0m"), false);
	assert.match(long, /\.\.\./);

	// Box.applyBg wraps each line with the outer background and resets only at the end.
	const boxed = PI_THEME.bg("toolSuccessBg", ` ${long} `);
	assert.equal(boxed.indexOf("\x1b[49m"), boxed.length - "\x1b[49m".length);
});
