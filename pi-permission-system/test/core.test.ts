import assert from "node:assert/strict";
import test from "node:test";
import {
	AUTOPILOT_BLOCKED_MARKER,
	AUTOPILOT_DONE_MARKER,
	buildAutopilotContinueContext,
	buildAutopilotStartContext,
	buildReviewUserPrompt,
	decideAutopilotBoundary,
	extractConversationContext,
	extractResponseText,
	formatToolInput,
	mergeConfigs,
	normalizeMode,
	parseAutopilotMaxContinues,
	parseConfig,
	parseReviewResponse,
	readPersistedState,
	REVIEW_SYSTEM_PROMPT,
	stripAutopilotMarkers,
} from "../src/core.ts";

test("normalizeMode accepts aliases and rejects junk", () => {
	assert.equal(normalizeMode("full"), "full");
	assert.equal(normalizeMode("Full Access"), "full");
	assert.equal(normalizeMode("ask_everytime"), "ask");
	assert.equal(normalizeMode("auto review"), "auto-review");
	assert.equal(normalizeMode("nope"), undefined);
	assert.equal(normalizeMode(42), undefined);
});

test("parseConfig handles valid config", () => {
	const { config, warnings } = parseConfig({
		mode: "auto-review",
		autoReview: { provider: "anthropic", model: "claude-haiku-4-5", reasoningEffort: "low", timeoutMs: 30000 },
	});
	assert.deepEqual(warnings, []);
	assert.deepEqual(config, {
		mode: "auto-review",
		autoReview: { provider: "anthropic", model: "claude-haiku-4-5", reasoningEffort: "low", timeoutMs: 30000 },
	});
});

test("parseConfig warns on invalid fields", () => {
	const { config, warnings } = parseConfig(
		{ mode: "bad", autoReview: { provider: "openai", reasoningEffort: "turbo", timeoutMs: 10 } },
		"test.json",
	);
	assert.equal(config.mode, undefined);
	assert.equal(config.autoReview, undefined);
	assert.equal(warnings.length, 4);
	assert.ok(warnings.every((w) => w.includes("test.json")));
});

test("parseConfig drops provider/model override when only one is set", () => {
	const { config, warnings } = parseConfig({ autoReview: { provider: "openai", timeoutMs: 5000 } });
	assert.equal(warnings.length, 1);
	assert.deepEqual(config.autoReview, { timeoutMs: 5000 });
});

test("parseConfig rejects non-objects", () => {
	const { config, warnings } = parseConfig([]);
	assert.deepEqual(config, {});
	assert.equal(warnings.length, 1);
});

test("mergeConfigs lets project override only what it sets", () => {
	const merged = mergeConfigs(
		{ mode: "ask", autoReview: { provider: "openai", model: "gpt-5-mini", timeoutMs: 10000 } },
		{ autoReview: { model: "gpt-5" } },
	);
	assert.deepEqual(merged, {
		mode: "ask",
		autoReview: { provider: "openai", model: "gpt-5", timeoutMs: 10000 },
	});
});

test("formatToolInput truncates long input", () => {
	const short = formatToolInput({ command: "ls" }, 100);
	assert.match(short, /"command": "ls"/);
	const long = formatToolInput({ text: "x".repeat(200) }, 50);
	assert.ok(long.length < 120);
	assert.match(long, /truncated/);
});

test("parseReviewResponse parses JSON and fenced JSON", () => {
	assert.deepEqual(parseReviewResponse('{"decision":"allow","reason":"read only"}'), {
		decision: "allow",
		reason: "read only",
	});
	assert.deepEqual(parseReviewResponse('```json\n{"decision":"deny","reason":"rm -rf"}\n```'), {
		decision: "deny",
		reason: "rm -rf",
	});
});

test("parseReviewResponse falls back to a bare allow/deny word", () => {
	assert.equal(parseReviewResponse("Deny: deletes the repository")?.decision, "deny");
	assert.equal(parseReviewResponse("Allow")?.decision, "allow");
});

test("parseReviewResponse rejects missing or unreadable decisions", () => {
	assert.equal(parseReviewResponse(""), null);
	assert.equal(parseReviewResponse("maybe later"), null);
	assert.equal(parseReviewResponse('{"decision":"maybe"}'), null);
});

test("extractResponseText pulls text blocks", () => {
	assert.equal(
		extractResponseText({
			content: [
				{ type: "thinking", thinking: "hmm" },
				{ type: "text", text: '{"decision":"allow","reason":"ok"}' },
			],
		}),
		'{"decision":"allow","reason":"ok"}',
	);
	assert.equal(extractResponseText({ content: "plain" }), "plain");
});

test("buildReviewUserPrompt includes call and context", () => {
	const prompt = buildReviewUserPrompt({
		cwd: "/tmp/project",
		toolName: "bash",
		input: { command: "rm -rf build" },
		annotations: { destructiveHint: true },
		conversationContext: "User: clean the build folder",
	});
	assert.match(prompt, /\/tmp\/project/);
	assert.match(prompt, /rm -rf build/);
	assert.match(prompt, /destructiveHint/);
	assert.match(prompt, /clean the build folder/);
	assert.match(REVIEW_SYSTEM_PROMPT, /JSON object/);
});

