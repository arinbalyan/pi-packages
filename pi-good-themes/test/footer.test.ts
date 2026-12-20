import assert from "node:assert/strict";
import test from "node:test";
import { resolveConfig } from "../src/config.ts";
import {
	DEFAULT_MEASURE,
	abbreviateHome,
	computeCacheHitRate,
	computeResponseSpeed,
	contextColorToken,
	extractLatestResponseSpeed,
	extractSessionTotals,
	formatCost,
	formatTokensPerSecond,
	formatTokenCount,
	layoutFooter,
	normalizeExtensionStatuses,
	parseGitNumstat,
	renderContextBar,
	renderFooterBorderLabels,
	thinkingTokenForLevel,
	wrapStatusItems,
	type TextMeasure,
	type ThemeStyler,
} from "../src/footer.ts";

const PLAIN_THEME: ThemeStyler = {
	fg: (_token, text) => text,
	bold: (text) => text,
};

const TAG_RE = /<\/?[a-zA-Z]+>/g;
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;

const TAG_THEME: ThemeStyler = {
	fg: (token, text) => `<${token}>${text}</${token}>`,
	bold: (text) => `<b>${text}</b>`,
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

const ANSI_THEME: ThemeStyler = {
	fg: (_token, text) => `\x1b[36m${text}\x1b[39m`,
	bold: (text) => `\x1b[1m${text}\x1b[22m`,
};

const STATUSES_ON = resolveConfig({ footer: { show: { statuses: true } } }).footer;

test("abbreviateHome shortens home directory cleanly", () => {
	assert.equal(abbreviateHome("/home/alice", "/home/alice"), "~");
	assert.equal(abbreviateHome("/home/alice/", "/home/alice"), "~");
	assert.equal(abbreviateHome("/home/alice/projects/app", "/home/alice/"), "~/projects/app");
	assert.equal(abbreviateHome("/home/alice2/app", "/home/alice"), "/home/alice2/app");
	assert.equal(abbreviateHome("/opt/app", "/home/alice"), "/opt/app");
});

test("formatTokenCount and formatCost match compact pi formatting", () => {
	assert.equal(formatTokenCount(0), "0");
	assert.equal(formatTokenCount(420), "420");
	assert.equal(formatTokenCount(1200), "1.2k");
	assert.equal(formatTokenCount(98_000), "98k");
	assert.equal(formatTokenCount(563_000), "563k");
	assert.equal(formatTokenCount(1_000_000), "1.0M");
	assert.equal(formatTokenCount(8_400_000), "8.4M");
	assert.equal(formatTokenCount(12_300_000), "12M");
	assert.equal(formatCost(0.189), "$0.189");
	assert.equal(formatCost(1.5), "$1.500");
	assert.equal(formatCost(12.345), "$12.35");
});

test("response speed uses latest assistant duration and output tokens", () => {
	assert.equal(formatTokensPerSecond(null), "");
	assert.equal(formatTokensPerSecond(0), "");
	assert.equal(formatTokensPerSecond(42.34), "42.3 tok/s");
	assert.equal(formatTokensPerSecond(123.6), "124 tok/s");
	assert.equal(computeResponseSpeed({ output: 91 }, 9588), (91 / 9588) * 1000);
	assert.equal(computeResponseSpeed({ output: 0 }, 9588), null);
	assert.equal(computeResponseSpeed({ output: 91 }, 0), null);
	const speed = extractLatestResponseSpeed([
		{ type: "message", message: { role: "assistant", usage: { output: 50 }, durationMs: 1000 } },
		{ type: "message", message: { role: "user" } },
		{ type: "message", message: { role: "assistant", usage: { output: 120 }, durationMs: 2000 } },
		{ type: "message", message: { role: "assistant", usage: { output: 80 } } },
	]);
	assert.equal(speed, 60);
});

test("computeCacheHitRate handles zero and populated cache totals", () => {
	assert.equal(computeCacheHitRate(1000, 0, 0), null);
	assert.equal(computeCacheHitRate(0, 0, 0), null);
	const rate = computeCacheHitRate(128, 8400, 0);
	assert.ok(rate !== null);
	assert.ok(Math.abs(rate - (8400 / 8528) * 100) < 0.01);
});

test("parseGitNumstat sums additions and deletions and ignores binary files", () => {
	assert.deepEqual(parseGitNumstat(""), { added: 0, removed: 0 });
	assert.deepEqual(
		parseGitNumstat("12\t3\tsrc/a.ts\n-\t-\tassets/logo.png\n5\t0\tsrc/b.ts\n"),
		{ added: 17, removed: 3 },
	);
});

test("extractSessionTotals aggregates assistant, toolResult, and usage entries", () => {
	const totals = extractSessionTotals([
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 1000, output: 200, cacheRead: 4000, cacheWrite: 50, cost: { total: 0.1 } },
			},
		},
		{
			type: "message",
			message: {
				role: "toolResult",
				usage: { input: 100, output: 20, cost: { total: 0.01 } },
			},
		},
		{
			type: "usage",
			usage: { input: 50, output: 10, cacheRead: 500, cost: { total: 0.005 } },
		},
		{ type: "message", message: { role: "user", usage: { input: 999 } } },
	]);
	assert.equal(totals.input, 1150);
	assert.equal(totals.output, 230);
	assert.equal(totals.cacheRead, 4500);
	assert.equal(totals.cacheWrite, 50);
	assert.ok(Math.abs(totals.cost - 0.115) < 1e-9);
});

