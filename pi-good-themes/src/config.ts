import { readFileSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_FILENAME = "pi-good-themes.json";

export const VALID_THEME_TOKENS = new Set<string>([
	"accent",
	"border",
	"borderAccent",
	"borderMuted",
	"success",
	"error",
	"warning",
	"muted",
	"dim",
	"text",
	"thinkingText",
	"selectedBg",
	"scrollbarTrack",
	"scrollbarThumb",
	"searchMatchBg",
	"searchMatchText",
	"userMessageBg",
	"userMessageText",
	"customMessageBg",
	"customMessageText",
	"customMessageLabel",
	"toolPendingBg",
	"toolSuccessBg",
	"toolErrorBg",
	"toolTitle",
	"toolOutput",
	"mdHeading",
	"mdLink",
	"mdLinkUrl",
	"mdCode",
	"mdCodeBlock",
	"mdCodeBlockBorder",
	"mdQuote",
	"mdQuoteBorder",
	"mdHr",
	"mdListBullet",
	"toolDiffAdded",
	"toolDiffRemoved",
	"toolDiffContext",
	"syntaxComment",
	"syntaxKeyword",
	"syntaxFunction",
	"syntaxVariable",
	"syntaxString",
	"syntaxNumber",
	"syntaxType",
	"syntaxOperator",
	"syntaxPunctuation",
	"thinkingOff",
	"thinkingMinimal",
	"thinkingLow",
	"thinkingMedium",
	"thinkingHigh",
	"thinkingXhigh",
	"thinkingMax",
	"bashMode",
]);

export type FooterLayoutPreset = "full" | "compact" | "minimal";

export type FooterSegmentId =
	| "cwd"
	| "branch"
	| "gitDiff"
	| "speed"
	| "provider"
	| "model"
	| "thinking"
	| "tokens"
	| "cacheRead"
	| "cacheHit"
	| "cost"
	| "contextBar"
	| "context"
	| "autoCompact"
	| "statuses";

export type FooterLineToken = FooterSegmentId | "spacer";

export const FOOTER_SEGMENT_IDS = new Set<FooterSegmentId>([
	"cwd",
	"branch",
	"gitDiff",
	"speed",
	"provider",
	"model",
	"thinking",
	"tokens",
	"cacheRead",
	"cacheHit",
	"cost",
	"contextBar",
	"context",
	"autoCompact",
	"statuses",
]);

export interface FooterShowConfig {
	cwd: boolean;
	branch: boolean;
	gitDiff: boolean;
	speed: boolean;
	provider: boolean;
	model: boolean;
	thinking: boolean;
	tokens: boolean;
	cacheRead: boolean;
	cacheHit: boolean;
	cost: boolean;
	contextBar: boolean;
	context: boolean;
	autoCompact: boolean;
	statuses: boolean;
}

export interface FooterContextBarConfig {
	width: number;
	filled: string;
	empty: string;
}

export interface FooterColorOverrides {
	cwd?: string;
	branch?: string;
	gitAdded?: string;
	gitRemoved?: string;
	speed?: string;
	provider?: string;
	model?: string;
	thinking?: string;
	tokens?: string;
	cacheRead?: string;
	cacheHit?: string;
	cost?: string;
	context?: string;
	autoCompact?: string;
	statuses?: string;
	separator?: string;
}

export interface FooterConfig {
	enabled: boolean;
	layout: FooterLayoutPreset;
	lines?: FooterLineToken[][];
	show: FooterShowConfig;
	separator: string;
	statusSeparator: string;
	contextBar: FooterContextBarConfig;
	autoCompactLabel: string;
	manualCompactLabel: string;
	colors: FooterColorOverrides;
}

export type DiffGutterStyle = "pipe" | "bar" | "none";
export type DiffInlineEmphasis = "bold" | "underline" | "bold-underline" | "none";

export interface DiffColorOverrides {
	addedFg?: string;
	removedFg?: string;
	contextFg?: string;
	addedBg?: string;
	removedBg?: string;
	inlineAddedFg?: string;
	inlineRemovedFg?: string;
	inlineAddedBg?: string;
	inlineRemovedBg?: string;
	hunkFg?: string;
	metaFg?: string;
	lineNumberFg?: string;
	inlineEmphasis?: DiffInlineEmphasis;
}

export interface DiffConfig {
	maxLines: number;
	expandedMaxLines: number;
	tabWidth: number;
	inlineChanges: boolean;
	pairChanges: boolean;
	lineNumbers: boolean;
	rowBackgrounds: boolean;
	gutter: DiffGutterStyle;
	fullWidthBackground: boolean;
	showStats: boolean;
	colors: DiffColorOverrides;
}

export interface ToolDisplayConfig {
	enabled: boolean;
	previewLines: number;
	bashPreviewLines: number;
	expandedPreviewMaxLines: number;
}

export interface AppearanceConfig {
	enabled: boolean;
	darkTheme: string;
	lightTheme: string;
}

export interface EditorChromeConfig {
	enabled: boolean;
	hideBuiltInWorking: boolean;
	commandPalette: boolean;
	showCost: boolean;
	showModel: boolean;
	showThinking: boolean;
	showContext: boolean;
	showWorkingStatus: boolean;
	showCwd: boolean;
	showBranch: boolean;
	minBodyLines: number;
}

export interface UserMessageConfig {
	enabled: boolean;
	thinkingColorSync: boolean;
}

export interface PiGoodThemesConfig {
	appearance: AppearanceConfig;
	editor: EditorChromeConfig;
	userMessage: UserMessageConfig;
	footer: FooterConfig;
	tools: ToolDisplayConfig;
	diff: DiffConfig;
}

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
	enabled: true,
	darkTheme: "good-dark",
	lightTheme: "good-light",
};