test("extractConversationContext keeps recent entries within budget", () => {
	const entries = [
		{ type: "message", message: { role: "user", content: [{ type: "text", text: "old request" }] } },
		{ type: "message", message: { role: "user", content: [{ type: "text", text: "new request" }] } },
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "bash", arguments: { command: "ls" } }] } },
		{ type: "message", message: { role: "toolResult", toolName: "bash", content: [{ type: "text", text: "file.txt" }] } },
		{ type: "custom", customType: "other" },
	];
	const context = extractConversationContext(entries, 110);
	assert.match(context, /new request/);
	assert.doesNotMatch(context, /old request/);
	assert.match(context, /tool call bash/);
	assert.match(context, /Tool result \(bash\)/);
});

test("extractConversationContext includes compaction summary", () => {
	const context = extractConversationContext([{ type: "compaction", summary: "Earlier work summary" }]);
	assert.match(context, /Conversation summary/);
	assert.match(context, /Earlier work summary/);
});


test("parseConfig validates autopilot fields", () => {
	const { config, warnings } = parseConfig({
		autopilot: { enabled: true, maxContinues: 5, stayInAutopilot: false },
	});
	assert.deepEqual(warnings, []);
	assert.deepEqual(config.autopilot, { enabled: true, maxContinues: 5, stayInAutopilot: false });

	const invalid = parseConfig({ autopilot: { enabled: "yes", maxContinues: 0, stayInAutopilot: 1 } }, "test.json");
	assert.equal(invalid.config.autopilot, undefined);
	assert.equal(invalid.warnings.length, 3);

	const badObject = parseConfig({ autopilot: [] });
	assert.equal(badObject.warnings.length, 1);
});

test("mergeConfigs merges autopilot settings independently", () => {
	const merged = mergeConfigs(
		{ autopilot: { enabled: true, maxContinues: 4, stayInAutopilot: false } },
		{ autopilot: { maxContinues: 8 } },
	);
	assert.deepEqual(merged.autopilot, { enabled: true, maxContinues: 8, stayInAutopilot: false });
});

test("parseAutopilotMaxContinues accepts integers 1-100", () => {
	assert.equal(parseAutopilotMaxContinues("10"), 10);
	assert.equal(parseAutopilotMaxContinues(1), 1);
	assert.equal(parseAutopilotMaxContinues(100), 100);
	assert.equal(parseAutopilotMaxContinues(0), undefined);
	assert.equal(parseAutopilotMaxContinues(101), undefined);
	assert.equal(parseAutopilotMaxContinues("1.5"), undefined);
	assert.equal(parseAutopilotMaxContinues(""), undefined);
});

test("stripAutopilotMarkers removes markers from text and blocks", () => {
	const single = stripAutopilotMarkers(`Done.\n\n${AUTOPILOT_DONE_MARKER}`);
	assert.equal(single.marker, "done");
	assert.equal(single.content, "Done.");

	const array = stripAutopilotMarkers([
		{ type: "thinking", thinking: AUTOPILOT_DONE_MARKER },
		{ type: "text", text: `Blocked on credentials.\n${AUTOPILOT_BLOCKED_MARKER}` },
	]);
	assert.equal(array.marker, "blocked");
	assert.deepEqual(array.content, [
		{ type: "thinking", thinking: AUTOPILOT_DONE_MARKER },
		{ type: "text", text: "Blocked on credentials." },
	]);

	const plain = stripAutopilotMarkers([{ type: "text", text: "Working on it" }]);
	assert.equal(plain.marker, undefined);
	assert.deepEqual(plain.content, [{ type: "text", text: "Working on it" }]);

	const both = stripAutopilotMarkers(`${AUTOPILOT_BLOCKED_MARKER} ${AUTOPILOT_DONE_MARKER}`);
	assert.equal(both.marker, "blocked");
});

test("autopilot context prompts include markers and runtime limits", () => {
	const start = buildAutopilotStartContext(7);
	const cont = buildAutopilotContinueContext(2, 7);
	assert.match(start, /AUTOPILOT_DONE/);
	assert.match(cont, /2\/7/);
});

test("decideAutopilotBoundary stops on markers, limits, and non-completed outcomes", () => {
	const base = { enabled: true, objective: true, outcome: "completed", continues: 0, maxContinues: 2 };
	assert.deepEqual(decideAutopilotBoundary({ ...base, enabled: false }), { action: "ignore" });
	assert.deepEqual(decideAutopilotBoundary({ ...base, objective: false }), { action: "ignore" });
	assert.deepEqual(decideAutopilotBoundary({ ...base, outcome: "error", marker: "done" }), {
		action: "stop",
		reason: "incomplete",
	});
	assert.deepEqual(decideAutopilotBoundary({ ...base, marker: "blocked" }), {
		action: "stop",
		reason: "blocked",
	});
	assert.deepEqual(decideAutopilotBoundary({ ...base, marker: "done" }), { action: "stop", reason: "done" });
	assert.deepEqual(decideAutopilotBoundary({ ...base, continues: 1 }), { action: "continue", continues: 2 });
	assert.deepEqual(decideAutopilotBoundary({ ...base, continues: 2 }), { action: "stop", reason: "limit" });
});

test("readPersistedState restores latest mode and autopilot independently", () => {
	const state = readPersistedState([
		{ type: "custom", customType: "permission-system", data: { mode: "full" } },
		{ type: "custom", customType: "other", data: { mode: "ask", autopilot: false } },
		{ type: "custom", customType: "permission-system", data: { autopilot: true } },
		{ type: "custom", customType: "permission-system", data: { mode: "ask", autopilot: false } },
		{ type: "custom", customType: "permission-system", data: { mode: "invalid" } },
	]);
	assert.deepEqual(state, { mode: "ask", autopilot: false });
	assert.deepEqual(readPersistedState(null), {});
});
