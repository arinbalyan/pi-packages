import assert from "node:assert/strict";
import { homedir } from "node:os";
import test from "node:test";
import {
	BASH_SPINNER_FRAMES,
	BASH_SPINNER_INTERVAL_MS,
	bashTruncationHint,
	buildHeaderLine,
	collapseForPreview,
	countLines,
	extractTextOutput,
	formatElapsed,
	formatReadRange,
	formatSize,
	getExpandedPreviewLineLimit,
	getOrCreateSpinnerState,
	moreHint,
	previewLines,
	shortenPath,
	splitLines,
	statusColor,
	statusIcon,
	stopSpinner,
	TOOL_VERBS,
	truncationHint,
	verbFor,
	type RenderTheme,
} from "../src/tool-display.ts";

const theme: RenderTheme = {
	fg: (color, text) => `<${color}>${text}</${color}>`,
	bold: (text) => `*${text}*`,
};

test("extractTextOutput joins text blocks and ignores non-text ones", () => {
	assert.equal(
		extractTextOutput({ content: [{ type: "text", text: "one" }, { type: "text", text: "two" }] }),
		"one\ntwo",
	);
	assert.equal(extractTextOutput({ content: [{ type: "image" }, null, "raw"] }), "");
	assert.equal(extractTextOutput({}), "");
});

test("shortenPath collapses the home directory", () => {
	assert.equal(shortenPath(`${homedir()}/projects/a.ts`), "~/projects/a.ts");
	assert.equal(shortenPath("/etc/hosts"), "/etc/hosts");
	assert.equal(shortenPath(undefined), "");
});

test("countLines treats a single trailing newline as a terminator", () => {
	assert.equal(countLines(""), 0);
	assert.equal(countLines("only"), 1);
	assert.equal(countLines("a\nb"), 2);
	assert.equal(countLines("a\nb\n"), 2);
	assert.equal(countLines("a\r\nb\r\n"), 2);
});

test("splitLines normalises CRLF and expands tabs", () => {
	assert.deepEqual(splitLines("a\r\n\tb"), ["a", "    b"]);
	assert.deepEqual(splitLines("\tx", 2), ["  x"]);
	assert.deepEqual(splitLines(""), []);
});

test("preview and expanded limits", () => {
	const lines = Array.from({ length: 100 }, (_, i) => String(i));
	assert.deepEqual(previewLines(lines.slice(0, 3), 8).remaining, 0);
	assert.deepEqual(previewLines(["1", "2", "3", "4", "5"], 3), { shown: ["1", "2", "3"], remaining: 2 });
	assert.deepEqual(previewLines(["a", "b"], -5), { shown: [], remaining: 2 });

	assert.equal(getExpandedPreviewLineLimit(lines, { expandedPreviewMaxLines: 40 }), 40);
	assert.equal(getExpandedPreviewLineLimit(lines, { expandedPreviewMaxLines: 4000 }), 100);
	assert.equal(getExpandedPreviewLineLimit(lines, { expandedPreviewMaxLines: 0 }), 100);

	const config = { previewLines: 8, expandedPreviewMaxLines: 4000 };
	assert.equal(collapseForPreview(lines.slice(0, 20), false, config).shown.length, 8);
	assert.equal(collapseForPreview(lines.slice(0, 20), true, { previewLines: 8, expandedPreviewMaxLines: 5 }).shown.length, 5);
	assert.equal(collapseForPreview(lines.slice(0, 20), true, { previewLines: 8, expandedPreviewMaxLines: 0 }).remaining, 0);
});

test("moreHint renders totals and expand hints", () => {
	assert.equal(moreHint(3, theme), "<muted>… (3 more lines)</muted>");
	assert.equal(moreHint(1, theme), "<muted>… (1 more line)</muted>");
	assert.equal(moreHint(0, theme), "");
	assert.equal(moreHint(-2, theme), "");
	assert.equal(moreHint(4, theme, { total: 12 }), "<muted>… (4 more lines, 12 total)</muted>");
	assert.equal(
		moreHint(3, theme, { expandHint: "<dim>ctrl+o</dim> to expand" }),
		"<muted>… (3 more lines,</muted> <dim>ctrl+o</dim> to expand<muted>)</muted>",
	);
	assert.equal(moreHint(4, theme, { total: 12, expandHint: "X" }), "<muted>… (4 more lines, 12 total,</muted> X<muted>)</muted>");
	assert.equal(moreHint(0, theme, { total: 9, expandHint: "X" }), "");
});

test("formatReadRange is 1-indexed with an inclusive end", () => {
	assert.equal(formatReadRange(undefined, undefined), "");
	assert.equal(formatReadRange(1, 15), ":1-15");
	assert.equal(formatReadRange(11, 15), ":11-25");
	assert.equal(formatReadRange(undefined, 20), ":1-20");
	assert.equal(formatReadRange(40, undefined), ":40");
});

