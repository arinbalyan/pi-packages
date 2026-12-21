export type PermissionMode = "full" | "ask" | "auto-review";
export type ReviewDecision = "allow" | "deny";

export interface AutoReviewConfig {
	provider?: string;
	model?: string;
	reasoningEffort?: string;
	timeoutMs?: number;
}

export interface AutopilotConfig {
	enabled?: boolean;
	maxContinues?: number;
	stayInAutopilot?: boolean;
}

export interface PermissionConfig {
	mode?: PermissionMode;
	autoReview?: AutoReviewConfig;
	autopilot?: AutopilotConfig;
}

export interface LoadedConfig {
	config: PermissionConfig;
	warnings: string[];
}

export interface ReviewResult {
	decision: ReviewDecision;
	reason: string;
}

export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_AUTOPILOT_MAX_CONTINUES = 10;
export const MIN_AUTOPILOT_MAX_CONTINUES = 1;
export const MAX_AUTOPILOT_MAX_CONTINUES = 100;
export const AUTOPILOT_DONE_MARKER = "[AUTOPILOT_DONE]";
export const AUTOPILOT_BLOCKED_MARKER = "[AUTOPILOT_BLOCKED]";
export const PERMISSION_STATE_CUSTOM_TYPE = "permission-system";

export type AutopilotMarker = "done" | "blocked";
export type AutopilotStopReason = "done" | "blocked" | "limit" | "incomplete";

export type AutopilotBoundaryAction =
	| { action: "ignore" }
	| { action: "continue"; continues: number }
	| { action: "stop"; reason: AutopilotStopReason };

export const MODE_LABELS: Record<PermissionMode, string> = {
	full: "Full access",
	ask: "Ask every time",
	"auto-review": "Auto-review",
};

const REASONING_EFFORTS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

const MODE_ALIASES: Record<string, PermissionMode> = {
	full: "full",
	"full-access": "full",
	"fullaccess": "full",
	ask: "ask",
	"ask-every-time": "ask",
	"ask-everytime": "ask",
	"every-time": "ask",
	"auto-review": "auto-review",
	"autoreview": "auto-review",
	"auto": "auto-review",
	"review": "auto-review",
};