export const DEFAULT_EDITOR_CONFIG: EditorChromeConfig = {
	enabled: true,
	hideBuiltInWorking: true,
	commandPalette: true,
	showCost: true,
	showModel: true,
	showThinking: true,
	showContext: true,
	showWorkingStatus: true,
	showCwd: true,
	showBranch: true,
	minBodyLines: 2,
};

export const DEFAULT_USER_MESSAGE_CONFIG: UserMessageConfig = {
	enabled: true,
	thinkingColorSync: true,
};

export const DEFAULT_FOOTER_CONFIG: FooterConfig = {
	enabled: false,
	layout: "full",
	show: {
		cwd: true,
		branch: true,
		gitDiff: true,
		speed: true,
		provider: true,
		model: true,
		thinking: true,
		tokens: true,
		cacheRead: true,
		cacheHit: true,
		cost: true,
		contextBar: true,
		context: true,
		autoCompact: true,
		statuses: false,
	},
	separator: " ",
	statusSeparator: "  │  ",
	contextBar: {
		width: 8,
		filled: "━",
		empty: "─",
	},
	autoCompactLabel: "(auto)",
	manualCompactLabel: "(manual)",
	colors: {},
};

export const DEFAULT_TOOL_CONFIG: ToolDisplayConfig = {
	enabled: true,
	previewLines: 8,
	bashPreviewLines: 10,
	expandedPreviewMaxLines: 4000,
};

export const DEFAULT_DIFF_CONFIG: DiffConfig = {
	maxLines: 16,
	expandedMaxLines: 200,
	tabWidth: 2,
	inlineChanges: true,
	pairChanges: true,
	lineNumbers: true,
	rowBackgrounds: true,
	gutter: "pipe",
	fullWidthBackground: true,
	showStats: true,
	colors: {},
};

export const DEFAULT_CONFIG: PiGoodThemesConfig = {
	appearance: DEFAULT_APPEARANCE_CONFIG,
	editor: DEFAULT_EDITOR_CONFIG,
	userMessage: DEFAULT_USER_MESSAGE_CONFIG,
	footer: DEFAULT_FOOTER_CONFIG,
	tools: DEFAULT_TOOL_CONFIG,
	diff: DEFAULT_DIFF_CONFIG,
};

const FOOTER_LAYOUT_PRESETS = new Set<FooterLayoutPreset>(["full", "compact", "minimal"]);
const DIFF_GUTTER_STYLES = new Set<DiffGutterStyle>(["pipe", "bar", "none"]);
const DIFF_INLINE_EMPHASES = new Set<DiffInlineEmphasis>(["bold", "underline", "bold-underline", "none"]);

const FOOTER_COLOR_KEYS: Array<keyof FooterColorOverrides> = [
	"cwd",
	"branch",
	"gitAdded",
	"gitRemoved",
	"speed",
	"provider",
	"model",
	"thinking",
	"tokens",
	"cacheRead",
	"cacheHit",
	"cost",
	"context",
	"autoCompact",
	"statuses",
	"separator",
];

const DIFF_COLOR_KEYS: Array<Exclude<keyof DiffColorOverrides, "inlineEmphasis">> = [
	"addedFg",
	"removedFg",
	"contextFg",
	"addedBg",
	"removedBg",
	"inlineAddedFg",
	"inlineRemovedFg",
	"inlineAddedBg",
	"inlineRemovedBg",
	"hunkFg",
	"metaFg",
	"lineNumberFg",
];

