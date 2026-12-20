import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG, resolveConfig } from "../src/config.ts";
import {
	buildEditResultLines,
	buildWriteResultLines,
	createLineComponent,
	renderBashCall,
	renderEditCall,
	renderGrepCall,
	renderLsCall,
	renderReadCall,
	renderWriteCall,
	type ToolRenderTheme,
} from "../src/tool-renderers.ts";
import { DEFAULT_MEASURE } from "../src/footer.ts";

const PLAIN_THEME: ToolRenderTheme = {
	fg: (_token, text) => text,
	bg: (_token, text) => text,
	bold: (text) => text,
};

const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;

function visible(line: string): number {
	return DEFAULT_MEASURE.visibleWidth(line);
}

function renderLines(component: { render(width: number): string[] }, width: number): string[] {
	return component.render(width).flatMap((line) => line.split("\n"));
}

function sampleDiff(): string {
	return ["@@ -1,3 +1,3 @@", " keep", "-const total = price * quantity;", "+const total = price * count;", " tail"].join("\n");
}

test("createLineComponent caches per width and invalidates", () => {
	let calls = 0;
	const component = createLineComponent((width) => {
		calls++;
		return [String(width)];
	});
	assert.deepEqual(component.render(20), ["20"]);
	assert.deepEqual(component.render(20), ["20"]);
	assert.equal(calls, 1);
	assert.deepEqual(component.render(30), ["30"]);
	assert.equal(calls, 2);
	component.invalidate();
	assert.deepEqual(component.render(20), ["20"]);
	assert.equal(calls, 3);
});

test("read call header shows the path and inclusive range", () => {
	const lines = renderLines(renderReadCall({ path: "/repo/src/app.ts", offset: 1, limit: 15 }, PLAIN_THEME), 80);
	assert.match(lines[0], /read/);
	assert.match(lines[0], /\/repo\/src\/app\.ts/);
	assert.match(lines[0], /:1-15/);
});