test("thinkingTokenForLevel and contextColorToken map theme roles", () => {
	assert.equal(thinkingTokenForLevel("off"), "thinkingOff");
	assert.equal(thinkingTokenForLevel("max"), "thinkingMax");
	assert.equal(thinkingTokenForLevel("MEDIUM"), "thinkingMedium");
	assert.equal(thinkingTokenForLevel("unknown"), "thinkingOff");
	assert.equal(contextColorToken(20), "muted");
	assert.equal(contextColorToken(65), "warning");
	assert.equal(contextColorToken(90), "error");
	assert.equal(renderContextBar(0, 8), "────────");
	assert.equal(renderContextBar(50, 8), "━━━━────");
	assert.equal(renderContextBar(100, 8), "━━━━━━━━");
});

test("normalizeExtensionStatuses drops cleared entries and preserves ANSI and insertion order", () => {
	const map = new Map<string, string>([
		["zeta-ext", "zeta: ok"],
		["custom-alpha", "alpha: enabled"],
		["cleared", ""],
		["whitespace-only", "   \n  "],
		["ansi-only", "\x1b[32m   \x1b[39m"],
		["some-other-extension", "\x1b[33mstatus: ask\x1b[39m"],
		["custom-beta", "\x1b[2m○\x1b[22m \x1b[37mbeta: FULL\x1b[39m"],
	]);
	const items = normalizeExtensionStatuses(map);
	assert.deepEqual(
		items.map((item) => item.key),
		["zeta-ext", "custom-alpha", "some-other-extension", "custom-beta"],
	);
	assert.equal(items[2].text, "\x1b[33mstatus: ask\x1b[39m");
	assert.equal(items[3].text, "\x1b[2m○\x1b[22m \x1b[37mbeta: FULL\x1b[39m");
});

test("wrapStatusItems wraps onto multiple lines instead of dropping statuses", () => {
	const items = normalizeExtensionStatuses(
		new Map([
			["custom-alpha", "custom-alpha: enabled"],
			["custom-beta", "○ beta: ACTIVE"],
			["some-other-extension", "other: ask"],
		]),
	);
	const wrapped = wrapStatusItems(items, 38, "  │  ");
	assert.ok(wrapped.length >= 2);
	const joined = wrapped.join(" ");
	assert.match(joined, /custom-alpha: enabled/);
	assert.match(joined, /beta: ACTIVE/);
	assert.match(joined, /other: ask/);
	// Verify order is preserved across wrapped lines.
	assert.ok(joined.indexOf("custom-alpha: enabled") < joined.indexOf("beta: ACTIVE"));
	assert.ok(joined.indexOf("beta: ACTIVE") < joined.indexOf("other: ask"));
});

