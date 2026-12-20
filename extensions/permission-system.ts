import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	buildReviewUserPrompt,
	DEFAULT_TIMEOUT_MS,
	extractConversationContext,
	extractResponseText,
	formatToolInput,
	mergeConfigs,
	MODE_LABELS,
	normalizeMode,
	parseConfig,
	parseReviewResponse,
	REVIEW_SYSTEM_PROMPT,
	type AutoReviewConfig,
	type LoadedConfig,
	type PermissionConfig,
	type PermissionMode,
} from "../src/core.ts";

const EXTENSION_NAME = "permission-system";
const CONFIG_FILE = "permission-system.json";
const STATE_ENTRY = "permission-system";
const DEFAULT_MODE: PermissionMode = "ask";
const VALID_MODES: PermissionMode[] = ["full", "ask", "auto-review"];

function readConfigFile(path: string, warnings: string[]): PermissionConfig {
	if (!existsSync(path)) return {};
	try {
		const raw = JSON.parse(readFileSync(path, "utf-8"));
		const loaded: LoadedConfig = parseConfig(raw, path);
		warnings.push(...loaded.warnings);
		return loaded.config;
	} catch (error) {
		warnings.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
		return {};
	}
}

function loadConfig(ctx: ExtensionContext): LoadedConfig {
	const warnings: string[] = [];
	const globalConfig = readConfigFile(join(getAgentDir(), CONFIG_FILE), warnings);
	let projectConfig: PermissionConfig = {};
	if (ctx.isProjectTrusted()) {
		projectConfig = readConfigFile(join(ctx.cwd, CONFIG_DIR_NAME, CONFIG_FILE), warnings);
	} else {
		const projectPath = join(ctx.cwd, CONFIG_DIR_NAME, CONFIG_FILE);
		if (existsSync(projectPath)) {
			warnings.push(`${projectPath}: project is not trusted; ignoring project permission config`);
		}
	}
	return { config: mergeConfigs(globalConfig, projectConfig), warnings };
}

function combineSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
	const timeout = AbortSignal.timeout(timeoutMs);
	if (signal) return AbortSignal.any([signal, timeout]);
	return timeout;
}

function resolveReviewerModel(ctx: ExtensionContext, autoReview: AutoReviewConfig | undefined) {
	const registry = ctx.modelRegistry;
	if (autoReview?.provider && autoReview.model) {
		const model = registry.find(autoReview.provider, autoReview.model);
		if (!model) {
			return { error: `auto-review model ${autoReview.provider}/${autoReview.model} not found` as const };
		}
		if (!registry.hasConfiguredAuth(model)) {
			return { error: `no authentication configured for ${autoReview.provider}/${autoReview.model}` as const };
		}
		return { model } as const;
	}
	if (!ctx.model) return { error: "no active model for auto-review" as const };
	if (!registry.hasConfiguredAuth(ctx.model)) {
		return { error: `no authentication configured for ${ctx.model.provider}/${ctx.model.id}` as const };
	}
	return { model: ctx.model } as const;
}

