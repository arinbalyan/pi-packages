import assert from "node:assert/strict";
import { unlinkSync, writeFileSync } from "node:fs";
import test from "node:test";
import {
	DEFAULT_FOOTER_CONFIG,
	DEFAULT_CONFIG,
	resolveConfig,
	loadConfig,
	getConfigPath,
	CONFIG_FILENAME,
	VALID_THEME_TOKENS,
} from "../src/config.ts";
import {
	DEFAULT_MEASURE,
	layoutFooter,
	normalizeExtensionStatuses,
	renderContextBar,
	type FooterRenderInput,
	type ThemeStyler,
	type TextMeasure,
} from "../src/footer.ts";

const PLAIN_THEME: ThemeStyler = {
	fg: (_token, text) => text,
	bold: (text) => text,
};

const TAG_THEME: ThemeStyler = {
	fg: (token, text) => `<${token}>${text}</${token}>`,
	bold: (text) => `<b>${text}</b>`,
};

const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const TAG_RE = /<\/?[a-zA-Z]+>/g;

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

function sampleInput(overrides: Partial<FooterRenderInput> = {}): FooterRenderInput {
	return {
		cwd: "/home/alice/Projects/pi-packages",
		home: "/home/alice",
		gitBranch: "main",
		gitStats: { added: 12, removed: 3 },
		provider: "example-provider",
		modelId: "example-model-v1",
		thinkingLevel: "high",
		totals: { input: 12_000, output: 3_400, cacheRead: 40_000, cacheWrite: 0, cost: 0.042 },
		contextTokens: 20_000,
		contextWindow: 200_000,
		contextPercent: 10,
		autoCompactEnabled: true,
		statuses: normalizeExtensionStatuses(new Map([["some-ext", "some-ext: on"]])),
		...overrides,
	};
}

function footerConfig(overrides: Parameters<typeof resolveConfig>[0]): ReturnType<typeof resolveConfig>["footer"] {
	return resolveConfig({ footer: overrides }).footer;
}

test("config: missing file or no path yields defaults", () => {
	const cfg = loadConfig({});
	assert.deepEqual(cfg.footer.show, DEFAULT_CONFIG.footer.show);
	assert.equal(cfg.editor.enabled, true);
	assert.equal(cfg.footer.enabled, false);
	assert.equal(cfg.footer.show.statuses, false);
	assert.equal(cfg.footer.show.speed, true);
	assert.equal(cfg.footer.layout, "full");
	assert.equal(cfg.diff.maxLines, 16);
	assert.equal(cfg.tools.previewLines, 8);
});

test("config: malformed JSON on disk falls back to defaults without throwing", () => {
	const path = `${process.env.TMPDIR ?? "/tmp"}/pgt-bad-${process.pid}.json`;
	writeFileSync(path, "{ not json");
	try {
		const cfg = loadConfig({ configPath: path });
		assert.equal(cfg.footer.layout, "full");
		assert.equal(cfg.diff.gutter, "pipe");
	} finally {
		unlinkSync(path);
	}
});

test("config: reads a valid file from an injected path", () => {
	const path = `${process.env.TMPDIR ?? "/tmp"}/pgt-ok-${process.pid}.json`;
	writeFileSync(path, JSON.stringify({ footer: { layout: "minimal" }, diff: { gutter: "bar", maxLines: 3 } }));
	try {
		const cfg = loadConfig({ configPath: path });
		assert.equal(cfg.footer.layout, "minimal");
		assert.equal(cfg.diff.gutter, "bar");
		assert.equal(cfg.diff.maxLines, 3);
	} finally {
		unlinkSync(path);
	}
});

test("config: getConfigPath joins the agent dir with the filename", () => {
	assert.equal(getConfigPath("/home/alice/.pi/agent"), `/home/alice/.pi/agent/${CONFIG_FILENAME}`);
});

test("config: wrong types and unknown keys fall back per field", () => {
	const cfg = resolveConfig({
		footer: { enabled: "yes", layout: "gigantic", separator: 42, unknownKey: true },
		diff: { maxLines: "many", gutter: "zigzag", tabWidth: -4 },
		mystery: { nested: true },
	});
	assert.equal(cfg.footer.enabled, false);
	assert.equal(cfg.footer.layout, "full");
	assert.equal(cfg.footer.separator, DEFAULT_FOOTER_CONFIG.separator);
	assert.equal(cfg.diff.maxLines, 16);
	assert.equal(cfg.diff.gutter, "pipe");
	assert.equal(cfg.diff.tabWidth, 1);
});