test("default footer hides extension statuses", () => {
	const lines = layoutFooter(
		{
			cwd: "/home/alice/Projects/pi-packages",
			home: "/home/alice",
			gitBranch: "main",
			gitStats: null,
			provider: "example-provider",
			modelId: "example-model-v1",
			thinkingLevel: "high",
			totals: { input: 12_000, output: 3_400, cacheRead: 0, cacheWrite: 0, cost: 0 },
			contextTokens: 20_000,
			contextWindow: 200_000,
			contextPercent: 10,
			autoCompactEnabled: true,
			statuses: normalizeExtensionStatuses(new Map([["opencode-go-cache", "opencode-go-cache: enabled"]])),
		},
		PLAIN_THEME,
		110,
	);
	assert.equal(lines.length, 2);
	assert.ok(!lines.some((line) => line.includes("opencode-go-cache")));
});

test("layoutFooter renders all core fields and stays within requested width", () => {
	const lines = layoutFooter(
		{
			cwd: "/home/alice/Projects/pi-packages",
			home: "/home/alice",
			gitBranch: "main",
			gitStats: { added: 42, removed: 7 },
			provider: "example-provider",
			modelId: "example-model-v1",
			thinkingLevel: "max",
			totals: { input: 563_000, output: 98_000, cacheRead: 8_400_000, cacheWrite: 0, cost: 0.189 },
			contextTokens: 71_000,
			contextWindow: 1_000_000,
			contextPercent: 7.1,
			autoCompactEnabled: true,
			statuses: normalizeExtensionStatuses(
				new Map([
					["z-first", "z-first: ok"],
					["a-second", "a-second: ready"],
					["m-third", "m-third: idle"],
				]),
			),
		},
		PLAIN_THEME,
		110,
		DEFAULT_MEASURE,
		STATUSES_ON,
	);
	assert.equal(lines.length, 3);
	assert.match(lines[0], /~\/Projects\/pi-packages \(main\) \+42 -7/);
	assert.match(lines[0], /\(example-provider\) example-model-v1 • max/);
	assert.match(lines[1], /↑563k ↓98k R8\.4M CH\d+\.\d+% \$0\.189/);
	assert.match(lines[1], /7\.1%\/1\.0M \(auto\)/);
	assert.match(lines[2], /z-first: ok  │  a-second: ready  │  m-third: idle/);
	for (const line of lines) {
		assert.ok(Array.from(line).length <= 110);
	}
});

