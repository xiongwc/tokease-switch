import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UniversalProviderFormModal } from "@/components/universal/UniversalProviderFormModal";
import type { UniversalProvider } from "@/types";

vi.mock("@/hooks/useDarkMode", () => ({
  useDarkMode: () => false,
}));

vi.mock("@/components/JsonEditor", () => ({
  default: ({ value }: { value: string }) => (
    <pre data-testid="json-editor">{value}</pre>
  ),
}));

vi.mock("@/components/ProviderIcon", () => ({
  ProviderIcon: () => null,
}));

vi.mock("@/components/common/FullScreenPanel", () => ({
  FullScreenPanel: ({
    isOpen,
    children,
    footer,
  }: {
    isOpen: boolean;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) =>
    isOpen ? (
      <div>
        {children}
        {footer}
      </div>
    ) : null,
}));

const makeProvider = (id: string, apiKey: string): UniversalProvider => ({
  id,
  name: `Provider ${id}`,
  providerType: "newapi",
  baseUrl: "https://api.example.com",
  apiKey,
  apps: { claude: true, codex: true, gemini: true },
  models: {},
});

describe("UniversalProviderFormModal state reset", () => {
  it("only needs an API key to save the default Tokease configuration", () => {
    const onSave = vi.fn();
    const { getByRole } = render(
      <UniversalProviderFormModal isOpen onClose={vi.fn()} onSave={onSave} />,
    );
    expect(document.getElementById("name")).toHaveValue("Tokease");
    expect(document.getElementById("baseUrl")).toHaveValue(
      "https://tokease.com",
    );
    fireEvent.change(document.getElementById("apiKey")!, {
      target: { value: "sk-tokease-test" },
    });
    fireEvent.click(getByRole("button", { name: "添加" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Tokease",
        providerType: "tokease",
        baseUrl: "https://tokease.com",
        apiKey: "sk-tokease-test",
        apps: { claude: true, codex: true, gemini: true },
      }),
    );
  });

  it("resets gateway defaults when changing presets while keeping the entered key", () => {
    const { getByRole } = render(
      <UniversalProviderFormModal isOpen onClose={vi.fn()} onSave={vi.fn()} />,
    );
    fireEvent.change(document.getElementById("apiKey")!, {
      target: { value: "sk-entered" },
    });
    fireEvent.click(getByRole("button", { name: "NewAPI" }));
    expect(document.getElementById("baseUrl")).toHaveValue("");
    expect(document.getElementById("websiteUrl")).toHaveValue(
      "https://www.newapi.pro",
    );
    fireEvent.click(getByRole("button", { name: "Tokease" }));
    expect(document.getElementById("baseUrl")).toHaveValue(
      "https://tokease.com",
    );
    expect(document.getElementById("apiKey")).toHaveValue("sk-entered");
  });

  it("resets showApiKey to password mode when switching providers or reopening", () => {
    const first = makeProvider("p1", "sk-first");
    const second = makeProvider("p2", "sk-second");

    const { rerender } = render(
      <UniversalProviderFormModal
        isOpen
        onClose={vi.fn()}
        onSave={vi.fn()}
        editingProvider={first}
      />,
    );

    const apiKeyInput = () =>
      document.getElementById("apiKey") as HTMLInputElement;
    expect(apiKeyInput()).toHaveAttribute("type", "password");

    const toggleButton = apiKeyInput().parentElement?.querySelector("button");
    expect(toggleButton).not.toBeNull();
    fireEvent.click(toggleButton!);
    expect(apiKeyInput()).toHaveAttribute("type", "text");

    rerender(
      <UniversalProviderFormModal
        isOpen
        onClose={vi.fn()}
        onSave={vi.fn()}
        editingProvider={second}
      />,
    );
    expect(apiKeyInput()).toHaveAttribute("type", "password");
    expect(apiKeyInput()).toHaveValue("sk-second");

    fireEvent.click(apiKeyInput().parentElement!.querySelector("button")!);
    expect(apiKeyInput()).toHaveAttribute("type", "text");

    rerender(
      <UniversalProviderFormModal
        isOpen={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
        editingProvider={second}
      />,
    );
    rerender(
      <UniversalProviderFormModal
        isOpen
        onClose={vi.fn()}
        onSave={vi.fn()}
        editingProvider={second}
      />,
    );
    expect(apiKeyInput()).toHaveAttribute("type", "password");
  });
});