test("config: numbers are clamped to sane ranges", () => {
	const cfg = resolveConfig({
		footer: { contextBar: { width: 999 } },
		diff: { maxLines: 0, expandedMaxLines: 1_000_000 },
	});
	assert.equal(cfg.footer.contextBar.width, 40);
	assert.equal(cfg.diff.maxLines, 1);
	assert.equal(cfg.diff.expandedMaxLines, 10_000);
});

test("config: partial config keeps other defaults", () => {
	const cfg = resolveConfig({ footer: { show: { cost: false, speed: false } } });
	assert.equal(cfg.footer.show.cost, false);
	assert.equal(cfg.footer.show.speed, false);
	assert.equal(cfg.footer.show.tokens, true);
	assert.equal(cfg.footer.enabled, false);
});

test("config: speed segment can be hidden or included in custom footer lines", () => {
	const cfg = footerConfig({ show: { speed: false }, lines: [["speed", "provider"]] });
	const lines = layoutFooter(sampleInput({ speed: 42.3 }), PLAIN_THEME, 80, DEFAULT_MEASURE, cfg);
	assert.deepEqual(lines, ["(example-provider)"]);
	const shown = footerConfig({ lines: [["speed", "provider"]] });
	const shownLines = layoutFooter(sampleInput({ speed: 42.3 }), PLAIN_THEME, 80, DEFAULT_MEASURE, shown);
	assert.match(shownLines[0], /42\.3 tok\/s \(example-provider\)/);
});

test("config: invalid color tokens are dropped, valid ones kept", () => {
	const cfg = resolveConfig({
		footer: { colors: { cwd: "accent", branch: "not-a-token", separator: "dim" } },
		diff: { colors: { addedFg: "toolDiffAdded", removedFg: "nope", inlineEmphasis: "underline" } },
	});
	assert.equal(cfg.footer.colors.cwd, "accent");
	assert.equal(cfg.footer.colors.branch, undefined);
	assert.equal(cfg.footer.colors.separator, "dim");
	assert.equal(cfg.diff.colors.addedFg, "toolDiffAdded");
	assert.equal(cfg.diff.colors.removedFg, undefined);
	assert.equal(cfg.diff.colors.inlineEmphasis, "underline");
	assert.ok(VALID_THEME_TOKENS.has("accent"));
});

test("config: explicit footer lines keep known segment ids and ignore unknown ones", () => {
	const cfg = footerConfig({ lines: [["cwd", "unknown-segment", "spacer", "model"], ["statuses"]] });
	assert.deepEqual(cfg.lines, [["cwd", "spacer", "model"], ["statuses"]]);
});

test("config: explicit footer lines drop lines with no valid tokens", () => {
	const cfg = footerConfig({ lines: [["bogus"], ["cwd"]] });
	assert.deepEqual(cfg.lines, [["cwd"]]);
});

test("footer: every segment can be toggled off", () => {
	const show = Object.fromEntries(Object.keys(DEFAULT_FOOTER_CONFIG.show).map((key) => [key, false]));
	const lines = layoutFooter(
		sampleInput({ statuses: [] }),
		PLAIN_THEME,
		80,
		DEFAULT_MEASURE,
		footerConfig({ show, lines: [["cwd", "branch", "model", "tokens", "context"]] }),
	);
	assert.deepEqual(lines, []);
});

test("footer: statuses stay dynamic and are not filtered by name", () => {
	const statuses = normalizeExtensionStatuses(
		new Map([
			["totally-made-up-extension", "alpha: one"],
			["another-one", "beta: two"],
		]),
	);
	const lines = layoutFooter(
		sampleInput({ statuses }),
		PLAIN_THEME,
		80,
		DEFAULT_MEASURE,
		footerConfig({ show: { statuses: true } }),
	);
	assert.ok(lines.some((line) => line.includes("alpha: one")));
	assert.ok(lines.some((line) => line.includes("beta: two")));
});

test("footer: statuses can be hidden while other lines remain", () => {
	const cfg = footerConfig({ show: { statuses: false } });
	const lines = layoutFooter(sampleInput(), PLAIN_THEME, 80, DEFAULT_MEASURE, cfg);
	assert.ok(!lines.some((line) => line.includes("some-ext: on")));
	assert.ok(lines.length >= 2);
});

test("footer: custom separator is applied between inline segments", () => {
	const lines = layoutFooter(
		sampleInput({ statuses: [] }),
		PLAIN_THEME,
		120,
		DEFAULT_MEASURE,
		footerConfig({ separator: " | ", lines: [["cwd", "branch", "model"]] }),
	);
	assert.match(lines[0], /~\/Projects\/pi-packages \| \(main\) \| example-model-v1/);
});

