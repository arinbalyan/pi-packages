import assert from "node:assert/strict";
import test from "node:test";
import {
	appearanceFromOscReply,
	detectAppearance,
	macAppearanceProbe,
	readOverride,
	syncTheme,
	type AppearanceProbes,
} from "../src/appearance.ts";

function probes(overrides: Partial<AppearanceProbes>): AppearanceProbes {
	return { override: null, mac: () => null, osc: () => null, ...overrides };
}

test("detectAppearance prefers override, then mac, then osc, then dark", () => {
	assert.equal(detectAppearance(probes({ override: "light", mac: () => "dark" })), "light");
	assert.equal(detectAppearance(probes({ mac: () => "light" })), "light");
	assert.equal(detectAppearance(probes({ mac: () => "dark" })), "dark");
	assert.equal(detectAppearance(probes({ mac: () => null, osc: () => "light" })), "light");
	assert.equal(detectAppearance(probes({})), "dark");
});

test("appearanceFromOscReply parses light and dark terminal backgrounds", () => {
	assert.equal(appearanceFromOscReply("\x1b]11;rgb:0000/0000/0000\x1b\\"), "dark");
	assert.equal(appearanceFromOscReply("\x1b]11;rgb:ffff/ffff/ffff\x1b\\"), "light");
	assert.equal(appearanceFromOscReply("garbage"), null);
});

test("macAppearanceProbe returns null off macOS", () => {
	if (process.platform !== "darwin") {
		assert.equal(macAppearanceProbe(), null);
	}
});

test("readOverride reads PI_GOOD_THEMES_APPEARANCE case-insensitively", () => {
	assert.equal(readOverride({ PI_GOOD_THEMES_APPEARANCE: "LIGHT" } as NodeJS.ProcessEnv), "light");
	assert.equal(readOverride({ PI_GOOD_THEMES_APPEARANCE: " dark " } as NodeJS.ProcessEnv), "dark");
	assert.equal(readOverride({ PI_GOOD_THEMES_APPEARANCE: "purple" } as NodeJS.ProcessEnv), null);
	assert.equal(readOverride({} as NodeJS.ProcessEnv), null);
});

function fakeCtx(opts: {
	hasUI?: boolean;
	themeName?: string;
	setThemeResult?: { success: boolean; error?: string };
}) {
	const calls = { setTheme: [] as string[], notify: [] as Array<[string, string | undefined]> };
	const ctx = {
		hasUI: opts.hasUI ?? true,
		ui: {
			theme: { name: opts.themeName },
			setTheme: (name: string) => {
				calls.setTheme.push(name);
				return opts.setThemeResult ?? { success: true };
			},
			notify: (msg: string, type?: string) => {
				calls.notify.push([msg, type]);
			},
		},
	};
	return { ctx: ctx as never, calls };
}

test("syncTheme only manages our two themes and never overrides an explicit choice", () => {
	const env = { PI_GOOD_THEMES_APPEARANCE: "dark" } as NodeJS.ProcessEnv;

	const noUI = fakeCtx({ hasUI: false, themeName: "good-dark" });
	syncTheme(noUI.ctx, { env });
	assert.equal(noUI.calls.setTheme.length, 0);

	const other = fakeCtx({ hasUI: true, themeName: "midnight-slate" });
	syncTheme(other.ctx, { env });
	assert.equal(other.calls.setTheme.length, 0);

	const switching = fakeCtx({ hasUI: true, themeName: "good-dark" });
	syncTheme(switching.ctx, { env: { PI_GOOD_THEMES_APPEARANCE: "light" } as NodeJS.ProcessEnv });
	assert.deepEqual(switching.calls.setTheme, ["good-light"]);

	const noop = fakeCtx({ hasUI: true, themeName: "good-dark" });
	syncTheme(noop.ctx, { env });
	assert.equal(noop.calls.setTheme.length, 0);

	const failing = fakeCtx({ hasUI: true, themeName: "good-dark", setThemeResult: { success: false, error: "nope" } });
	syncTheme(failing.ctx, { env: { PI_GOOD_THEMES_APPEARANCE: "light" } as NodeJS.ProcessEnv });
	assert.equal(failing.calls.notify.length, 1);
	assert.equal(failing.calls.notify[0][1], "warning");
	assert.match(failing.calls.notify[0][0], /nope/);
});

test("syncTheme honours custom theme names and the enabled flag", () => {
	const env = { PI_GOOD_THEMES_APPEARANCE: "light" } as NodeJS.ProcessEnv;
	const custom = fakeCtx({ hasUI: true, themeName: "my-dark" });
	syncTheme(custom.ctx, { env, darkTheme: "my-dark", lightTheme: "my-light" });
	assert.deepEqual(custom.calls.setTheme, ["my-light"]);

	const disabled = fakeCtx({ hasUI: true, themeName: "good-dark" });
	syncTheme(disabled.ctx, { env, enabled: false });
	assert.equal(disabled.calls.setTheme.length, 0);
});