test("grep and ls call headers summarize args", () => {
	const grep = renderLines(renderGrepCall({ pattern: "TODO", path: "/repo" } as unknown, PLAIN_THEME), 80);
	assert.match(grep[0], /\/TODO\//);
	assert.match(grep[0], /in \/repo/);
	const ls = renderLines(renderLsCall({ path: "/repo" } as unknown, PLAIN_THEME), 80);
	assert.match(ls[0], /ls \/repo/);
});

test("edit call header shows path and multi-edit count", () => {
	const multi = renderLines(
		renderEditCall({ path: "/repo/a.ts", edits: [{ oldText: "a", newText: "b" }, { oldText: "c", newText: "d" }] } as unknown, PLAIN_THEME, { cwd: "/repo" } as never),
		80,
	);
	assert.match(multi[0], /edit a\.ts \(2 edits\)/);
	const single = renderLines(
		renderEditCall({ path: "/repo/a.ts", oldText: "a", newText: "b" } as unknown, PLAIN_THEME, { cwd: "/repo" } as never),
		80,
	);
	assert.doesNotMatch(single[0], /edits/);
});

test("write call header shows path and byte size", () => {
	const lines = renderLines(renderWriteCall({ path: "/repo/out.txt", content: "hello" } as unknown, PLAIN_THEME, { cwd: "/repo" } as never), 80);
	assert.match(lines[0], /write out\.txt/);
	assert.match(lines[0], /5B/);
});

test("edit result renders diff rows with stats and respects config maxLines", () => {
	const result = { content: [{ type: "text", text: "ok" }], details: { diff: sampleDiff(), firstChangedLine: 2 } };
	const lines = buildEditResultLines({
		result,
		options: { expanded: false },
		theme: PLAIN_THEME,
		context: { cwd: "/repo" } as never,
		config: DEFAULT_CONFIG,
		width: 60,
	});
	assert.match(lines[0], /\+1 -1/);
	assert.match(lines[0], /L2/);
	assert.ok(lines.some((line) => line.includes("const total = price * quantity;")));
	for (const line of lines) assert.ok(visible(line) <= 60);

	const tight = resolveConfig({ diff: { maxLines: 1 } });
	const tightLines = buildEditResultLines({
		result,
		options: { expanded: false },
		theme: PLAIN_THEME,
		context: { cwd: "/repo" } as never,
		config: tight,
		width: 60,
	});
	assert.match(tightLines.at(-1) ?? "", /more diff lines/);
});

test("expanded edit results use the expanded limit", () => {
	const result = { content: [], details: { diff: sampleDiff() } };
	const collapsed = buildEditResultLines({
		result,
		options: {},
		theme: PLAIN_THEME,
		context: {} as never,
		config: resolveConfig({ diff: { maxLines: 2, expandedMaxLines: 100 } }),
		width: 60,
	});
	const expanded = buildEditResultLines({
		result,
		options: { expanded: true },
		theme: PLAIN_THEME,
		context: {} as never,
		config: resolveConfig({ diff: { maxLines: 2, expandedMaxLines: 100 } }),
		width: 60,
	});
	assert.ok(expanded.length > collapsed.length);
});

test("edit result falls back to args edits when details have no diff", () => {
	const lines = buildEditResultLines({
		result: { content: [{ type: "text", text: "applied" }] },
		options: {},
		theme: PLAIN_THEME,
		context: { args: { edits: [{ oldText: "before", newText: "after" }] } } as never,
		config: DEFAULT_CONFIG,
		width: 60,
	});
	assert.ok(lines.some((line) => line.includes("before")));
	assert.ok(lines.some((line) => line.includes("after")));
});

test("edit result handles partial, error, and empty states", () => {
	const partial = buildEditResultLines({
		result: {},
		options: { isPartial: true },
		theme: PLAIN_THEME,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 60,
	});
	assert.match(partial[0], /editing/);

	const error = buildEditResultLines({
		result: { content: [{ type: "text", text: "first failure\nsecond line" }], isError: true },
		options: {},
		theme: PLAIN_THEME,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 60,
	});
	assert.match(error[0], /error/);
	assert.match(error[0], /first failure/);
	assert.match(error[1], /second line/);

	const empty = buildEditResultLines({
		result: { content: [{ type: "text", text: "applied" }] },
		options: {},
		theme: PLAIN_THEME,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 60,
	});
	assert.match(empty[0], /applied/);
});

test("write result renders numbered content with metadata and collapse hint", () => {
	const content = Array.from({ length: 20 }, (_, i) => `row ${i + 1}`).join("\n");
	const lines = buildWriteResultLines({
		result: { content: [] },
		options: {},
		theme: PLAIN_THEME,
		context: { args: { content } } as never,
		config: DEFAULT_CONFIG,
		width: 50,
	});
	assert.match(lines[0], /\+20/);
	assert.match(lines[0], /lines/);
	assert.ok(lines.some((line) => line.includes("row 1")));
	assert.ok(!lines.some((line) => line.includes("row 20")));
	assert.match(lines.at(-1) ?? "", /more lines/);
});

test("write result handles partial and error states", () => {
	const partial = buildWriteResultLines({
		result: {},
		options: { isPartial: true },
		theme: PLAIN_THEME,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 50,
	});
	assert.match(partial[0], /writing/);
	const error = buildWriteResultLines({
		result: { content: [{ type: "text", text: "disk full" }], isError: true },
		options: {},
		theme: PLAIN_THEME,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 50,
	});
	assert.match(error[0], /disk full/);
});

test("rendered rows keep ANSI intact and never exceed the width", () => {
	const ansiTheme: ToolRenderTheme = {
		fg: (_token, text) => `\x1b[36m${text}\x1b[39m`,
		bg: (_token, text) => `\x1b[46m${text}\x1b[49m`,
		bold: (text) => `\x1b[1m${text}\x1b[22m`,
	};
	const lines = buildEditResultLines({
		result: { content: [], details: { diff: sampleDiff() } },
		options: {},
		theme: ansiTheme,
		context: {} as never,
		config: DEFAULT_CONFIG,
		width: 40,
	});
	for (const line of lines) {
		assert.ok(visible(line) <= 40, `too wide: ${JSON.stringify(line)}`);
		assert.ok(!line.replace(ANSI_RE, "").includes("\x1b"));
	}
});


test("bash call shows the entire multiline command without truncation", () => {
	const component = renderBashCall(
		{ command: "cd /repo && python3 - <<'PY'\np=Path('src/a.ts')\nprint(p)\nPY" },
		PLAIN_THEME,
		{
			args: {},
			state: {},
			executionStarted: false,
			isPartial: false,
			isError: false,
			invalidate() {},
		} as never,
	);
	const lines = component.render(80);
	assert.ok(lines.length > 1);
	assert.ok(lines.every((line) => !line.includes("\n")));
	assert.ok(lines.some((line) => line.includes("python3 - <<'PY'")));
	assert.ok(lines.some((line) => line.includes("p=Path('src/a.ts')")));
	assert.ok(lines.some((line) => line.includes("print(p)")));
	assert.ok(lines.some((line) => line.includes("PY")));
	assert.ok(lines.every((line) => !line.includes("lines")));
});

test("bash call wraps long commands to the available width", () => {
	const command = `echo ${"x".repeat(120)}`;
	const component = renderBashCall(
		{ command },
		PLAIN_THEME,
		{
			args: {},
			state: {},
			executionStarted: false,
			isPartial: false,
			isError: false,
			invalidate() {},
		} as never,
	);
	const lines = component.render(40);
	assert.ok(lines.length > 1);
	for (const line of lines) {
		assert.ok(visible(line) <= 40, `too wide: ${JSON.stringify(line)}`);
	}
	assert.equal(lines.map((line) => line.slice(2)).join(""), command);
});
