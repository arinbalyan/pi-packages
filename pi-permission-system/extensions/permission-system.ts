import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	buildAutopilotContinueContext,
	buildAutopilotStartContext,
	buildReviewUserPrompt,
	decideAutopilotBoundary,
	DEFAULT_AUTOPILOT_MAX_CONTINUES,
	DEFAULT_TIMEOUT_MS,
	extractConversationContext,
	extractResponseText,
	formatToolInput,
	MAX_AUTOPILOT_MAX_CONTINUES,
	mergeConfigs,
	MIN_AUTOPILOT_MAX_CONTINUES,
	MODE_LABELS,
	normalizeMode,
	parseAutopilotMaxContinues,
	parseConfig,
	parseReviewResponse,
	PERMISSION_STATE_CUSTOM_TYPE,
	readPersistedState,
	REVIEW_SYSTEM_PROMPT,
	stripAutopilotMarkers,
	type AutoReviewConfig,
	type AutopilotMarker,
	type AutopilotStopReason,
	type LoadedConfig,
	type PermissionConfig,
	type PermissionMode,
} from "../src/core.ts";

const EXTENSION_NAME = "permission-system";
const AUTOPILOT_STATUS_KEY = "autopilot";
const CONFIG_FILE = "permission-system.json";
const STATE_ENTRY = PERMISSION_STATE_CUSTOM_TYPE;
const DEFAULT_MODE: PermissionMode = "auto-review";
const VALID_MODES: PermissionMode[] = ["full", "ask", "auto-review"];
const AUTOPILOT_MODE = "autopilot";
const PERMISSION_CHOICES = [...VALID_MODES, AUTOPILOT_MODE] as const;
type PermissionChoice = (typeof PERMISSION_CHOICES)[number];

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
	let autopilotEnabled = false;
	let autopilotMaxContinues = DEFAULT_AUTOPILOT_MAX_CONTINUES;
	let autopilotStay = true;
	let autopilotObjective = false;
	let autopilotContinues = 0;
	let autopilotMarker: AutopilotMarker | undefined;

	pi.registerFlag("permission-mode", {
		description: "Permission mode: full, ask, or auto-review (default auto-review)",
		type: "string",
		default: "",
	});
	pi.registerFlag("autopilot", {
		description: "Start in Autopilot mode",
		type: "boolean",
		default: false,
	});
	pi.registerFlag("autopilot-max-continues", {
		description: `Maximum automatic continuations in Autopilot (${MIN_AUTOPILOT_MAX_CONTINUES}-${MAX_AUTOPILOT_MAX_CONTINUES})`,
		type: "string",
		default: "",
	});

	function updateStatus(ctx: ExtensionContext): void {
		const label = autopilotEnabled ? `${AUTOPILOT_MODE} (auto-review)` : mode;
		const color = autopilotEnabled ? "accent" : mode === "full" ? "success" : mode === "ask" ? "warning" : "accent";
		ctx.ui.setStatus(EXTENSION_NAME, ctx.ui.theme.fg(color, `perm: ${label}`));
		if (autopilotEnabled) {
			const progress = autopilotObjective ? ` (${autopilotContinues}/${autopilotMaxContinues})` : "";
			ctx.ui.setStatus(AUTOPILOT_STATUS_KEY, ctx.ui.theme.fg("accent", `autopilot: on${progress}`));
		} else {
			ctx.ui.setStatus(AUTOPILOT_STATUS_KEY, undefined);
		}
	}

	function describeCurrentPermission(): string {
		if (autopilotEnabled) return "Autopilot (auto-review)";
		return `${MODE_LABELS[mode]} (${mode})`;
	}

	function persistState(): void {
		pi.appendEntry(STATE_ENTRY, { mode, autopilot: autopilotEnabled });
	}

	function setMode(next: PermissionMode, ctx: ExtensionContext, notify = true): void {
		mode = next;
		persistState();
		updateStatus(ctx);
		if (notify) ctx.ui.notify(`Permission mode: ${MODE_LABELS[mode]}`, "info");
	}

	function describeAutopilot(): string {
		const active = autopilotEnabled && autopilotObjective
			? `\nCurrent task: active (${autopilotContinues}/${autopilotMaxContinues} automatic continuations used)`
			: "";
		return [
			`Autopilot: ${autopilotEnabled ? "on" : "off"}${active}`,
			`Permission mode: ${autopilotEnabled ? "Autopilot (auto-review)" : `${MODE_LABELS[mode]} (${mode})`}`,
			`Max automatic continuations: ${autopilotMaxContinues}`,
			`Stay in Autopilot after a task: ${autopilotStay ? "yes" : "no"}`,
		].join("\n");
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

	async function askUserOrDenyInAutopilot(
		ctx: ExtensionContext,
		event: { toolName: string; input: unknown },
		note?: string,
	): Promise<{ block: true; reason: string } | undefined> {
		if (autopilotEnabled && autopilotObjective) {
			return {
				block: true,
				reason: `Autopilot is running without manual approval; ${event.toolName} requires permission${note ? ` (${note})` : ""}`,
			};
		}
		return askUser(ctx, event, note);
	}

	async function handleAutoReview(
		event: { toolName: string; input: unknown; parentToolCallId?: string },
		ctx: ExtensionContext,
	): Promise<{ block: true; reason: string } | undefined> {
		const resolved = resolveReviewerModel(ctx, autoReviewConfig);
		if ("error" in resolved) {
			if (ctx.hasUI) ctx.ui.notify(`Auto-review unavailable: ${resolved.error}`, "warning");
			return askUserOrDenyInAutopilot(ctx, event, `Auto-review unavailable: ${resolved.error}`);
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
			return askUserOrDenyInAutopilot(ctx, event, failure);
		}

		if (response.stopReason === "error" || response.stopReason === "aborted") {
			const failure = `auto-review ${response.stopReason === "aborted" ? "timed out or was cancelled" : `failed: ${response.errorMessage ?? "provider error"}`}`;
			if (ctx.hasUI) ctx.ui.notify(failure, "warning");
			return askUserOrDenyInAutopilot(ctx, event, failure);
		}

		const parsed = parseReviewResponse(extractResponseText(response));
		if (!parsed) {
			const failure = "auto-review returned an unreadable decision";
			if (ctx.hasUI) ctx.ui.notify(failure, "warning");
			return askUserOrDenyInAutopilot(ctx, event, failure);
		}

		if (parsed.decision === "allow") return undefined;

		const reason = `Auto-review denied ${event.toolName}: ${parsed.reason}`;
		if (ctx.hasUI) ctx.ui.notify(reason, "warning");
		return { block: true, reason };
	}

	function enableAutopilot(ctx: ExtensionContext): void {
		if (!autopilotEnabled) {
			autopilotEnabled = true;
			autopilotObjective = false;
			autopilotContinues = 0;
			autopilotMarker = undefined;
		}
		mode = "auto-review";
		persistState();
		updateStatus(ctx);
		ctx.ui.notify(
			`Autopilot: on (auto-review, max ${autopilotMaxContinues} automatic continuations)`,
			"info",
		);
	}

	function disableAutopilot(ctx: ExtensionContext): void {
		const wasEnabled = autopilotEnabled;
		autopilotEnabled = false;
		autopilotObjective = false;
		autopilotContinues = 0;
		autopilotMarker = undefined;
		if (wasEnabled) persistState();
		updateStatus(ctx);
		if (wasEnabled) ctx.ui.notify("Autopilot: off", "info");
	}

	function finishAutopilotObjective(ctx: ExtensionContext, reason: AutopilotStopReason): void {
		const wasEnabled = autopilotEnabled;
		autopilotObjective = false;
		autopilotContinues = 0;
		autopilotMarker = undefined;
		if (!autopilotStay && reason !== "incomplete") autopilotEnabled = false;
		if (wasEnabled !== autopilotEnabled) persistState();
		updateStatus(ctx);
		if (!ctx.hasUI) return;
		if (reason === "limit") {
			ctx.ui.notify(`Autopilot stopped after ${autopilotMaxContinues} automatic continuations.`, "warning");
		} else if (reason === "blocked") {
			ctx.ui.notify("Autopilot stopped: the agent reported a blocker.", "warning");
		}
	}

	pi.registerCommand("autopilot", {
		description: "Enable, disable, or inspect Autopilot mode",
		getArgumentCompletions: (prefix: string) => {
			const items = ["on", "off", "status", "limit"].map((value) => ({ value, label: value }));
			const filtered = items.filter((item) => item.value.startsWith(prefix.trim()));
			return filtered.length > 0 ? filtered : null;
		},
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			if (!trimmed || trimmed.toLowerCase() === "on") {
				enableAutopilot(ctx);
				return;
			}
			if (trimmed.toLowerCase() === "off") {
				disableAutopilot(ctx);
				return;
			}
			if (trimmed.toLowerCase() === "status") {
				ctx.ui.notify(describeAutopilot(), "info");
				return;
			}
			const limitMatch = trimmed.match(/^limit\s+(.+)$/i);
			if (limitMatch) {
				const limit = parseAutopilotMaxContinues(limitMatch[1]);
				if (limit === undefined) {
					ctx.ui.notify(
						`Autopilot limit must be an integer between ${MIN_AUTOPILOT_MAX_CONTINUES} and ${MAX_AUTOPILOT_MAX_CONTINUES}.`,
						"warning",
					);
					return;
				}
				autopilotMaxContinues = limit;
				updateStatus(ctx);
				ctx.ui.notify(`Autopilot max continuations: ${limit}`, "info");
				return;
			}
			ctx.ui.notify(
				`Unknown autopilot argument "${trimmed}". Use on, off, status, or limit <${MIN_AUTOPILOT_MAX_CONTINUES}-${MAX_AUTOPILOT_MAX_CONTINUES}>.`,
				"warning",
			);
		},
	});

	pi.registerCommand("permissions", {
		description: "Show or change the permission mode (full, ask, auto-review, autopilot)",
		getArgumentCompletions: (prefix: string) => {
			const items = [...PERMISSION_CHOICES, "status"].map((value) => ({ value, label: value }));
			const filtered = items.filter((item) => item.value.startsWith(prefix.trim()));
			return filtered.length > 0 ? filtered : null;
		},
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			if (!trimmed) {
				if (!ctx.hasUI) {
					const extra = mode === "auto-review" ? ` (auto-review model: ${describeAutoReview()})` : "";
					ctx.ui.notify(`Permission mode: ${describeCurrentPermission()}${extra}`, "info");
					return;
				}
				const activeChoice: PermissionChoice = autopilotEnabled ? AUTOPILOT_MODE : mode;
				const labels = PERMISSION_CHOICES.map((candidate) => {
					const marker = candidate === activeChoice ? "●" : "○";
					const label = candidate === AUTOPILOT_MODE ? "Autopilot" : MODE_LABELS[candidate];
					return `${marker} ${label} (${candidate})`;
				});
				const choice = await ctx.ui.select("Select permission mode:", labels, { blockedKind: "permission" });
				if (!choice) return;
				const selected = choice.match(/\(([^)]+)\)/)?.[1] ?? "";
				if (selected === AUTOPILOT_MODE) {
					enableAutopilot(ctx);
					return;
				}
				const next = normalizeMode(selected);
				if (next) {
					if (autopilotEnabled) disableAutopilot(ctx);
					setMode(next, ctx);
				}
				return;
			}

			if (trimmed === "status") {
				const extra = mode === "auto-review" ? `\nAuto-review model: ${describeAutoReview()}` : "";
				ctx.ui.notify(`Permission mode: ${describeCurrentPermission()}${extra}`, "info");
				return;
			}

			if (trimmed.toLowerCase() === AUTOPILOT_MODE) {
				enableAutopilot(ctx);
				return;
			}

			const next = normalizeMode(trimmed);
			if (!next) {
				ctx.ui.notify(
					`Unknown permission mode "${trimmed}". Use full, ask, auto-review, autopilot, or status.`,
					"warning",
				);
				return;
			}
			if (autopilotEnabled) disableAutopilot(ctx);
			setMode(next, ctx);
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		const loaded = loadConfig(ctx);
		autoReviewConfig = loaded.config.autoReview;
		autopilotStay = loaded.config.autopilot?.stayInAutopilot ?? true;
		const configMax = loaded.config.autopilot?.maxContinues ?? DEFAULT_AUTOPILOT_MAX_CONTINUES;

		const rawContinuesFlag = pi.getFlag("autopilot-max-continues");
		const flagContinues = typeof rawContinuesFlag === "string" ? parseAutopilotMaxContinues(rawContinuesFlag) : undefined;
		if (typeof rawContinuesFlag === "string" && rawContinuesFlag.trim() && flagContinues === undefined) {
			loaded.warnings.push(
				`--autopilot-max-continues must be an integer between ${MIN_AUTOPILOT_MAX_CONTINUES} and ${MAX_AUTOPILOT_MAX_CONTINUES}; using ${configMax}`,
			);
		}
		autopilotMaxContinues = flagContinues ?? configMax;

		const flagMode = normalizeMode(pi.getFlag("permission-mode"));
		const persisted = readPersistedState(ctx.sessionManager.getBranch());
		mode = flagMode ?? persisted.mode ?? loaded.config.mode ?? DEFAULT_MODE;

		const flagAutopilot = pi.getFlag("autopilot") === true;
		autopilotEnabled = flagAutopilot ? true : persisted.autopilot ?? loaded.config.autopilot?.enabled ?? false;
		if (autopilotEnabled) mode = "auto-review";
		autopilotObjective = false;
		autopilotContinues = 0;
		autopilotMarker = undefined;
		updateStatus(ctx);

		for (const warning of loaded.warnings) {
			ctx.ui.notify(`${EXTENSION_NAME}: ${warning}`, "warning");
		}
	});

	pi.on("model_select", async (_event, ctx) => {
		updateStatus(ctx);
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (event.messageType !== "user") return;
		autopilotObjective = autopilotEnabled;
		autopilotContinues = 0;
		autopilotMarker = undefined;
		if (!autopilotEnabled) {
			updateStatus(ctx);
			return;
		}

		updateStatus(ctx);
		return {
			message: {
				customType: "autopilot-context",
				content: buildAutopilotStartContext(autopilotMaxContinues),
				display: false,
			},
		};
	});

	pi.on("agent_start", async () => {
		autopilotMarker = undefined;
	});

	pi.on("message_end", async (event) => {
		if (!autopilotEnabled || !autopilotObjective) return;
		const message = event.message as { role?: string; content?: unknown } | undefined;
		if (!message || message.role !== "assistant") return;
		const stripped = stripAutopilotMarkers(message.content);
		autopilotMarker = stripped.marker;
		if (!stripped.marker) return;
		return { message: { ...message, content: stripped.content as never } };
	});

	pi.on("agent_before_settle", async (event, ctx) => {
		const decision = decideAutopilotBoundary({
			enabled: autopilotEnabled,
			objective: autopilotObjective,
			outcome: event.outcome,
			marker: autopilotMarker,
			continues: autopilotContinues,
			maxContinues: autopilotMaxContinues,
		});
		if (decision.action === "ignore") return;
		if (decision.action === "stop") {
			finishAutopilotObjective(ctx, decision.reason);
			return;
		}
		autopilotContinues = decision.continues;
		updateStatus(ctx);
		const entries = Array.isArray(event.entries) ? event.entries : [];
		return {
			entries: [
				...entries,
				{
					type: "custom_message",
					customType: "autopilot-continue",
					content: buildAutopilotContinueContext(autopilotContinues, autopilotMaxContinues),
					display: false,
				},
			],
			continue: true,
		};
	});

	pi.on("agent_settled", async (_event, ctx) => {
		if (!autopilotObjective) return;
		finishAutopilotObjective(ctx, "incomplete");
	});

	pi.on("tool_call", async (event, ctx) => {
		if (mode === "full") return undefined;
		if (mode === "ask") return askUserOrDenyInAutopilot(ctx, event);
		return handleAutoReview(event, ctx);
	});
}