test("layoutFooter applies theme thinking token and handles narrow width gracefully", () => {
	const themed = layoutFooter(
		{
			cwd: "/home/alice/very/deeply/nested/project",
			home: "/home/alice",
			gitBranch: "feat/theme",
			gitStats: null,
			provider: "anthropic",
			modelId: "claude-sonnet-4-5",
			thinkingLevel: "high",
			totals: { input: 12_000, output: 3_400, cacheRead: 0, cacheWrite: 0, cost: 0.042 },
			contextTokens: 20_000,
			contextWindow: 200_000,
			contextPercent: 10,
			autoCompactEnabled: false,
			statuses: [],
		},
		TAG_THEME,
		100,
		TAG_MEASURE,
	);
	assert.equal(themed.length, 2);
	assert.match(themed[0], /<thinkingHigh>high<\/thinkingHigh>/);
	assert.match(themed[1], /\(manual\)/);
	for (const line of themed) {
		assert.ok(TAG_MEASURE.visibleWidth(line) <= 100);
	}

	// Verify real ANSI sequences work cleanly with DEFAULT_MEASURE.
	const ansiLines = layoutFooter(
		{
			cwd: "/home/alice/very/deeply/nested/project",
			home: "/home/alice",
			gitBranch: "feat/theme",
			gitStats: { added: 5, removed: 2 },
			provider: "anthropic",
			modelId: "claude-sonnet-4-5",
			thinkingLevel: "medium",
			totals: { input: 12_000, output: 3_400, cacheRead: 0, cacheWrite: 0, cost: 0.042 },
			contextTokens: 20_000,
			contextWindow: 200_000,
			contextPercent: 10,
			autoCompactEnabled: true,
			statuses: normalizeExtensionStatuses(new Map([["ext-one", "\x1b[32mone: ok\x1b[39m"]])),
		},
		ANSI_THEME,
		90,
		undefined,
		STATUSES_ON,
	);
	assert.equal(ansiLines.length, 3);
	assert.match(ansiLines[0], /claude-sonnet-4-5/);
	assert.match(ansiLines[2], /\x1b\[32mone: ok\x1b\[39m/);
	for (const line of ansiLines) {
		assert.ok(DEFAULT_MEASURE.visibleWidth(line) <= 90);
	}

	const narrow = layoutFooter(
		{
			cwd: "/home/alice/very/deeply/nested/project",
			home: "/home/alice",
			gitBranch: "main",
			gitStats: { added: 3, removed: 1 },
			provider: "example-provider",
			modelId: "example-model-v1",
			thinkingLevel: "max",
			totals: { input: 563_000, output: 98_000, cacheRead: 8_400_000, cacheWrite: 0, cost: 0.189 },
			contextTokens: 71_000,
			contextWindow: 1_000_000,
			contextPercent: 7.1,
			autoCompactEnabled: true,
			statuses: normalizeExtensionStatuses(new Map([["custom-status", "custom: ask"]])),
		},
		PLAIN_THEME,
		40,
		DEFAULT_MEASURE,
		STATUSES_ON,
	);
	assert.ok(narrow.length >= 3);
	for (const line of narrow) {
		assert.ok(Array.from(line).length <= 40, `line exceeded 40 chars: ${line}`);
	}
});

test("layoutFooter handles no model, non-git dir, free model cost, and unnormalized empty statuses", () => {
	const lines = layoutFooter(
		{
			cwd: "/tmp/scratch",
			gitBranch: null,
			gitStats: null,
			provider: null,
			modelId: null,
			thinkingLevel: null,
			totals: { input: 2000, output: 500, cacheRead: 0, cacheWrite: 0, cost: 0 },
			contextTokens: null,
			contextWindow: null,
			contextPercent: null,
			autoCompactEnabled: true,
			statuses: [
				{ key: "blank", text: "   " },
				{ key: "ansi-blank", text: "\x1b[31m\t\x1b[39m" },
			],
		},
		PLAIN_THEME,
		60,
	);
	assert.equal(lines.length, 2);
	assert.match(lines[0], /\/tmp\/scratch/);
	assert.match(lines[0], /no-model/);
	assert.doesNotMatch(lines[1], /\$0\.000/);

	const ultraNarrow = layoutFooter(
		{
			cwd: "/tmp/scratch",
			totals: { input: 2000, output: 500, cacheRead: 0, cacheWrite: 0, cost: 0 },
			autoCompactEnabled: false,
			statuses: [{ key: "alpha", text: "alpha: long status text" }],
		},
		PLAIN_THEME,
		10,
	);
	for (const line of ultraNarrow) {
		assert.ok(DEFAULT_MEASURE.visibleWidth(line) <= 10, `line exceeded width 10: ${line}`);
	}
});

test("renderFooterBorderLabels maps footer lines onto rounded border corners", () => {
	const input = {
		cwd: "/home/alice/Projects/pi-packages",
		home: "/home/alice",
		gitBranch: "main",
		gitStats: { added: 2, removed: 1 },
		speed: 42.34,
		provider: "opencode-go",
		modelId: "deepseek-v4.1-flash",
		thinkingLevel: "max",
		totals: { input: 1_300_000, output: 229_000, cacheRead: 20_000_000, cacheWrite: 0, cost: 0.41 },
		contextTokens: 76_000,
		contextWindow: 1_000_000,
		contextPercent: 7.6,
		autoCompactEnabled: true,
		statuses: normalizeExtensionStatuses(new Map([["opencode-go-cache", "opencode-go-cache: enabled"]])),
	};
	const labels = renderFooterBorderLabels(input, PLAIN_THEME, resolveConfig({}).footer);
	assert.match(labels.topLeft, /~\/Projects\/pi-packages \(main\) \+2 -1/);
	assert.match(labels.topRight, /42\.3 tok\/s \(opencode-go\) deepseek-v4\.1-flash • max/);
	assert.match(labels.bottomLeft, /↑1\.3M ↓229k R20M CH\d+\.\d+% \$0\.410/);
	assert.match(labels.bottomRight, /7\.6%\/1\.0M \(auto\)/);
	assert.ok(!labels.topRight.includes("opencode-go-cache"));
});
