import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const script = pathToFileURL(resolve("scripts/upstream-release.mjs")).href;
function run(code: string, data: unknown) {
  return execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import * as api from ${JSON.stringify(script)}; const data = JSON.parse(process.argv[1]); ${code}`,
      JSON.stringify(data),
    ],
    { encoding: "utf8", stdio: "pipe" },
  ).trim();
}

function fixture(dependencyConflict = false, sourceConflict = false) {
  const root = mkdtempSync(join(tmpdir(), "tokease-upstream-test-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const write = (path: string, value: string | object) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`,
    );
  };
  const versions = (version: string, fork: boolean, dependency: string) => {
    write("package.json", {
      name: fork ? "tokease-switch" : "cc-switch-app",
      version,
      dependencies: { example: dependency },
    });
    write("src-tauri/tauri.conf.json", {
      productName: fork ? "tokease-switch" : "CC Switch",
      version,
      identifier: fork ? "com.tokease.switch" : "com.ccswitch.app",
    });
    write(
      "src-tauri/Cargo.toml",
      `[package]\nname = "${fork ? "tokease-switch" : "cc-switch"}"\nversion = "${version}"\n\n[dependencies]\nexample = "${dependency}"\n`,
    );
    write(
      "src-tauri/Cargo.lock",
      `version = 4\n\n[[package]]\nname = "${fork ? "tokease-switch" : "cc-switch"}"\nversion = "${version}"\ndependencies = ["example"]\n\n[[package]]\nname = "example"\nversion = "${dependency}"\n`,
    );
  };
  git("init", "-b", "fork");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  versions("4.0.52", false, "1.0.0");
  write("src/example.txt", "base\n");
  write(".github/workflows/release.yml", "name: base\n");
  git("add", ".");
  git("commit", "-m", "base");
  const base = git("rev-parse", "HEAD");
  git("checkout", "-b", "upstream");
  versions("4.0.53", false, "2.0.0");
  write(".github/workflows/release.yml", "name: upstream\n");
  write(".github/workflows/new-upstream.yml", "name: upstream-only\n");
  write("src/whats-new/4.0.53.json", {
    version: "4.0.53",
    items: [{ en: "upstream" }],
  });
  if (sourceConflict) write("src/example.txt", "upstream\n");
  git("add", ".");
  git("commit", "-m", "upstream release");
  const upstream = git("rev-parse", "HEAD");
  git("checkout", "fork");
  versions("4.0.53", true, dependencyConflict ? "3.0.0" : "1.0.0");
  write(".github/workflows/release.yml", "name: tokease-switch\n");
  write("src/config/tokease.ts", 'export const name = "Tokease";\n');
  write("src/whats-new/4.0.53.json", {
    version: "4.0.53",
    items: [{ en: "Tokease" }],
  });
  write(".github/upstream-release.json", {
    repository: "farion1231/cc-switch",
    tag: "v4.0.52",
    sha: base,
    forkVersion: "4.0.53",
    autoPublish: false,
  });
  if (sourceConflict) write("src/example.txt", "fork\n");
  git("add", ".");
  git("commit", "-m", "fork customizations");
  return {
    root,
    git,
    upstream,
    json: (path: string) => JSON.parse(readFileSync(join(root, path), "utf8")),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("automatic upstream release synchronization", () => {
  it.each([
    ["4.0.53", "v4.0.53", "4.0.54"],
    ["4.0.58", "v4.0.54", "4.0.59"],
    ["4.0.53", "v4.1.0", "4.1.1"],
  ])("always advances the fork version (%s, %s)", (current, tag, expected) => {
    expect(
      JSON.parse(
        run(
          'console.log(JSON.stringify(api.planRelease({tag:"v4.0.52"}, data.current, {tag_name:data.tag})));',
          { current, tag },
        ),
      ).version,
    ).toBe(expected);
  });

  it.each([
    { tag_name: "v4.0.52" },
    { tag_name: "v4.0.51" },
    { tag_name: "v4.0.54-beta.1", prerelease: true },
    { tag_name: "v4.0.54", draft: true },
    { tag_name: "nightly" },
  ])("ignores old, draft and prerelease events: $tag_name", (release) => {
    expect(
      run(
        'console.log(JSON.stringify(api.planRelease({tag:"v4.0.52"}, "4.0.53", data)));',
        release,
      ),
    ).toBe("null");
  });

  it("merges upstream dependency changes, preserves fork identity and handles colliding summaries", () => {
    const f = fixture();
    try {
      expect(
        JSON.parse(
          run(
            'console.log(JSON.stringify(api.prepareRelease(data.root, {tag_name:"v4.0.53"}, "upstream")));',
            { root: f.root },
          ),
        ).version,
      ).toBe("4.0.54");
      expect(f.json("package.json")).toMatchObject({
        name: "tokease-switch",
        version: "4.0.54",
        dependencies: { example: "2.0.0" },
      });
      expect(f.json("src-tauri/tauri.conf.json")).toMatchObject({
        productName: "tokease-switch",
        identifier: "com.tokease.switch",
        version: "4.0.54",
      });
      expect(
        readFileSync(join(f.root, "src-tauri/Cargo.lock"), "utf8"),
      ).toContain('name = "example"\nversion = "2.0.0"');
      expect(
        readFileSync(join(f.root, "src/config/tokease.ts"), "utf8"),
      ).toContain('"Tokease"');
      expect(f.json("src/whats-new/4.0.53.json").items[0].en).toBe("Tokease");
      expect(f.json("src/whats-new/4.0.54.json").version).toBe("4.0.54");
      expect(f.json(".github/upstream-release.json")).toMatchObject({
        sha: f.upstream,
        autoPublish: true,
      });
      expect(
        readFileSync(join(f.root, ".github/workflows/release.yml"), "utf8"),
      ).toBe("name: tokease-switch\n");
      expect(f.git("ls-files", ".github/workflows/new-upstream.yml")).toBe("");
    } finally {
      f.cleanup();
    }
  });

  it.each([
    [true, false],
    [false, true],
  ])(
    "stops and aborts substantive conflicts (dependency=%s, source=%s)",
    (dependency, source) => {
      const f = fixture(dependency, source);
      try {
        const before = f.git("rev-parse", "HEAD");
        expect(() =>
          run(
            'api.prepareRelease(data.root, {tag_name:"v4.0.53"}, "upstream");',
            { root: f.root },
          ),
        ).toThrow();
        expect(f.git("rev-parse", "HEAD")).toBe(before);
        expect(f.git("status", "--porcelain")).toBe("");
      } finally {
        f.cleanup();
      }
    },
  );

  it("runs hourly and gates automatic publication on successful full CI at the merge commit", () => {
    const workflow = parse(
      readFileSync(
        resolve(".github/workflows/sync-upstream-release.yml"),
        "utf8",
      ),
    );
    expect(workflow.on.schedule).toEqual([{ cron: "17 * * * *" }]);
    expect(workflow.on.workflow_run.workflows).toEqual(["CI"]);
    expect(workflow.jobs["publish-after-ci"].if).toContain(
      "conclusion == 'success'",
    );
    expect(workflow.jobs["publish-after-ci"].steps.at(-1).run).toContain(
      '"$(git rev-parse HEAD)" = "$CI_SHA"',
    );
    const release = parse(
      readFileSync(resolve(".github/workflows/release.yml"), "utf8"),
    );
    expect(release.on.workflow_dispatch.inputs.publish.default).toBe(false);
    expect(
      release.jobs["whats-new-check"].steps.some((step: { run?: string }) =>
        step.run?.includes('.event == "workflow_dispatch"'),
      ),
    ).toBe(true);
  });
});