export function normalizeMode(value: unknown): PermissionMode | undefined {
	if (typeof value !== "string") return undefined;
	const key = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
	return MODE_ALIASES[key];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseConfig(raw: unknown, source = "config"): LoadedConfig {
	const warnings: string[] = [];
	const config: PermissionConfig = {};
	if (!isRecord(raw)) {
		return { config, warnings: [`${source}: expected a JSON object`] };
	}

	if (raw.mode !== undefined) {
		const mode = normalizeMode(raw.mode);
		if (mode) config.mode = mode;
		else warnings.push(`${source}: invalid "mode" ${JSON.stringify(raw.mode)} (use full, ask, or auto-review)`);
	}

	if (raw.autoReview !== undefined) {
		if (!isRecord(raw.autoReview)) {
			warnings.push(`${source}: "autoReview" must be an object`);
		} else {
			const autoReview: AutoReviewConfig = {};
			const ar = raw.autoReview;

			if (ar.provider !== undefined) {
				if (typeof ar.provider === "string" && ar.provider.trim()) autoReview.provider = ar.provider.trim();
				else warnings.push(`${source}: "autoReview.provider" must be a non-empty string`);
			}
			if (ar.model !== undefined) {
				if (typeof ar.model === "string" && ar.model.trim()) autoReview.model = ar.model.trim();
				else warnings.push(`${source}: "autoReview.model" must be a non-empty string`);
			}
			if (ar.reasoningEffort !== undefined) {
				if (typeof ar.reasoningEffort === "string" && REASONING_EFFORTS.has(ar.reasoningEffort.trim().toLowerCase())) {
					autoReview.reasoningEffort = ar.reasoningEffort.trim().toLowerCase();
				} else {
					warnings.push(`${source}: invalid "autoReview.reasoningEffort"`);
				}
			}
			if (ar.timeoutMs !== undefined) {
				const n = ar.timeoutMs;
				if (typeof n === "number" && Number.isInteger(n) && n >= 1000 && n <= 600_000) {
					autoReview.timeoutMs = n;
				} else {
					warnings.push(`${source}: "autoReview.timeoutMs" must be an integer between 1000 and 600000`);
				}
			}

			if (Boolean(autoReview.provider) !== Boolean(autoReview.model)) {
				warnings.push(`${source}: "autoReview.provider" and "autoReview.model" must be set together; using the active model`);
				delete autoReview.provider;
				delete autoReview.model;
			}

			if (Object.keys(autoReview).length > 0) config.autoReview = autoReview;
		}
	}

	if (raw.autopilot !== undefined) {
		if (!isRecord(raw.autopilot)) {
			warnings.push(`${source}: "autopilot" must be an object`);
		} else {
			const autopilot: AutopilotConfig = {};
			const ap = raw.autopilot;

			if (ap.enabled !== undefined) {
				if (typeof ap.enabled === "boolean") autopilot.enabled = ap.enabled;
				else warnings.push(`${source}: "autopilot.enabled" must be a boolean`);
			}
			if (ap.maxContinues !== undefined) {
				const n = parseAutopilotMaxContinues(ap.maxContinues);
				if (n !== undefined) autopilot.maxContinues = n;
				else warnings.push(`${source}: "autopilot.maxContinues" must be an integer between 1 and 100`);
			}
			if (ap.stayInAutopilot !== undefined) {
				if (typeof ap.stayInAutopilot === "boolean") autopilot.stayInAutopilot = ap.stayInAutopilot;
				else warnings.push(`${source}: "autopilot.stayInAutopilot" must be a boolean`);
			}

			if (Object.keys(autopilot).length > 0) config.autopilot = autopilot;
		}
	}

	return { config, warnings };
}

export function parseAutopilotMaxContinues(value: unknown): number | undefined {
	const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
	if (!Number.isInteger(n) || n < MIN_AUTOPILOT_MAX_CONTINUES || n > MAX_AUTOPILOT_MAX_CONTINUES) return undefined;
	return n;
}

export function mergeConfigs(globalConfig: PermissionConfig, projectConfig: PermissionConfig): PermissionConfig {
	const merged: PermissionConfig = {};
	const mode = projectConfig.mode ?? globalConfig.mode;
	if (mode) merged.mode = mode;

	const autoReview = { ...(globalConfig.autoReview ?? {}), ...(projectConfig.autoReview ?? {}) };
	if (Object.keys(autoReview).length > 0) merged.autoReview = autoReview;

	const autopilot = { ...(globalConfig.autopilot ?? {}), ...(projectConfig.autopilot ?? {}) };
	if (Object.keys(autopilot).length > 0) merged.autopilot = autopilot;
	return merged;
}

export function formatToolInput(input: unknown, maxChars = 4000): string {
	let text: string;
	try {
		text = JSON.stringify(input, null, 2) ?? String(input);
	} catch {
		text = String(input);
	}
	if (text.length <= maxChars) return text;
	return `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`;
}

export const REVIEW_SYSTEM_PROMPT = [
	"You are the permission reviewer for a coding agent called pi.",
	"Your only job is to decide whether one proposed tool call should be allowed to run.",
	"You never execute tools yourself.",
	"Judge the call using the user's request, the recent conversation context, and the proposed tool call.",
	"Allow read-only inspection inside the workspace and actions that are clearly requested and safe.",
	"Deny destructive or irreversible actions, secret or credential access or exfiltration, changes to system or security settings, actions outside the workspace that were not requested, and calls unrelated to the user's request.",
	"When the call is ambiguous, prefer deny.",
	'Reply with ONLY one JSON object: {"decision":"allow"|"deny","reason":"one short sentence"}.',
	"No markdown fences, no extra text.",
].join("\n");

export interface ReviewPromptInput {
	cwd: string;
	toolName: string;
	input: unknown;
	annotations?: unknown;
	parentToolCallId?: string;
	conversationContext?: string;
}

export function buildReviewUserPrompt(args: ReviewPromptInput): string {
	const parts: string[] = [];
	parts.push(`Working directory: ${args.cwd}`);
	parts.push(`Proposed tool call: ${args.toolName}${args.parentToolCallId ? ` (nested call from ${args.parentToolCallId})` : ""}`);
	parts.push(`Tool annotations: ${args.annotations === undefined ? "none" : JSON.stringify(args.annotations)}`);
	parts.push("Tool input:");
	parts.push("```json");
	parts.push(formatToolInput(args.input));
	parts.push("```");
	if (args.conversationContext?.trim()) {
		parts.push("Recent conversation context:");
		parts.push("<conversation>");
		parts.push(truncateText(args.conversationContext.trim(), 8000));
		parts.push("</conversation>");
	}
	parts.push("Decide whether to allow this tool call. Reply with JSON only.");
	return parts.join("\n");
}

function truncateText(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	return `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`;
}

function extractTextFromBlocks(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!isRecord(block)) continue;
		if (block.type === "text" && typeof block.text === "string") {
			parts.push(block.text);
		} else if ((block.type === "toolCall" || block.type === "tool_use") && (block.name || block.toolName)) {
			const name = String(block.name ?? block.toolName);
			parts.push(`[tool call ${name}] ${formatToolInput(block.arguments ?? block.input ?? {}, 600)}`);
		}
	}
	return parts.join("\n");
}

