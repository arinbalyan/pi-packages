export type PermissionMode = "full" | "ask" | "auto-review";
export type ReviewDecision = "allow" | "deny";

export interface AutoReviewConfig {
	provider?: string;
	model?: string;
	reasoningEffort?: string;
	timeoutMs?: number;
}

export interface PermissionConfig {
	mode?: PermissionMode;
	autoReview?: AutoReviewConfig;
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

	return { config, warnings };
}

export function mergeConfigs(globalConfig: PermissionConfig, projectConfig: PermissionConfig): PermissionConfig {
	const merged: PermissionConfig = {};
	const mode = projectConfig.mode ?? globalConfig.mode;
	if (mode) merged.mode = mode;

	const autoReview = { ...(globalConfig.autoReview ?? {}), ...(projectConfig.autoReview ?? {}) };
	if (Object.keys(autoReview).length > 0) merged.autoReview = autoReview;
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