const FOOTER_SHOW_KEYS: Array<keyof FooterShowConfig> = [
	"cwd",
	"branch",
	"gitDiff",
	"speed",
	"provider",
	"model",
	"thinking",
	"tokens",
	"cacheRead",
	"cacheHit",
	"cost",
	"contextBar",
	"context",
	"autoCompact",
	"statuses",
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asBool(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}

function asString(value: unknown, fallback: string, allowEmpty = false): string {
	if (typeof value !== "string") return fallback;
	if (!allowEmpty && value.length === 0) return fallback;
	return value;
}

function asSingleGlyph(value: unknown, fallback: string): string {
	if (typeof value !== "string") return fallback;
	const chars = Array.from(value);
	if (chars.length === 0) return fallback;
	return chars[0];
}

function asClampedInt(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.max(min, Math.min(max, Math.floor(value)));
}

function asThemeToken(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return VALID_THEME_TOKENS.has(trimmed) ? trimmed : undefined;
}

function asThemeName(value: unknown, fallback: string): string {
	if (typeof value !== "string") return fallback;
	const trimmed = value.trim();
	if (!trimmed || trimmed.includes("/") || trimmed === "system") return fallback;
	return trimmed;
}

function resolveFooterLines(raw: unknown): FooterLineToken[][] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const lines: FooterLineToken[][] = [];
	for (const rawLine of raw) {
		if (!Array.isArray(rawLine)) continue;
		const tokens: FooterLineToken[] = [];
		for (const item of rawLine) {
			if (item === "spacer") {
				tokens.push("spacer");
			} else if (typeof item === "string" && FOOTER_SEGMENT_IDS.has(item as FooterSegmentId)) {
				tokens.push(item as FooterSegmentId);
			}
		}
		if (tokens.length > 0) lines.push(tokens);
	}
	return lines.length > 0 ? lines : undefined;
}

function resolveFooterColors(raw: unknown): FooterColorOverrides {
	const colors: FooterColorOverrides = {};
	if (!isPlainObject(raw)) return colors;
	for (const key of FOOTER_COLOR_KEYS) {
		const token = asThemeToken(raw[key]);
		if (token !== undefined) colors[key] = token;
	}
	return colors;
}

function resolveDiffColors(raw: unknown): DiffColorOverrides {
	const colors: DiffColorOverrides = {};
	if (!isPlainObject(raw)) return colors;
	for (const key of DIFF_COLOR_KEYS) {
		const token = asThemeToken(raw[key]);
		if (token !== undefined) colors[key] = token;
	}
	if (typeof raw.inlineEmphasis === "string" && DIFF_INLINE_EMPHASES.has(raw.inlineEmphasis as DiffInlineEmphasis)) {
		colors.inlineEmphasis = raw.inlineEmphasis as DiffInlineEmphasis;
	}
	return colors;
}

export function cloneDefaultConfig(): PiGoodThemesConfig {
	return {
		appearance: { ...DEFAULT_APPEARANCE_CONFIG },
		editor: { ...DEFAULT_EDITOR_CONFIG },
		userMessage: { ...DEFAULT_USER_MESSAGE_CONFIG },
		footer: {
			...DEFAULT_FOOTER_CONFIG,
			show: { ...DEFAULT_FOOTER_CONFIG.show },
			contextBar: { ...DEFAULT_FOOTER_CONFIG.contextBar },
			colors: {},
		},
		tools: { ...DEFAULT_TOOL_CONFIG },
		diff: {
			...DEFAULT_DIFF_CONFIG,
			colors: {},
		},
	};
}

