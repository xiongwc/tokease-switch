import { describe, expect, it } from "vitest";
import { parse as parseToml } from "smol-toml";
import { providerPresets } from "@/config/claudeProviderPresets";
import { claudeDesktopProviderPresets } from "@/config/claudeDesktopProviderPresets";
import { codexProviderPresets } from "@/config/codexProviderPresets";
import { geminiProviderPresets } from "@/config/geminiProviderPresets";
import { opencodeProviderPresets } from "@/config/opencodeProviderPresets";
import { openclawProviderPresets } from "@/config/openclawProviderPresets";
import { piProviderPresets } from "@/config/piProviderPresets";
import { ompProviderPresets } from "@/config/ompProviderPresets";
import { copilotProviderPresets } from "@/config/copilotProviderPresets";
import { mcodeProviderPresets } from "@/config/mcodeProviderPresets";
import {
  universalProviderPresets,
  createUniversalProviderFromPreset,
} from "@/config/universalProviderPresets";

const find = <T extends { name: string }>(presets: T[]) =>
  presets.find((preset) => preset.name === "Tokease")!;

describe("Tokease ready-to-use presets", () => {
  it.each([
    ["Claude", providerPresets],
    ["Claude Desktop", claudeDesktopProviderPresets],
    ["Codex", codexProviderPresets],
    ["Gemini", geminiProviderPresets],
    ["OpenCode", opencodeProviderPresets],
    ["OpenClaw", openclawProviderPresets],
    ["Pi", piProviderPresets],
    ["Oh My Pi", ompProviderPresets],
    ["Copilot", copilotProviderPresets],
    ["MCode", mcodeProviderPresets],
  ] as const)("%s links to Tokease key management", (_app, presets) => {
    const matches = presets.filter((p) => p.name === "Tokease");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      websiteUrl: "https://tokease.com",
      apiKeyUrl: "https://tokease.com/console/token",
      category: "aggregator",
    });
  });

  it("uses Anthropic's root endpoint and only currently listed Claude models", () => {
    const preset = find(providerPresets);
    expect(preset.settingsConfig).toEqual({
      env: {
        ANTHROPIC_BASE_URL: "https://tokease.com",
        ANTHROPIC_AUTH_TOKEN: "",
        ANTHROPIC_MODEL: "claude-sonnet-5",
        ANTHROPIC_DEFAULT_HAIKU_MODEL: "claude-sonnet-5",
        ANTHROPIC_DEFAULT_SONNET_MODEL: "claude-sonnet-5",
        ANTHROPIC_DEFAULT_OPUS_MODEL: "claude-opus-5",
      },
    });
  });

  it("uses native Responses with a /v1 base for Codex", () => {
    const preset = find(codexProviderPresets);
    expect(preset.auth).toEqual({ OPENAI_API_KEY: "" });
    expect(preset.apiFormat).toBe("openai_responses");
    expect(parseToml(preset.config)).toMatchObject({
      model: "gpt-6.2-sol",
      model_provider: "custom",
      model_providers: {
        custom: {
          base_url: "https://tokease.com/v1",
          wire_api: "responses",
          requires_openai_auth: true,
        },
      },
    });
  });

  it("lets Gemini append its own /v1beta path", () => {
    expect(find(geminiProviderPresets).settingsConfig).toMatchObject({
      env: {
        GOOGLE_GEMINI_BASE_URL: "https://tokease.com",
        GEMINI_API_KEY: "",
        GEMINI_MODEL: "gemini-3.8-flash",
      },
    });
  });

  it("defaults universal providers to Tokease and keeps model edits isolated", () => {
    const preset = universalProviderPresets[0];
    expect(preset.name).toBe("Tokease");
    expect(preset.defaultBaseUrl).toBe("https://tokease.com");
    const first = createUniversalProviderFromPreset(
      preset,
      "a",
      preset.defaultBaseUrl!,
      "sk-test",
    );
    const second = createUniversalProviderFromPreset(
      preset,
      "b",
      preset.defaultBaseUrl!,
      "sk-test",
    );
    expect(first.apps).toEqual({ claude: true, codex: true, gemini: true });
    first.models.codex!.model = "custom-model";
    expect(second.models.codex!.model).toBe("gpt-6.2-sol");
    expect(preset.defaultModels.codex!.model).toBe("gpt-6.2-sol");
  });
});