test("header verbs and header line styling", () => {
	assert.equal(TOOL_VERBS.read, "read");
	assert.equal(TOOL_VERBS.bash, "$");
	assert.equal(verbFor("grep"), "grep");
	assert.equal(verbFor("custom_tool"), "custom_tool");
	assert.equal(
		buildHeaderLine("read", "src/app.ts", " :1-40", theme),
		"<toolTitle>*read*</toolTitle> <accent>src/app.ts</accent><muted> :1-40</muted>",
	);
	assert.equal(buildHeaderLine("ls", "", "", theme), "<toolTitle>*ls*</toolTitle>");
});

test("formatSize matches pi thresholds", () => {
	assert.equal(formatSize(512), "512B");
	assert.equal(formatSize(50 * 1024), "50.0KB");
	assert.equal(formatSize(1024 * 1024), "1.0MB");
});

test("truncationHint mirrors pi wording per tool", () => {
	assert.equal(
		truncationHint(
			"grep",
			{ matchLimitReached: 50, truncation: { truncated: true, maxBytes: 50 * 1024 }, linesTruncated: true },
			theme,
		),
		"<warning>[Truncated: 50 matches limit, 50.0KB limit, some lines truncated]</warning>",
	);
	assert.equal(truncationHint("find", { resultLimitReached: 100 }, theme), "<warning>[Truncated: 100 results limit]</warning>");
	assert.equal(truncationHint("ls", { entryLimitReached: 200 }, theme), "<warning>[Truncated: 200 entries limit]</warning>");
	assert.equal(
		truncationHint(
			"read",
			{ truncation: { truncated: true, truncatedBy: "lines", outputLines: 2000, totalLines: 5000, maxLines: 2000 } },
			theme,
		),
		"<warning>[Truncated: showing 2000 of 5000 lines (2000 line limit)]</warning>",
	);
	assert.equal(
		truncationHint("read", { truncation: { truncated: true, truncatedBy: "bytes", outputLines: 30, maxBytes: 50 * 1024 } }, theme),
		"<warning>[Truncated: 30 lines shown (50.0KB limit)]</warning>",
	);
	assert.equal(
		truncationHint("read", { truncation: { truncated: true, firstLineExceedsLimit: true, maxBytes: 50 * 1024 } }, theme),
		"<warning>[First line exceeds 50.0KB limit]</warning>",
	);
	assert.equal(truncationHint("read", undefined, theme), "");
	assert.equal(truncationHint("ls", { truncation: { truncated: false } }, theme), "");
});

test("bashTruncationHint joins spill file and truncation notes", () => {
	assert.equal(
		bashTruncationHint(
			{ fullOutputPath: "/tmp/out.txt", truncation: { truncated: true, truncatedBy: "lines", outputLines: 10, totalLines: 99 } },
			theme,
		),
		"<warning>[Full output: /tmp/out.txt. Truncated: showing 10 of 99 lines]</warning>",
	);
	assert.equal(
		bashTruncationHint({ truncation: { truncated: true, truncatedBy: "bytes", outputLines: 5, maxBytes: 50 * 1024 } }, theme),
		"<warning>[Truncated: 5 lines shown (50.0KB limit)]</warning>",
	);
	assert.equal(bashTruncationHint(undefined, theme), "");
});

test("status icon/color and elapsed formatting", () => {
	assert.equal(statusIcon(false), "✓");
	assert.equal(statusIcon(true), "✗");
	assert.equal(statusColor(false), "success");
	assert.equal(statusColor(true), "error");
	assert.equal(formatElapsed(5_000), "5s");
	assert.equal(formatElapsed(75_000), "1m 15s");
	assert.equal(formatElapsed(3_700_000), "1h 1m");
	assert.equal(formatElapsed(-100), "0s");
});

test("bash spinner constants and state lifecycle", () => {
	assert.equal(BASH_SPINNER_FRAMES.length, 10);
	assert.equal(BASH_SPINNER_FRAMES[0], "⠋");
	assert.equal(BASH_SPINNER_INTERVAL_MS, 80);

	const carrier: Record<string, unknown> = {};
	const first = getOrCreateSpinnerState(carrier);
	const second = getOrCreateSpinnerState(carrier);
	assert.equal(first, second);
	assert.equal(first?.frameIndex, 0);
	assert.equal(getOrCreateSpinnerState(undefined), undefined);
	assert.equal(getOrCreateSpinnerState(42), undefined);

	if (!first) return;
	first.startedAt = Date.now();
	first.frameIndex = 3;
	first.timer = setInterval(() => {}, 1000);
	stopSpinner(first);
	assert.equal(first.timer, undefined);
	assert.equal(first.frameIndex, 0);
	assert.equal(first.startedAt, undefined);
	assert.doesNotThrow(() => stopSpinner(undefined));
});

