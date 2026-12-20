import { execFileSync } from "node:child_process";

export type Appearance = "dark" | "light";

export interface AppearanceProbes {
	/** Explicit user setting; wins when set. */
	override: Appearance | null;
	/** macOS system setting, or null when not macOS. */
	mac: () => Appearance | null;
	/** OSC 11 terminal-background result, or null when unavailable. */
	osc: () => Appearance | null;
}

export function detectAppearance(probes: AppearanceProbes): Appearance {
	return probes.override ?? probes.mac() ?? probes.osc() ?? "dark";
}

const OSC11_REPLY = /\x1b\]11;rgb:([0-9a-f]{2,4})\/([0-9a-f]{2,4})\/([0-9a-f]{2,4})/i;

function channel(hex: string): number {
	const max = (1 << (hex.length * 4)) - 1;
	return Number.parseInt(hex, 16) / max;
}

export function appearanceFromOscReply(reply: string): Appearance | null {
	const match = OSC11_REPLY.exec(reply);
	if (!match) return null;
	// Rec. 601 luma; >0.5 is a light background.
	const luma = 0.299 * channel(match[1]) + 0.587 * channel(match[2]) + 0.114 * channel(match[3]);
	return luma > 0.5 ? "light" : "dark";
}

export function oscAppearanceProbe(): Appearance | null {
	// Pi owns stdin in raw mode, so a live OSC 11 round-trip is unsafe here.
	// The parser (appearanceFromOscReply) is unit-tested and ready when a safe path exists.
	return null;
}

/**
 * macOS: `defaults read -g AppleInterfaceStyle` prints "Dark" in dark mode and
 * errors (key absent) in light mode. Returns null off macOS.
 */
export function macAppearanceProbe(): Appearance | null {
	if (process.platform !== "darwin") return null;
	try {
		const out = execFileSync("defaults", ["read", "-g", "AppleInterfaceStyle"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 500,
		}).trim();
		return out === "Dark" ? "dark" : "light";
	} catch {
		return "light";
	}
}

export const APPEARANCE_ENV_VAR = "PI_GOOD_THEMES_APPEARANCE";
export const DEFAULT_DARK_THEME = "good-dark";
export const DEFAULT_LIGHT_THEME = "good-light";
export const MANAGED_THEMES = new Set<string>([DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME]);

/** Explicit manual override via the PI_GOOD_THEMES_APPEARANCE env var ("dark"|"light"). */
export function readOverride(env: NodeJS.ProcessEnv = process.env): Appearance | null {
	const raw = env[APPEARANCE_ENV_VAR]?.trim().toLowerCase();
	return raw === "dark" || raw === "light" ? raw : null;
}

export interface AppearanceSyncContext {
	hasUI: boolean;
	ui: {
		theme?: { name?: string };
		setTheme(name: string): { success: boolean; error?: string };
		notify(message: string, type?: "info" | "warning" | "error"): void;
	};
}

export interface SyncThemeOptions {
	enabled?: boolean;
	darkTheme?: string;
	lightTheme?: string;
	env?: NodeJS.ProcessEnv;
	mac?: () => Appearance | null;
	osc?: () => Appearance | null;
}

export function syncTheme(ctx: AppearanceSyncContext, options: SyncThemeOptions = {}): void {
	if (!ctx.hasUI) return;
	if (options.enabled === false) return;

	const darkTheme = options.darkTheme ?? DEFAULT_DARK_THEME;
	const lightTheme = options.lightTheme ?? DEFAULT_LIGHT_THEME;
	const managed = new Set<string>([darkTheme, lightTheme]);

	// Only manage the theme when one of our managed themes is active; never override
	// a user who explicitly picked another theme.
	const active = ctx.ui.theme?.name;
	if (active && !managed.has(active)) return;

	const appearance = detectAppearance({
		override: readOverride(options.env),
		mac: options.mac ?? macAppearanceProbe,
		osc: options.osc ?? oscAppearanceProbe,
	});
	const target = appearance === "light" ? lightTheme : darkTheme;
	if (active !== target) {
		const result = ctx.ui.setTheme(target);
		if (!result.success) {
			ctx.ui.notify(
				`pi-good-themes: could not switch to ${target}${result.error ? `: ${result.error}` : ""}`,
				"warning",
			);
		}
	}
}