export function resolveConfig(raw: unknown): PiGoodThemesConfig {
	const cfg = cloneDefaultConfig();
	if (!isPlainObject(raw)) return cfg;

	if (isPlainObject(raw.appearance)) {
		const a = raw.appearance;
		cfg.appearance.enabled = asBool(a.enabled, cfg.appearance.enabled);
		cfg.appearance.darkTheme = asThemeName(a.darkTheme, cfg.appearance.darkTheme);
		cfg.appearance.lightTheme = asThemeName(a.lightTheme, cfg.appearance.lightTheme);
	}

	if (isPlainObject(raw.editor)) {
		const e = raw.editor;
		cfg.editor.enabled = asBool(e.enabled, cfg.editor.enabled);
		cfg.editor.hideBuiltInWorking = asBool(e.hideBuiltInWorking, cfg.editor.hideBuiltInWorking);
		cfg.editor.commandPalette = asBool(e.commandPalette, cfg.editor.commandPalette);
		cfg.editor.showCost = asBool(e.showCost, cfg.editor.showCost);
		cfg.editor.showModel = asBool(e.showModel, cfg.editor.showModel);
		cfg.editor.showThinking = asBool(e.showThinking, cfg.editor.showThinking);
		cfg.editor.showContext = asBool(e.showContext, cfg.editor.showContext);
		cfg.editor.showWorkingStatus = asBool(e.showWorkingStatus, cfg.editor.showWorkingStatus);
		cfg.editor.showCwd = asBool(e.showCwd, cfg.editor.showCwd);
		cfg.editor.showBranch = asBool(e.showBranch, cfg.editor.showBranch);
		cfg.editor.minBodyLines = asClampedInt(e.minBodyLines, cfg.editor.minBodyLines, 1, 10);
	}

	if (isPlainObject(raw.userMessage)) {
		const u = raw.userMessage;
		cfg.userMessage.enabled = asBool(u.enabled, cfg.userMessage.enabled);
		cfg.userMessage.thinkingColorSync = asBool(u.thinkingColorSync, cfg.userMessage.thinkingColorSync);
	}

	if (isPlainObject(raw.footer)) {
		const f = raw.footer;
		cfg.footer.enabled = asBool(f.enabled, cfg.footer.enabled);
		if (typeof f.layout === "string" && FOOTER_LAYOUT_PRESETS.has(f.layout as FooterLayoutPreset)) {
			cfg.footer.layout = f.layout as FooterLayoutPreset;
		}
		const lines = resolveFooterLines(f.lines);
		if (lines) cfg.footer.lines = lines;
		if (isPlainObject(f.show)) {
			for (const key of FOOTER_SHOW_KEYS) {
				cfg.footer.show[key] = asBool(f.show[key], cfg.footer.show[key]);
			}
		}
		cfg.footer.separator = asString(f.separator, cfg.footer.separator, true);
		cfg.footer.statusSeparator = asString(f.statusSeparator, cfg.footer.statusSeparator, true);
		if (isPlainObject(f.contextBar)) {
			cfg.footer.contextBar.width = asClampedInt(f.contextBar.width, cfg.footer.contextBar.width, 1, 40);
			cfg.footer.contextBar.filled = asSingleGlyph(f.contextBar.filled, cfg.footer.contextBar.filled);
			cfg.footer.contextBar.empty = asSingleGlyph(f.contextBar.empty, cfg.footer.contextBar.empty);
		}
		cfg.footer.autoCompactLabel = asString(f.autoCompactLabel, cfg.footer.autoCompactLabel, true);
		cfg.footer.manualCompactLabel = asString(f.manualCompactLabel, cfg.footer.manualCompactLabel, true);
		cfg.footer.colors = resolveFooterColors(f.colors);
	}

	if (isPlainObject(raw.tools)) {
		const t = raw.tools;
		cfg.tools.enabled = asBool(t.enabled, cfg.tools.enabled);
		cfg.tools.previewLines = asClampedInt(t.previewLines, cfg.tools.previewLines, 1, 500);
		cfg.tools.bashPreviewLines = asClampedInt(t.bashPreviewLines, cfg.tools.bashPreviewLines, 1, 500);
		cfg.tools.expandedPreviewMaxLines = asClampedInt(
			t.expandedPreviewMaxLines,
			cfg.tools.expandedPreviewMaxLines,
			0,
			20000,
		);
	}

	if (isPlainObject(raw.diff)) {
		const d = raw.diff;
		cfg.diff.maxLines = asClampedInt(d.maxLines, cfg.diff.maxLines, 1, 500);
		cfg.diff.expandedMaxLines = asClampedInt(d.expandedMaxLines, cfg.diff.expandedMaxLines, 0, 10000);
		cfg.diff.tabWidth = asClampedInt(d.tabWidth, cfg.diff.tabWidth, 1, 16);
		cfg.diff.inlineChanges = asBool(d.inlineChanges, cfg.diff.inlineChanges);
		cfg.diff.pairChanges = asBool(d.pairChanges, cfg.diff.pairChanges);
		cfg.diff.lineNumbers = asBool(d.lineNumbers, cfg.diff.lineNumbers);
		cfg.diff.rowBackgrounds = asBool(d.rowBackgrounds, cfg.diff.rowBackgrounds);
		if (typeof d.gutter === "string" && DIFF_GUTTER_STYLES.has(d.gutter as DiffGutterStyle)) {
			cfg.diff.gutter = d.gutter as DiffGutterStyle;
		}
		cfg.diff.fullWidthBackground = asBool(d.fullWidthBackground, cfg.diff.fullWidthBackground);
		cfg.diff.showStats = asBool(d.showStats, cfg.diff.showStats);
		cfg.diff.colors = resolveDiffColors(d.colors);
	}

	return cfg;
}

export function getConfigPath(agentDir: string): string {
	return join(agentDir, CONFIG_FILENAME);
}

export interface LoadConfigOptions {
	configPath?: string;
	agentDir?: string;
	raw?: unknown;
}

export function loadConfig(options: LoadConfigOptions = {}): PiGoodThemesConfig {
	if ("raw" in options) {
		return resolveConfig(options.raw);
	}

	const path = options.configPath ?? (options.agentDir ? getConfigPath(options.agentDir) : undefined);
	if (!path) return cloneDefaultConfig();

	try {
		const text = readFileSync(path, "utf8");
		const parsed = JSON.parse(text) as unknown;
		return resolveConfig(parsed);
	} catch {
		return cloneDefaultConfig();
	}
}