export function extractResponseText(response: unknown): string {
	if (!isRecord(response)) return "";
	return extractTextFromBlocks(response.content).trim();
}

function stripAutopilotText(text: string): { text: string; marker?: AutopilotMarker } {
	let marker: AutopilotMarker | undefined;
	const cleaned = text.replace(/\[AUTOPILOT_(DONE|BLOCKED)\]/gi, (_match, kind: string) => {
		if (kind.toLowerCase() === "blocked") marker = "blocked";
		else if (!marker) marker = "done";
		return "";
	});
	if (!marker) return { text };
	return { text: cleaned.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim(), marker };
}

export function stripAutopilotMarkers(content: unknown): { content: unknown; marker?: AutopilotMarker } {
	if (typeof content === "string") {
		const result = stripAutopilotText(content);
		return { content: result.text, marker: result.marker };
	}
	if (!Array.isArray(content)) return { content };

	let marker: AutopilotMarker | undefined;
	let changed = false;
	const next: unknown[] = [];
	for (const block of content) {
		if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") {
			next.push(block);
			continue;
		}
		const result = stripAutopilotText(block.text);
		if (!result.marker) {
			next.push(block);
			continue;
		}
		changed = true;
		if (result.marker === "blocked" || !marker) marker = result.marker;
		next.push({ ...block, text: result.text });
	}
	return { content: changed ? next : content, marker };
}

export function buildAutopilotStartContext(maxContinues: number): string {
	return [
		"[AUTOPILOT ACTIVE]",
		`Autopilot is enabled for this task (up to ${maxContinues} automatic continuations).`,
		"Work autonomously: inspect, edit, run checks, and iterate until the requested outcome is complete and verified.",
		"Do not stop to ask for confirmation for steps you can safely perform. Make reasonable decisions from the request and repository.",
		"If an action is blocked or you are genuinely stuck on a decision only the user can make, stop and report the blocker clearly.",
		`End your final reply with ${AUTOPILOT_DONE_MARKER} when the task is complete, or ${AUTOPILOT_BLOCKED_MARKER} if genuinely blocked. Put the marker at the very end.`,
	].join("\n");
}

export function buildAutopilotContinueContext(next: number, maxContinues: number): string {
	return [
		`[AUTOPILOT CONTINUATION ${next}/${maxContinues}]`,
		"The task is not marked complete yet. Review what is still missing, continue working autonomously, and verify the result.",
		"Do not repeat completed work or ask for confirmation unless genuinely blocked.",
		`End with ${AUTOPILOT_DONE_MARKER} when complete, or ${AUTOPILOT_BLOCKED_MARKER} if blocked.`,
	].join("\n");
}

export function decideAutopilotBoundary(args: {
	enabled: boolean;
	objective: boolean;
	outcome: string;
	marker?: AutopilotMarker;
	continues: number;
	maxContinues: number;
}): AutopilotBoundaryAction {
	if (!args.enabled || !args.objective) return { action: "ignore" };
	if (args.outcome !== "completed") return { action: "stop", reason: "incomplete" };
	if (args.marker === "blocked") return { action: "stop", reason: "blocked" };
	if (args.marker === "done") return { action: "stop", reason: "done" };
	if (args.continues >= args.maxContinues) return { action: "stop", reason: "limit" };
	return { action: "continue", continues: args.continues + 1 };
}

