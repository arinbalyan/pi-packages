import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { relative } from "node:path";
import {
	CustomEditor,
	type ExtensionAPI,
	type ExtensionContext,
	type ThemeColor,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import {
	BUILTIN_COMMAND_PALETTE_ITEMS,
	CommandPaletteOverlay,
	stripAnsi,
	type CommandPaletteItem,
	type CommandPaletteResult,
} from "./command-palette.ts";
import type { EditorChromeConfig, FooterConfig } from "./config.ts";
import {
	renderFooterBorderLabels,
	type FooterRenderInput,
	type ThemeStyler,
} from "./footer.ts";
import { thinkingColorFor } from "./thinking.ts";

const MIN_BODY_LINES = 2;
const GIT_CACHE_MS = 2000;
const WORKING_FRAMES = ["~", "≈", "≋"];
const WORKING_WAITING = "Waiting";
const WORKING_THINKING = "Thinking";
const WORKING_STREAMING = "Streaming";
const WORKING_TOOLS = "Using tools";

export interface WorkingState {
	active: boolean;
	message: string;
	frame: string;
}

interface GitInfo {
	branch: string | null;
}

let gitCache: { cwd: string; at: number; info: GitInfo } | undefined;

function runGit(cwd: string, args: string[]): string {
	try {
		return execFileSync("git", args, {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 500,
		}).trim();
	} catch {
		return "";
	}
}

export function getGitInfo(cwd: string): GitInfo {
	const now = Date.now();
	if (gitCache && gitCache.cwd === cwd && now - gitCache.at < GIT_CACHE_MS) return gitCache.info;

	const branch = runGit(cwd, ["branch", "--show-current"]) || null;
	const info = { branch };
	gitCache = { cwd, at: now, info };
	return info;
}

export function formatSessionCost(value: number): string {
	if (value === 0) return "$0.000";
	if (value >= 1) return `$${value.toFixed(2)}`;
	if (value >= 0.001) return `$${value.toFixed(3)}`;
	return `$${value.toFixed(4)}`;
}

export function compactModelId(modelId: string, maxWidth: number): string {
	if (visibleWidth(modelId) <= maxWidth) return modelId;
	const simplified = modelId
		.replace(/^claude-/, "")
		.replace(/^gpt-/, "")
		.replace(/-20\d{6}$/, "")
		.replace(/-\d{4}-\d{2}-\d{2}$/, "");
	if (visibleWidth(simplified) <= maxWidth) return simplified;
	return truncateToWidth(simplified, maxWidth, "…");
}

export function formatStatusTopRight(input: {
	model: string;
	thinking: string;
	contextPercent?: number | null;
	fg: (color: ThemeColor, text: string) => string;
}): string {
	const dot = input.fg("dim", "·");
	const parts: string[] = [];
	if (input.model) {
		parts.push(input.fg("muted", input.model));
	}
	parts.push(input.fg(thinkingColorFor(input.thinking), input.thinking));
	if (typeof input.contextPercent === "number" && Number.isFinite(input.contextPercent)) {
		parts.push(input.fg("muted", `${Math.round(input.contextPercent)}%`));
	}
	return parts.join(` ${dot} `);
}

export function compactPath(cwd: string, home = homedir()): string {
	if (cwd === home) return "~";
	if (cwd.startsWith(`${home}/`)) return `~/${relative(home, cwd)}`;
	return cwd;
}

function isEditorRule(line: string): boolean {
	const plain = stripAnsi(line).trim();
	return plain.includes("─") && [...plain].every((char) => "─↑↓ 0123456789more".includes(char));
}

function splitEditorRender(lines: string[]): { editorLines: string[]; popupLines: string[] } {
	const withoutTop = lines.slice(1);
	const bottomRuleIndex = withoutTop.findIndex(isEditorRule);

	if (bottomRuleIndex === -1) {
		return { editorLines: withoutTop, popupLines: [] };
	}

	return {
		editorLines: withoutTop.slice(0, bottomRuleIndex),
		popupLines: withoutTop.slice(bottomRuleIndex + 1),
	};
}

interface CostEntryLike {
	type?: unknown;
	message?: {
		role?: unknown;
		usage?: { cost?: { total?: unknown } | null } | null;
	} | null;
}

export function getSessionCost(ctx: { sessionManager: { getEntries(): readonly unknown[] } }): number {
	let total = 0;
	for (const raw of ctx.sessionManager.getEntries() as CostEntryLike[]) {
		if (!raw || typeof raw !== "object") continue;
		if (raw.type !== "message" || raw.message?.role !== "assistant") continue;
		const cost = raw.message.usage?.cost?.total;
		if (typeof cost !== "number" || !Number.isFinite(cost)) continue;
		total += cost;
	}
	return total;
}

export class GoodEditor extends CustomEditor {
	private readonly getCtx: () => ExtensionContext;
	private readonly getThinkingLevel: () => string;
	private readonly getWorkingState: () => WorkingState;
	private readonly openCommandPalette: (
		initialQuery: string | undefined,
		onSelect: (result: CommandPaletteResult) => void,
	) => void;
	private readonly paletteEnabled: boolean;
	private readonly getFooterInput: (ctx: ExtensionContext) => FooterRenderInput;
	private readonly getFooterConfig: () => FooterConfig;

	constructor(
		tui: ConstructorParameters<typeof CustomEditor>[0],
		theme: ConstructorParameters<typeof CustomEditor>[1],
		keybindings: ConstructorParameters<typeof CustomEditor>[2],
		getCtx: () => ExtensionContext,
		getThinkingLevel: () => string,
		getWorkingState: () => WorkingState,
		openCommandPalette: (
			initialQuery: string | undefined,
			onSelect: (result: CommandPaletteResult) => void,
		) => void,
		paletteEnabled: boolean,
		getFooterInput: (ctx: ExtensionContext) => FooterRenderInput,
		getFooterConfig: () => FooterConfig,
	) {
		super(tui, theme, keybindings, { paddingX: 1 });
		this.getCtx = getCtx;
		this.getThinkingLevel = getThinkingLevel;
		this.getWorkingState = getWorkingState;
		this.openCommandPalette = openCommandPalette;
		this.paletteEnabled = paletteEnabled;
		this.getFooterInput = getFooterInput;
		this.getFooterConfig = getFooterConfig;
	}

	private get ctx(): ExtensionContext {
		return this.getCtx();
	}

	handleInput(data: string): void {
		if (data === "/" && this.getText().trim() === "" && this.paletteEnabled) {
			this.openCommandPalette(undefined, (result) => {
				if (result.action === "insert") {
					this.insertCommand(result.command);
				} else {
					this.submitCommand(result.command);
				}
			});
			return;
		}

		super.handleInput(data);
	}

	private insertCommand(command: string): void {
		this.setText(`/${command} `);
		this.requestEditorRender();
	}

	private submitCommand(command: string): void {
		this.setText(`/${command}`);
		const submitValue = (this as unknown as { submitValue?: () => void }).submitValue;
		if (submitValue) {
			submitValue.call(this);
			return;
		}

		this.onSubmit?.(`/${command}`);
	}

	private requestEditorRender(): void {
		const tui = (this as unknown as { tui?: { requestRender(): void } }).tui;
		tui?.requestRender();
	}

	render(width: number): string[] {
		if (width < 12) return super.render(width);

		const innerWidth = Math.max(1, width - 2);
		const base = super.render(innerWidth);
		const { editorLines, popupLines } = splitEditorRender(base);
		const body = [...editorLines];

		while (body.length < MIN_BODY_LINES) {
			body.push(" ".repeat(innerWidth));
		}

		const themeStyler: ThemeStyler = {
			fg: (token, text) => this.fg(token as ThemeColor, text),
			bold: (text) => text,
		};
		const borderLabels = renderFooterBorderLabels(
			this.getFooterInput(this.ctx),
			themeStyler,
			this.getFooterConfig(),
			{ visibleWidth, truncateToWidth },
		);

		const workingLabel = this.getWorkingLabel();
		const bottomLeft = workingLabel && borderLabels.bottomLeft
			? `${workingLabel}  ${borderLabels.bottomLeft}`
			: workingLabel || borderLabels.bottomLeft;

		return [
			this.borderWithLabels(width, borderLabels.topLeft, borderLabels.topRight),
			...body.map((line) => this.wrapBody(line, innerWidth)),
			this.bottomBorderWithStatus(width, bottomLeft, borderLabels.bottomRight),
			...this.wrapPopupBlock(popupLines, width),
		];
	}

	private getWorkingLabel(): string {
		const working = this.getWorkingState();
		if (!working.active) return "";
		return `${this.fg("accent", working.frame)} ${this.fg("text", working.message)}`;
	}

	private borderRow(width: number, open: string, close: string, left: string, right: string): string {
		const innerWidth = Math.max(0, width - 2);
		const fill = Math.max(0, innerWidth - visibleWidth(left) - visibleWidth(right));
		return this.borderColor(open) + left + this.borderColor("─".repeat(fill)) + right + this.borderColor(close);
	}

	private bottomBorderWithStatus(width: number, leftLabel: string, rightLabel: string): string {
		const innerWidth = Math.max(0, width - 2);
		const rightText = rightLabel
			? truncateToWidth(rightLabel, Math.max(0, Math.floor(innerWidth * 0.5)), "…")
			: "";
		const right = rightText ? ` ${rightText} ` : "";
		const rightWidth = visibleWidth(right);
		const leftText = leftLabel
			? truncateToWidth(leftLabel, Math.max(0, innerWidth - rightWidth - 2), "…")
			: "";
		const left = leftText ? ` ${leftText} ` : "";
		return this.borderRow(width, "╰", "╯", left, right);
	}

	private fg(color: ThemeColor, text: string): string {
		return this.ctx.ui.theme.fg(color, text);
	}

	private wrapBody(line: string, innerWidth: number): string {
		const clipped = truncateToWidth(line, innerWidth, "");
		const padding = " ".repeat(Math.max(0, innerWidth - visibleWidth(clipped)));
		const content = clipped ? this.fg("text", clipped) : clipped;
		return this.sideBorder() + content + padding + this.sideBorder();
	}

	private wrapPopupBlock(lines: string[], width: number): string[] {
		if (lines.length === 0) return [];
		return lines.map((line) => {
			const clipped = truncateToWidth(line, width, "");
			const padding = " ".repeat(Math.max(0, width - visibleWidth(clipped)));
			return clipped + padding;
		});
	}

	private borderWithLabels(width: number, leftLabel: string, rightLabel: string): string {
		const innerWidth = Math.max(0, width - 2);
		const rightText = rightLabel
			? truncateToWidth(rightLabel, Math.max(0, Math.floor(innerWidth * 0.5)), "…")
			: "";
		const right = rightText ? ` ${rightText} ` : "";
		const rightWidth = visibleWidth(right);
		const leftText = leftLabel
			? truncateToWidth(leftLabel, Math.max(0, innerWidth - rightWidth - 2), "…")
			: "";
		const left = leftText ? ` ${leftText} ` : "";
		return this.borderRow(width, "╭", "╮", left, right);
	}

	private sideBorder(): string {
		return this.borderColor("│");
	}
}

export function getCommandPaletteItems(pi: ExtensionAPI): CommandPaletteItem[] {
	const items = [
		...BUILTIN_COMMAND_PALETTE_ITEMS,
		...pi.getCommands().map((command) => ({
			name: command.name,
			description: command.description,
			source: command.source,
		})),
	];
	const seen = new Set<string>();
	return items.filter((item) => {
		if (seen.has(item.name)) return false;
		seen.add(item.name);
		return true;
	});
}

export interface EditorChromeHooks {
	requestFooterRender: () => void;
	getFooterInput: (ctx: ExtensionContext) => FooterRenderInput;
	getFooterConfig: () => FooterConfig;
}

/**
 * Install the rounded editor chrome, command palette, and working-state
 * indicator. The configurable footer is left untouched.
 */
export function registerEditorChrome(
	pi: ExtensionAPI,
	config: EditorChromeConfig,
	hooks: EditorChromeHooks,
): void {
	if (!config.enabled) return;

	const activeToolExecutions = new Set<string>();
	let activeThinkingLevel = "off";
	let activeCtx: ExtensionContext | undefined;
	let activeTui: { requestRender(): void } | undefined;
	let commandPaletteOpen = false;
	let isWorking = false;
	let workingMessage = WORKING_WAITING;
	let workingFrameIndex = 0;
	let workingTimer: ReturnType<typeof setInterval> | undefined;

	const requestRender = () => activeTui?.requestRender();

	const stopWorkingTimer = () => {
		if (!workingTimer) return;
		clearInterval(workingTimer);
		workingTimer = undefined;
	};

	const startWorkingTimer = () => {
		stopWorkingTimer();
		workingTimer = setInterval(() => {
			workingFrameIndex = (workingFrameIndex + 1) % WORKING_FRAMES.length;
			requestRender();
		}, 160);
	};

	const setWorkingMessage = (message: string, ctx?: ExtensionContext) => {
		workingMessage = message;
		ctx?.ui.setWorkingMessage(message);
		requestRender();
	};

	const openCommandPalette = (
		initialQuery = "",
		onSelect: (result: CommandPaletteResult) => void,
	) => {
		const ctx = activeCtx;
		if (!ctx?.hasUI || commandPaletteOpen) return;

		commandPaletteOpen = true;
		void ctx.ui
			.custom<CommandPaletteResult | null>(
				(tui, theme, keybindings, done) =>
					new CommandPaletteOverlay(
						getCommandPaletteItems(pi),
						initialQuery,
						tui,
						theme,
						keybindings,
						done,
					),
				{
					overlay: true,
					overlayOptions: {
						anchor: "center",
						width: "90%",
						minWidth: 42,
						maxHeight: "80%",
						margin: 1,
					},
				},
			)
			.then((result) => {
				commandPaletteOpen = false;
				if (!result) return;
				onSelect(result);
			})
			.catch(() => {
				commandPaletteOpen = false;
			});
	};

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;

		activeCtx = ctx;
		activeThinkingLevel = pi.getThinkingLevel();

		ctx.ui.setEditorComponent((tui, theme, keybindings) => {
			activeTui = tui;
			return new GoodEditor(
				tui,
				theme,
				keybindings,
				() => activeCtx ?? ctx,
				() => activeThinkingLevel,
				() => ({
					active: isWorking,
					message: workingMessage,
					frame: WORKING_FRAMES[workingFrameIndex] ?? WORKING_FRAMES[0],
				}),
				openCommandPalette,
				config.commandPalette,
				hooks.getFooterInput,
				hooks.getFooterConfig,
			);
		});

		if (config.hideBuiltInWorking) {
			ctx.ui.setWorkingVisible(false);
		}
	});

	pi.on("thinking_level_select", (event, ctx) => {
		activeThinkingLevel = event.level;
		if (ctx.hasUI) requestRender();
	});

	pi.on("before_agent_start", (_event, ctx) => {
		activeThinkingLevel = pi.getThinkingLevel();
		activeToolExecutions.clear();
		isWorking = true;
		workingFrameIndex = 0;
		startWorkingTimer();
		if (!ctx.hasUI) return;
		if (config.hideBuiltInWorking) ctx.ui.setWorkingVisible(false);
		setWorkingMessage(WORKING_WAITING, ctx);
	});

	pi.on("agent_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		if (config.hideBuiltInWorking) ctx.ui.setWorkingVisible(false);
	});

	pi.on("message_update", (event, ctx) => {
		if (!ctx.hasUI || event.message.role !== "assistant") return;
		if (activeToolExecutions.size > 0) return;
		const phase = event.assistantMessageEvent?.type ?? "";
		if (phase.startsWith("thinking")) {
			setWorkingMessage(WORKING_THINKING, ctx);
		} else if (phase.startsWith("text") || phase.startsWith("toolcall")) {
			setWorkingMessage(WORKING_STREAMING, ctx);
		}
	});

	pi.on("tool_execution_start", (event, ctx) => {
		activeToolExecutions.add(event.toolCallId);
		if (!ctx.hasUI) return;
		setWorkingMessage(WORKING_TOOLS, ctx);
	});

	pi.on("tool_execution_update", (_event, ctx) => {
		if (!ctx.hasUI) return;
		setWorkingMessage(WORKING_TOOLS, ctx);
	});

	pi.on("tool_execution_end", (event, ctx) => {
		activeToolExecutions.delete(event.toolCallId);
		if (!ctx.hasUI) return;
		if (activeToolExecutions.size === 0) {
			setWorkingMessage(WORKING_WAITING, ctx);
		}
	});

	pi.on("agent_end", () => {
		isWorking = false;
		activeToolExecutions.clear();
		stopWorkingTimer();
		requestRender();
		hooks.requestFooterRender();
	});

	pi.on("session_shutdown", () => {
		stopWorkingTimer();
		activeTui = undefined;
	});
}

