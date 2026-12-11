/** Public endpoints and model IDs verified against https://tokease.com/api/pricing. */
export const TOKEASE = {
  name: "TokEase",
  websiteUrl: "https://tokease.com",
  apiKeyUrl: "https://tokease.com/console/token",
  baseUrl: "https://tokease.com",
  openaiBaseUrl: "https://tokease.com/v1",
  claudeModel: "claude-sonnet-5",
  claudeOpusModel: "claude-opus-5",
  codexModel: "gpt-6.2-sol",
  geminiModel: "gemini-3.8-flash",
  icon: "newapi",
  iconColor: "#00A67E",
} as const;

export const tokeasePresetMetadata = {
  name: TOKEASE.name,
  websiteUrl: TOKEASE.websiteUrl,
  apiKeyUrl: TOKEASE.apiKeyUrl,
  category: "aggregator" as const,
  icon: TOKEASE.icon,
  iconColor: TOKEASE.iconColor,
};