export default function permissionSystem(pi: ExtensionAPI) {
	let mode: PermissionMode = DEFAULT_MODE;
	let autoReviewConfig: AutoReviewConfig | undefined;

	pi.registerFlag("permission-mode", {
		description: "Permission mode: full, ask, or auto-review",
		type: "string",
		default: "",
	});

	function updateStatus(ctx: ExtensionContext): void {
		const label = mode === "full" ? "full" : mode === "ask" ? "ask" : "auto-review";
		const color = mode === "full" ? "success" : mode === "ask" ? "warning" : "accent";
		ctx.ui.setStatus(EXTENSION_NAME, ctx.ui.theme.fg(color, `perm: ${label}`));
	}

	function setMode(next: PermissionMode, ctx: ExtensionContext): void {
		mode = next;
		pi.appendEntry(STATE_ENTRY, { mode });
		updateStatus(ctx);
		ctx.ui.notify(`Permission mode: ${MODE_LABELS[mode]}`, "info");
	}

	function describeAutoReview(): string {
		if (!autoReviewConfig?.provider || !autoReviewConfig.model) return "active pi model (same as current session)";
		return `${autoReviewConfig.provider}/${autoReviewConfig.model}`;
	}

	async function askUser(
		ctx: ExtensionContext,
		event: { toolName: string; input: unknown },
		note?: string,
	): Promise<{ block: true; reason: string } | undefined> {
		if (!ctx.hasUI) {
			return {
				block: true,
				reason: `${event.toolName} needs permission, but no interactive UI is available${note ? ` (${note})` : ""}. Starting permission mode: ask`,
			};
		}

		const lines = [formatToolInput(event.input, 1500)];
		if (note) lines.unshift(note);
		const allowed = await ctx.ui.confirm(`Allow ${event.toolName}?`, lines.join("\n\n"), {
			blockedKind: "permission",
		});
		if (!allowed) return { block: true, reason: "Blocked by user" };
		return undefined;
	}

	async function handleAutoReview(
		event: { toolName: string; input: unknown; parentToolCallId?: string },
		ctx: ExtensionContext,
	): Promise<{ block: true; reason: string } | undefined> {
		const resolved = resolveReviewerModel(ctx, autoReviewConfig);
		if ("error" in resolved) {
			if (ctx.hasUI) ctx.ui.notify(`Auto-review unavailable: ${resolved.error}`, "warning");
			return askUser(ctx, event, `Auto-review unavailable: ${resolved.error}`);
		}

		const model = resolved.model;
		const recentEntries = ctx.sessionManager.getBranch();
		const conversationContext = extractConversationContext(recentEntries);
		const annotations = pi.getAllTools().find((tool) => tool.name === event.toolName)?.annotations;
		const prompt = buildReviewUserPrompt({
			cwd: ctx.cwd,
			toolName: event.toolName,
			input: event.input,
			annotations,
			parentToolCallId: event.parentToolCallId,
			conversationContext,
		});

		const timeoutMs = autoReviewConfig?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		const signal = combineSignals(ctx.signal, timeoutMs);
		const reasoningEffort = autoReviewConfig?.reasoningEffort ?? "low";

		let response: Awaited<ReturnType<typeof ctx.modelRegistry.complete>>;
		try {
			response = await ctx.modelRegistry.complete(
				model,
				{
					systemPrompt: REVIEW_SYSTEM_PROMPT,
					messages: [
						{
							role: "user",
							content: [{ type: "text", text: prompt }],
							timestamp: Date.now(),
						},
					],
				},
				{ signal, reasoningEffort: reasoningEffort as never, sessionId: ctx.sessionManager.getSessionId() },
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const failure = `auto-review request failed: ${message}`;
			if (ctx.hasUI) ctx.ui.notify(failure, "warning");
			return askUser(ctx, event, failure);
		}

		if (response.stopReason === "error" || response.stopReason === "aborted") {
			const failure = `auto-review ${response.stopReason === "aborted" ? "timed out or was cancelled" : `failed: ${response.errorMessage ?? "provider error"}`}`;
			if (ctx.hasUI) ctx.ui.notify(failure, "warning");
			return askUser(ctx, event, failure);
		}

		const parsed = parseReviewResponse(extractResponseText(response));
		if (!parsed) {
			const failure = "auto-review returned an unreadable decision";
			if (ctx.hasUI) ctx.ui.notify(failure, "warning");
			return askUser(ctx, event, failure);
		}

		if (parsed.decision === "allow") return undefined;

		const reason = `Auto-review denied ${event.toolName}: ${parsed.reason}`;
		if (ctx.hasUI) ctx.ui.notify(reason, "warning");
		return { block: true, reason };
	}

	pi.registerCommand("permissions", {
		description: "Show or change the permission mode (full, ask, auto-review)",
		getArgumentCompletions: (prefix: string) => {
			const items = [...VALID_MODES, "status"].map((value) => ({ value, label: value }));
			const filtered = items.filter((item) => item.value.startsWith(prefix.trim()));
			return filtered.length > 0 ? filtered : null;
		},
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			if (!trimmed) {
				if (!ctx.hasUI) {
					ctx.ui.notify(
						`Permission mode: ${MODE_LABELS[mode]} (auto-review model: ${describeAutoReview()})`,
						"info",
					);
					return;
				}
				const labels = VALID_MODES.map((candidate) => {
					const marker = candidate === mode ? "●" : "○";
					return `${marker} ${MODE_LABELS[candidate]} (${candidate})`;
				});
				const choice = await ctx.ui.select("Select permission mode:", labels, { blockedKind: "permission" });
				if (!choice) return;
				const next = normalizeMode(choice.match(/\(([^)]+)\)/)?.[1] ?? "");
				if (next) setMode(next, ctx);
				return;
			}

			if (trimmed === "status") {
				const extra = mode === "auto-review" ? `\nAuto-review model: ${describeAutoReview()}` : "";
				ctx.ui.notify(`Permission mode: ${MODE_LABELS[mode]} (${mode})${extra}`, "info");
				return;
			}

			const next = normalizeMode(trimmed);
			if (!next) {
				ctx.ui.notify(`Unknown permission mode "${trimmed}". Use full, ask, auto-review, or status.`, "warning");
				return;
			}
			setMode(next, ctx);
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		const loaded = loadConfig(ctx);
		autoReviewConfig = loaded.config.autoReview;

		const flagMode = normalizeMode(pi.getFlag("permission-mode"));
		let persistedMode: PermissionMode | undefined;
		for (const entry of ctx.sessionManager.getBranch()) {
			const candidate = entry as { type?: string; customType?: string; data?: { mode?: unknown } };
			if (candidate.type === "custom" && candidate.customType === STATE_ENTRY) {
				const parsed = normalizeMode(candidate.data?.mode);
				if (parsed) persistedMode = parsed;
			}
		}

		mode = flagMode ?? persistedMode ?? loaded.config.mode ?? DEFAULT_MODE;
		updateStatus(ctx);

		for (const warning of loaded.warnings) {
			ctx.ui.notify(`${EXTENSION_NAME}: ${warning}`, "warning");
		}
	});

	pi.on("model_select", async (_event, ctx) => {
		updateStatus(ctx);
	});

	pi.on("tool_call", async (event, ctx) => {
		if (mode === "full") return undefined;
		if (mode === "ask") return askUser(ctx, event);
		return handleAutoReview(event, ctx);
	});
}
