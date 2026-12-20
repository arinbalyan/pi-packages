import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";

const THEMES_DIR = new URL("../themes/", import.meta.url);

const ALLOWED_TOP_LEVEL_KEYS = new Set(["$schema", "name", "appearance", "vars", "colors", "export"]);
const ALLOWED_EXPORT_KEYS = new Set(["pageBg", "cardBg", "infoBg"]);

const REQUIRED_COLOR_KEYS = [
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
	"bashMode",
];

const OPTIONAL_COLOR_KEYS = [
	"scrollbarTrack",
	"scrollbarThumb",
	"searchMatchBg",
	"searchMatchText",
	"thinkingMax",
];

const ALLOWED_COLOR_KEYS = new Set([...REQUIRED_COLOR_KEYS, ...OPTIONAL_COLOR_KEYS]);

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const OKLCH_RE = /^oklch\(\s*\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s*\)$/;
const OKHSL_RE = /^okhsl\(\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%\s*\)$/;

function isLiteralColor(value: unknown): boolean {
	if (value === "") return true;
	if (typeof value === "number") {
		return Number.isInteger(value) && value >= 0 && value <= 255;
	}
	if (typeof value !== "string") return false;
	return HEX_RE.test(value) || OKLCH_RE.test(value) || OKHSL_RE.test(value);
}

function resolveColorValue(
	value: unknown,
	vars: Record<string, unknown>,
	stack: Set<string>,
	label: string,
): void {
	if (isLiteralColor(value)) return;
	assert.equal(typeof value, "string", `${label}: invalid color value ${JSON.stringify(value)}`);
	const ref = value as string;
	assert.ok(Object.hasOwn(vars, ref), `${label}: unknown variable reference "${ref}"`);
	assert.ok(!stack.has(ref), `${label}: circular variable reference "${ref}"`);
	stack.add(ref);
	resolveColorValue(vars[ref], vars, stack, `${label} -> vars.${ref}`);
	stack.delete(ref);
}

test("all shipped themes conform to pi's strict theme schema and cover dark and light", () => {
	const files = readdirSync(THEMES_DIR).filter((name) => name.endsWith(".json")).sort();
	assert.ok(files.length >= 4, `expected at least 4 themes, found ${files.length}`);

	const seenNames = new Set<string>();
	const appearances = new Set<string>();

	for (const file of files) {
		const raw = JSON.parse(readFileSync(new URL(file, THEMES_DIR), "utf8")) as Record<string, unknown>;
		const stem = basename(file, ".json");

		for (const key of Object.keys(raw)) {
			assert.ok(ALLOWED_TOP_LEVEL_KEYS.has(key), `${file}: unexpected top-level key "${key}"`);
		}

		assert.equal(raw.name, stem, `${file}: name must match filename stem`);
		assert.equal(typeof raw.name, "string");
		assert.ok(!(raw.name as string).includes("/"), `${file}: name cannot contain "/"`);
		assert.notEqual(raw.name, "system", `${file}: name cannot be "system"`);
		assert.ok(!seenNames.has(raw.name as string), `${file}: duplicate theme name "${raw.name}"`);
		seenNames.add(raw.name as string);

		assert.ok(raw.appearance === "dark" || raw.appearance === "light", `${file}: appearance must be dark or light`);
		appearances.add(raw.appearance as string);

		const vars = (raw.vars ?? {}) as Record<string, unknown>;
		assert.equal(typeof vars, "object");
		for (const [varKey, varVal] of Object.entries(vars)) {
			resolveColorValue(varVal, vars, new Set([varKey]), `${file}:vars.${varKey}`);
		}

		const colors = raw.colors as Record<string, unknown>;
		assert.ok(colors && typeof colors === "object", `${file}: missing colors object`);
		for (const key of Object.keys(colors)) {
			assert.ok(ALLOWED_COLOR_KEYS.has(key), `${file}: unexpected color token "${key}"`);
		}
		for (const key of REQUIRED_COLOR_KEYS) {
			assert.ok(Object.hasOwn(colors, key), `${file}: missing required color token "${key}"`);
		}
		for (const key of OPTIONAL_COLOR_KEYS) {
			assert.ok(Object.hasOwn(colors, key), `${file}: missing optional color token "${key}"`);
		}
		for (const [key, value] of Object.entries(colors)) {
			resolveColorValue(value, vars, new Set(), `${file}:colors.${key}`);
		}

		if (raw.export !== undefined) {
			const exp = raw.export as Record<string, unknown>;
			assert.ok(exp && typeof exp === "object", `${file}: export must be an object`);
			for (const [key, value] of Object.entries(exp)) {
				assert.ok(ALLOWED_EXPORT_KEYS.has(key), `${file}: unexpected export key "${key}"`);
				resolveColorValue(value, vars, new Set(), `${file}:export.${key}`);
			}
		}
	}

	assert.ok(appearances.has("dark"), "must ship at least one dark theme");
	assert.ok(appearances.has("light"), "must ship at least one light theme");
	assert.ok(files.length >= 6, `expected at least 6 themes, found ${files.length}`);
	assert.ok(join("themes", files[0]).endsWith(".json"));
});