test("footer: custom statusSeparator is used for status rows", () => {
	const statuses = normalizeExtensionStatuses(new Map([["a", "a: 1"], ["b", "b: 2"]]));
	const lines = layoutFooter(
		sampleInput({ statuses }),
		PLAIN_THEME,
		120,
		DEFAULT_MEASURE,
		footerConfig({ show: { statuses: true }, statusSeparator: " :: " }),
	);
	assert.ok(lines.some((line) => line.includes("a: 1 :: b: 2")));
});

test("footer: context bar width, glyphs, and auto-compact labels are configurable", () => {
	const cfg = footerConfig({
		contextBar: { width: 4, filled: "#", empty: "." },
		autoCompactLabel: "[AUTO]",
		manualCompactLabel: "[MANUAL]",
		lines: [["contextBar", "context", "autoCompact"]],
	});
	const auto = layoutFooter(sampleInput(), PLAIN_THEME, 80, DEFAULT_MEASURE, cfg);
	assert.match(auto[0], /#\.\.\. 10\.0%\/200k \[AUTO\]/);

	const manual = layoutFooter(
		sampleInput({ autoCompactEnabled: false }),
		PLAIN_THEME,
		80,
		DEFAULT_MEASURE,
		cfg,
	);
	assert.match(manual[0], /\[MANUAL\]/);
});

test("footer: renderContextBar honours custom glyphs", () => {
	assert.equal(renderContextBar(50, 4, "#", "."), "##..");
	assert.equal(renderContextBar(0, 4, "#", "."), "....");
});

test("footer: custom colors apply and invalid ones fall back", () => {
	const lines = layoutFooter(
		sampleInput(),
		TAG_THEME,
		120,
		TAG_MEASURE,
		footerConfig({ colors: { cwd: "accent", model: "warning" } }),
	);
	assert.match(lines[0], /<accent>~\/Projects\/pi-packages<\/accent>/);
	assert.match(lines[0], /<warning>example-model-v1<\/warning>/);
	// Thinking still follows the thinking level when not overridden.
	assert.match(lines[0], /<thinkingHigh>high<\/thinkingHigh>/);

	const overridden = layoutFooter(
		sampleInput(),
		TAG_THEME,
		120,
		TAG_MEASURE,
		footerConfig({ colors: { thinking: "error" } }),
	);
	assert.match(overridden[0], /<error>high<\/error>/);
});

test("footer: explicit lines with spacer keep the right side visible at narrow widths", () => {
	const lines = layoutFooter(
		sampleInput({ cwd: "/home/alice/a/very/long/deeply/nested/project/directory/name", statuses: [] }),
		PLAIN_THEME,
		40,
		DEFAULT_MEASURE,
		footerConfig({ lines: [["cwd", "spacer", "model"]] }),
	);
	for (const line of lines) {
		assert.ok(DEFAULT_MEASURE.visibleWidth(line) <= 40, `too wide: ${line}`);
	}
	assert.match(lines[0], /example-model-v1/);
});

test("footer: ANSI-styled content is truncated without leaking escape sequences", () => {
	const lines = layoutFooter(
		sampleInput({ statuses: normalizeExtensionStatuses(new Map([["ext", "\x1b[32m" + "x".repeat(200) + "\x1b[39m"]])) }),
		{
			fg: (_token, text) => `\x1b[36m${text}\x1b[39m`,
			bold: (text) => `\x1b[1m${text}\x1b[22m`,
		},
		30,
	);
	for (const line of lines) {
		assert.ok(DEFAULT_MEASURE.visibleWidth(line) <= 30, `too wide: ${line}`);
		const stripped = line.replace(ANSI_RE, "");
		assert.ok(!stripped.includes("\x1b"));
	}
});

test("footer: presets are distinct", () => {
	const input = sampleInput();
	const render = (layout: "full" | "compact" | "minimal") =>
		layoutFooter(input, PLAIN_THEME, 100, DEFAULT_MEASURE, footerConfig({ layout }));
	const full = render("full").join("\n");
	const compact = render("compact").join("\n");
	const minimal = render("minimal").join("\n");
	assert.notEqual(full, compact);
	assert.notEqual(compact, minimal);
	// Full keeps every metric; minimal drops cache and status metrics on its lines.
	assert.match(full, /R40k/);
	assert.doesNotMatch(minimal.split("\n")[1], /↑/);
});

