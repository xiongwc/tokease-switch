import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8");
const json = (path: string) => JSON.parse(read(path));

describe("tokease-switch release identity", () => {
  it("keeps the executable, installers and all version declarations aligned", () => {
    const pkg = json("package.json");
    const tauri = json("src-tauri/tauri.conf.json");
    const cargo = parseToml(read("src-tauri/Cargo.toml"));
    const lock = parseToml(read("src-tauri/Cargo.lock"));
    expect(pkg.name).toBe("tokease-switch");
    expect(tauri.productName).toBe(pkg.name);
    expect(tauri.identifier).toBe("com.tokease.switch");
    expect(tauri.bundle.publisher).toBe("Tokease");
    expect(cargo.package).toMatchObject({
      name: pkg.name,
      version: pkg.version,
    });
    expect(cargo.bin).toEqual([expect.objectContaining({ name: pkg.name })]);
    expect(lock.package).toContainEqual(
      expect.objectContaining({ name: pkg.name, version: pkg.version }),
    );
    expect(tauri.version).toBe(pkg.version);
    expect(json(`src/whats-new/${pkg.version}.json`).version).toBe(pkg.version);
    expect(json("src-tauri/tauri.linux.conf.json").productName).toBe(pkg.name);
    expect(read("src-tauri/wix/per-user-main.wxs")).toContain(
      'Target="tokease-switch.exe"',
    );
  });

  it("updates only from this fork with an independent public key", () => {
    const updater = json("src-tauri/tauri.conf.json").plugins.updater;
    expect(updater.endpoints).toEqual([
      "https://github.com/xiongwc/tokease-switch/releases/latest/download/latest.json",
    ]);
    expect(Buffer.from(updater.pubkey, "base64").toString()).toContain(
      "untrusted comment:",
    );
    const workflow = parseYaml(read(".github/workflows/release.yml"));
    const steps = workflow.jobs["publish-release"].steps;
    const publish = steps.find((s: { uses?: string }) =>
      s.uses?.startsWith("softprops/action-gh-release@"),
    );
    expect(publish.with.prerelease).toBe(false);
    expect(publish.with.make_latest).toBe(true);
    expect(publish.with.name).toBe("tokease-switch ${{ github.ref_name }}");
    expect(read(".github/workflows/release.yml")).not.toContain("CC-Switch");
  });

  it("packages macOS disk images with system tooling on Intel runners", () => {
    const workflow = parseYaml(read(".github/workflows/release.yml"));
    const prepare = workflow.jobs["macos-release"].steps.find(
      (step: { name?: string }) => step.name === "Prepare macOS Assets",
    );
    expect(prepare.run).not.toMatch(/\bbrew install\b/);
    expect(prepare.run).toContain("hdiutil create");
    expect(prepare.run).toContain("hdiutil verify");
  });
});