// Bjorn Ottosson OKHSL -> linear sRGB for contrast checks (matches pi's OKHSL theme values).
function okhslToLinearRgb(hDeg: number, sPct: number, lPct: number): [number, number, number] {
	const l = lPct / 100;
	if (l >= 1) return [1, 1, 1];
	if (l <= 0) return [0, 0, 0];
	const h = hDeg / 360;
	const s = sPct / 100;
	const a_ = Math.cos(2 * Math.PI * h);
	const b_ = Math.sin(2 * Math.PI * h);
	const k1 = 0.206;
	const k2 = 0.03;
	const k3 = (1 + k1) / (1 + k2);
	const L = (l * l + k1 * l) / (k3 * (l + k2));
	const toLin = (ll: number, aa: number, bb: number): [number, number, number] => {
		const l_ = ll + 0.3963377774 * aa + 0.2158037573 * bb;
		const m_ = ll - 0.1055613458 * aa - 0.0638541728 * bb;
		const s_ = ll - 0.0894841775 * aa - 1.291485548 * bb;
		const lc = l_ ** 3;
		const mc = m_ ** 3;
		const sc = s_ ** 3;
		return [
			4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
			-1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
			-0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
		];
	};
	let c0: number, c1: number, c2: number, c3: number, c4: number, wl: number, wm: number, ws: number;
	if (-1.88170328 * a_ - 0.80936493 * b_ > 1) {
		c0 = 1.19086277; c1 = 1.76576728; c2 = 0.59662641; c3 = 0.75515197; c4 = 0.56771245;
		wl = 4.0767416621; wm = -3.3077115913; ws = 0.2309699292;
	} else if (1.81444104 * a_ - 1.19445276 * b_ > 1) {
		c0 = 0.73956515; c1 = -0.45954404; c2 = 0.08285427; c3 = 0.1254107; c4 = 0.14503204;
		wl = -1.2684380046; wm = 2.6097574011; ws = -0.3413193965;
	} else {
		c0 = 1.35733652; c1 = -0.00915799; c2 = -1.1513021; c3 = -0.50559606; c4 = 0.00692167;
		wl = -0.0041960863; wm = -0.7034186147; ws = 1.707614701;
	}
	let S = c0 + c1 * a_ + c2 * b_ + c3 * a_ * a_ + c4 * a_ * b_;
	const kl = 0.3963377774 * a_ + 0.2158037573 * b_;
	const km = -0.1055613458 * a_ - 0.0638541728 * b_;
	const ks = -0.0894841775 * a_ - 1.291485548 * b_;
	const lv = 1 + S * kl, mv = 1 + S * km, sv = 1 + S * ks;
	const f = wl * lv ** 3 + wm * mv ** 3 + ws * sv ** 3;
	const f1 = wl * 3 * kl * lv ** 2 + wm * 3 * km * mv ** 2 + ws * 3 * ks * sv ** 2;
	const f2 = wl * 6 * kl * kl * lv + wm * 6 * km * km * mv + ws * 6 * ks * ks * sv;
	S -= (f * f1) / (f1 * f1 - 0.5 * f * f2);
	const cuspRgb = toLin(1, S * a_, S * b_);
	const cuspL = Math.cbrt(1 / Math.max(...cuspRgb));
	const cuspC = cuspL * S;
	let Cmax: number;
	if ((cuspC * (L - cuspL)) <= 0) {
		Cmax = (cuspC * L) / cuspL;
	} else {
		let t = (cuspC * (L - 1)) / (cuspL - 1);
		const l1 = L + t * kl, m1 = L + t * km, s1 = L + t * ks;
		const l3 = l1 ** 3, m3 = m1 ** 3, s3 = s1 ** 3;
		const ld = 3 * kl * l1 ** 2, md = 3 * km * m1 ** 2, sd = 3 * ks * s1 ** 2;
		const ld2 = 6 * kl * kl * l1, md2 = 6 * km * km * m1, sd2 = 6 * ks * ks * s1;
		const step = (w0: number, w1: number, w2: number) => {
			const v = w0 * l3 + w1 * m3 + w2 * s3 - 1;
			const v1 = w0 * ld + w1 * md + w2 * sd;
			const v2 = w0 * ld2 + w1 * md2 + w2 * sd2;
			const u = v1 / (v1 * v1 - 0.5 * v * v2);
			return u >= 0 ? -v * u : 1e6;
		};
		t += Math.min(
			step(4.0767416621, -3.3077115913, 0.2309699292),
			step(-1.2684380046, 2.6097574011, -0.3413193965),
			step(-0.0041960863, -0.7034186147, 1.707614701),
		);
		Cmax = t;
	}
	const Smax = cuspC / cuspL;
	const Tmax = cuspC / (1 - cuspL);
	const k = Cmax / Math.min(L * Smax, (1 - L) * Tmax);
	const C0 = Math.min(
		L * (0.11516993 + 1 / (7.4477897 + 4.1590124 * b_ + a_ * (-2.19557347 + 1.75198401 * b_ + a_ * (-2.13704948 - 10.02301043 * b_ + a_ * (-4.24894561 + 5.38770819 * b_ + 4.69891013 * a_))))),
		(1 - L) * (0.11239642 + 1 / (1.6132032 - 0.68124379 * b_ + a_ * (0.40370612 + 0.90148123 * b_ + a_ * (-0.27087943 + 0.6122399 * b_ + a_ * (0.00299215 - 0.45399568 * b_ - 0.14661872 * a_))))),
	);
	const Cmid = 0.9 * k * Math.sqrt(Math.sqrt(1 / (1 / (L * Smax) ** 4 + 1 / ((1 - L) * Tmax) ** 4)));
	let C: number;
	if (s < 0.8) {
		const u = 1.25 * s;
		const a1 = 0.8 * C0;
		C = (u * a1) / (1 - (1 - a1 / Cmid) * u);
	} else {
		const u = (s - 0.8) / 0.2;
		const a1 = (0.2 * Cmid * Cmid * 1.5625) / C0;
		C = Cmid + (u * a1) / (1 - (1 - a1 / (Cmax - Cmid)) * u);
	}
	const out = toLin(L, C * a_, C * b_);
	return [Math.max(0, Math.min(1, out[0])), Math.max(0, Math.min(1, out[1])), Math.max(0, Math.min(1, out[2]))];
}