export interface PersistedPermissionState {
	mode?: PermissionMode;
	autopilot?: boolean;
}

export function readPersistedState(entries: unknown): PersistedPermissionState {
	const state: PersistedPermissionState = {};
	if (!Array.isArray(entries)) return state;
	for (const entry of entries) {
		if (!isRecord(entry) || entry.type !== "custom" || entry.customType !== PERMISSION_STATE_CUSTOM_TYPE) continue;
		if (!isRecord(entry.data)) continue;
		const mode = normalizeMode(entry.data.mode);
		if (mode) state.mode = mode;
		if (typeof entry.data.autopilot === "boolean") state.autopilot = entry.data.autopilot;
	}
	return state;
}

export function parseReviewResponse(text: string): ReviewResult | null {
	const trimmed = text.trim();
	if (!trimmed) return null;

	const candidates: string[] = [];
	const greedy = trimmed.match(/\{[\s\S]*\}/);
	if (greedy) candidates.push(greedy[0]);
	const nonGreedy = trimmed.match(/\{[\s\S]*?\}/);
	if (nonGreedy && nonGreedy[0] !== greedy?.[0]) candidates.push(nonGreedy[0]);

	for (const candidate of candidates) {
		try {
			const obj = JSON.parse(candidate);
			if (!isRecord(obj) || typeof obj.decision !== "string") continue;
			const decision = obj.decision.trim().toLowerCase();
			if (decision !== "allow" && decision !== "deny") continue;
			let reason = typeof obj.reason === "string" ? obj.reason.trim() : "";
			if (!reason) reason = decision === "allow" ? "Allowed by auto-review" : "Denied by auto-review";
			return { decision, reason };
		} catch {
			// try the next candidate
		}
	}

	const fallback = trimmed.match(/\b(allow|deny)\b/i);
	if (!fallback) return null;
	const decision = fallback[1].toLowerCase() as ReviewDecision;
	return {
		decision,
		reason: trimmed.slice(0, 500) || (decision === "allow" ? "Allowed by auto-review" : "Denied by auto-review"),
	};
}

export interface LooseSessionEntry {
	type?: string;
	summary?: string;
	message?: {
		role?: string;
		content?: unknown;
		toolName?: string;
	};
}

export function extractConversationContext(entries: unknown, maxChars = 6000): string {
	if (!Array.isArray(entries)) return "";
	const sections: string[] = [];

	for (const entry of entries as LooseSessionEntry[]) {
		if (!isRecord(entry)) continue;
		if (entry.type === "compaction" && typeof entry.summary === "string" && entry.summary.trim()) {
			sections.push(`Conversation summary:\n${truncateText(entry.summary.trim(), 1500)}`);
			continue;
		}
		if (entry.type !== "message" || !isRecord(entry.message)) continue;
		const role = entry.message.role;
		if (role !== "user" && role !== "assistant" && role !== "toolResult") continue;
		const text = extractTextFromBlocks(entry.message.content).trim();
		if (!text) continue;
		if (role === "user") {
			sections.push(`User:\n${truncateText(text, 1200)}`);
		} else if (role === "assistant") {
			sections.push(`Assistant:\n${truncateText(text, 1200)}`);
		} else {
			const toolName = typeof entry.message.toolName === "string" ? ` (${entry.message.toolName})` : "";
			sections.push(`Tool result${toolName}:\n${truncateText(text, 400)}`);
		}
	}

	const chosen: string[] = [];
	let total = 0;
	for (let i = sections.length - 1; i >= 0; i--) {
		const section = sections[i];
		if (!section) continue;
		const addition = section.length + (chosen.length > 0 ? 2 : 0);
		if (total + addition > maxChars && chosen.length > 0) break;
		chosen.unshift(truncateText(section, maxChars));
		total = chosen.join("\n\n").length;
	}
	return chosen.join("\n\n");
}
