import type { ThemeColor } from "@earendil-works/pi-coding-agent";

export function thinkingColorFor(level: string | null | undefined): ThemeColor {
	switch ((level ?? "off").toLowerCase()) {
		case "minimal":
			return "thinkingMinimal";
		case "low":
			return "thinkingLow";
		case "medium":
			return "thinkingMedium";
		case "high":
			return "thinkingHigh";
		case "xhigh":
			return "thinkingXhigh";
		case "max":
			return "thinkingMax";
		default:
			return "thinkingOff";
	}
}