function hexToLinearSrgb(value: string): [number, number, number] | null {
	const match = value.match(/^#([0-9a-fA-F]{6})$/);
	if (!match) return null;
	const channel = (start: number) => {
		const s = Number.parseInt(match[1].slice(start, start + 2), 16) / 255;
		return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return [channel(0), channel(2), channel(4)];
}

function resolveOkhsl(value: string, vars: Record<string, string>): [number, number, number] {
	let cur = value;
	while (Object.hasOwn(vars, cur)) cur = vars[cur];
	const hex = hexToLinearSrgb(cur);
	if (hex) return hex;
	const match = cur.match(/^okhsl\(\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\s*\)$/);
	assert.ok(match, `expected okhsl color, got "${cur}"`);
	return okhslToLinearRgb(Number(match[1]), Number(match[2]), Number(match[3]));
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
	const lum = (rgb: [number, number, number]) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
	const la = lum(a);
	const lb = lum(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test("all shipped themes maintain readable WCAG contrast for core, diff, and thinking tokens", () => {
	const files = readdirSync(THEMES_DIR).filter((name) => name.endsWith(".json")).sort();
	for (const file of files) {
		const raw = JSON.parse(readFileSync(new URL(file, THEMES_DIR), "utf8")) as {
			vars: Record<string, string>;
			colors: Record<string, string>;
			export: { pageBg: string };
		};
		const c = (token: string) => resolveOkhsl(raw.colors[token], raw.vars);
		const bg = resolveOkhsl(raw.export.pageBg, raw.vars);

		assert.ok(contrastRatio(c("text"), bg) >= 7, `${file}: text/pageBg < 7:1`);
		assert.ok(contrastRatio(c("muted"), bg) >= 4.5, `${file}: muted/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("accent"), bg) >= 4.5, `${file}: accent/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("success"), bg) >= 4.5, `${file}: success/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("warning"), bg) >= 4.5, `${file}: warning/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("error"), bg) >= 4.5, `${file}: error/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("thinkingText"), bg) >= 4.5, `${file}: thinkingText/pageBg < 4.5:1`);
		assert.ok(contrastRatio(c("thinkingOff"), bg) >= 3.0, `${file}: thinkingOff/pageBg < 3.0:1`);
		assert.ok(contrastRatio(c("toolDiffAdded"), c("toolSuccessBg")) >= 4.5, `${file}: toolDiffAdded/toolSuccessBg < 4.5:1`);
		assert.ok(contrastRatio(c("toolDiffRemoved"), c("toolErrorBg")) >= 4.5, `${file}: toolDiffRemoved/toolErrorBg < 4.5:1`);
		assert.ok(contrastRatio(c("userMessageText"), c("userMessageBg")) >= 7, `${file}: userMessageText/userMessageBg < 7:1`);
		assert.ok(contrastRatio(c("customMessageText"), c("customMessageBg")) >= 7, `${file}: customMessageText/customMessageBg < 7:1`);
	}
});
