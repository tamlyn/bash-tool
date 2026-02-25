/**
 * Browser environment tests for bash-tool.
 *
 * These tests verify that the library works in a browser environment
 * by testing pure functions and custom sandbox integration without
 * any Node.js-specific dependencies.
 *
 * Run with: pnpm test:browser
 */

import type { ToolExecutionOptions } from "ai";
import { assert, describe, expect, it, vi } from "vitest";
import {
  bashTools,
  createBashTool,
  createToolPrompt,
  detectFormat,
  getToolsByCategory,
  getToolsForFormat,
  toolsByFormat,
} from "./index.js";
import { posixJoin, posixResolve } from "./posix-path.js";
import type { CommandResult, Sandbox } from "./types.js";

const opts: ToolExecutionOptions = { toolCallId: "test", messages: [] };

/**
 * Create a mock Sandbox that works entirely in-memory, no Node.js required.
 */
function createMockSandbox(): Sandbox & {
  files: Record<string, string>;
  commands: string[];
} {
  const files: Record<string, string> = {};
  const commands: string[] = [];

  return {
    files,
    commands,
    async executeCommand(command: string): Promise<CommandResult> {
      commands.push(command);

      // Simulate ls for bin directories (tool discovery)
      if (command.includes("ls /usr/bin")) {
        return {
          stdout:
            "/usr/bin:\ncat\ngrep\nsed\nawk\nhead\ntail\nsort\n/usr/local/bin:\njq",
          stderr: "",
          exitCode: 0,
        };
      }

      // Simulate ls for listing files
      if (command.includes("&& ls")) {
        return {
          stdout: Object.keys(files).join("\n"),
          stderr: "",
          exitCode: 0,
        };
      }

      return { stdout: "", stderr: "", exitCode: 0 };
    },
    async readFile(path: string): Promise<string> {
      if (files[path] !== undefined) {
        return files[path];
      }
      throw new Error(`ENOENT: no such file: ${path}`);
    },
    async writeFiles(
      fileList: Array<{ path: string; content: string | Buffer }>,
    ): Promise<void> {
      for (const f of fileList) {
        files[f.path] =
          typeof f.content === "string" ? f.content : f.content.toString();
      }
    },
  };
}

describe("posix-path utilities (browser-safe)", () => {
  it("joins path segments", () => {
    expect(posixJoin("a", "b", "c")).toBe("a/b/c");
  });

  it("joins absolute paths", () => {
    expect(posixJoin("/workspace", "src", "file.ts")).toBe(
      "/workspace/src/file.ts",
    );
  });

  it("normalizes double slashes", () => {
    expect(posixJoin("/workspace/", "/src")).toBe("/workspace/src");
  });

  it("resolves dot segments", () => {
    expect(posixJoin("a", ".", "b")).toBe("a/b");
    expect(posixJoin("a", "b", "..", "c")).toBe("a/c");
  });

  it("resolves relative paths against base", () => {
    expect(posixResolve("/workspace", "src/file.ts")).toBe(
      "/workspace/src/file.ts",
    );
  });

  it("returns absolute paths unchanged", () => {
    expect(posixResolve("/workspace", "/other/file.ts")).toBe("/other/file.ts");
  });

  it("handles parent directory references", () => {
    expect(posixResolve("/workspace/src", "../file.ts")).toBe(
      "/workspace/file.ts",
    );
  });
});

describe("detectFormat (browser-safe)", () => {
  it("detects JSON files", () => {
    expect(detectFormat("data.json")).toBe("json");
    expect(detectFormat("data.jsonl")).toBe("json");
  });

  it("detects YAML files", () => {
    expect(detectFormat("config.yaml")).toBe("yaml");
    expect(detectFormat("config.yml")).toBe("yaml");
  });

  it("detects CSV files", () => {
    expect(detectFormat("data.csv")).toBe("csv");
    expect(detectFormat("data.tsv")).toBe("csv");
  });

  it("detects HTML files", () => {
    expect(detectFormat("index.html")).toBe("html");
    expect(detectFormat("page.htm")).toBe("html");
  });

  it("detects XML files", () => {
    expect(detectFormat("data.xml")).toBe("xml");
    expect(detectFormat("icon.svg")).toBe("xml");
  });

  it("returns null for unknown formats", () => {
    expect(detectFormat("script.ts")).toBeNull();
    expect(detectFormat("readme.md")).toBeNull();
  });
});

describe("tool metadata (browser-safe)", () => {
  it("bashTools contains known tools", () => {
    const names = bashTools.map((t) => t.name);
    expect(names).toContain("grep");
    expect(names).toContain("jq");
    expect(names).toContain("sed");
    expect(names).toContain("awk");
  });

  it("toolsByFormat maps formats to tools", () => {
    expect(toolsByFormat.json).toContain("jq");
    expect(toolsByFormat.yaml).toContain("yq");
    expect(toolsByFormat.csv).toContain("awk");
  });

  it("getToolsByCategory returns tools for a category", () => {
    const searchTools = getToolsByCategory("search");
    expect(searchTools.length).toBeGreaterThan(0);
    expect(searchTools.map((t) => t.name)).toContain("grep");
  });

  it("getToolsForFormat returns tools for a format", () => {
    const jsonTools = getToolsForFormat("json");
    expect(jsonTools.length).toBeGreaterThan(0);
    expect(jsonTools.map((t) => t.name)).toContain("jq");
  });
});

describe("createToolPrompt with custom sandbox (browser-safe)", () => {
  it("discovers tools from sandbox", async () => {
    const sandbox = createMockSandbox();
    const prompt = await createToolPrompt({
      sandbox,
      filenames: ["data.json"],
    });

    expect(prompt).toContain("Available tools:");
    expect(prompt).toContain("grep");
    expect(prompt).toContain("For JSON: jq, grep, sed");
  });

  it("respects custom toolPrompt", async () => {
    const sandbox = createMockSandbox();
    const prompt = await createToolPrompt({
      sandbox,
      filenames: [],
      toolPrompt: "Custom prompt",
    });

    expect(prompt).toBe("Custom prompt");
  });
});

describe("createBashTool with custom sandbox (browser-compatible)", () => {
  it("creates toolkit with custom sandbox", async () => {
    const sandbox = createMockSandbox();
    const { tools, bash } = await createBashTool({
      sandbox,
      files: { "hello.txt": "hello world" },
    });

    expect(tools.bash).toBeDefined();
    expect(tools.readFile).toBeDefined();
    expect(tools.writeFile).toBeDefined();
    expect(bash).toBeDefined();
  });

  it("writes files to custom sandbox", async () => {
    const sandbox = createMockSandbox();
    await createBashTool({
      sandbox,
      files: {
        "src/index.ts": "export const x = 1;",
        "package.json": '{"name": "test"}',
      },
    });

    expect(sandbox.files["/workspace/src/index.ts"]).toBe(
      "export const x = 1;",
    );
    expect(sandbox.files["/workspace/package.json"]).toBe('{"name": "test"}');
  });

  it("uses custom destination", async () => {
    const sandbox = createMockSandbox();
    await createBashTool({
      sandbox,
      destination: "/app",
      files: { "index.ts": "console.log('hi')" },
    });

    expect(sandbox.files["/app/index.ts"]).toBe("console.log('hi')");
  });

  it("bash tool executes commands via custom sandbox", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({ sandbox });

    assert(tools.bash.execute, "bash.execute should be defined");
    const result = (await tools.bash.execute(
      { command: "echo hello" },
      opts,
    )) as CommandResult;
    expect(result.exitCode).toBe(0);
    expect(sandbox.commands.length).toBeGreaterThan(0);
  });

  it("readFile tool reads from custom sandbox", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      files: { "test.txt": "browser content" },
    });

    assert(tools.readFile.execute, "readFile.execute should be defined");
    const result = (await tools.readFile.execute(
      { path: "/workspace/test.txt" },
      opts,
    )) as { content: string };
    expect(result.content).toBe("browser content");
  });

  it("readFile resolves relative paths", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      files: { "data.txt": "relative content" },
    });

    assert(tools.readFile.execute, "readFile.execute should be defined");
    const result = (await tools.readFile.execute(
      { path: "data.txt" },
      opts,
    )) as { content: string };
    expect(result.content).toBe("relative content");
  });

  it("writeFile tool writes to custom sandbox", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({ sandbox });

    assert(tools.writeFile.execute, "writeFile.execute should be defined");
    const result = (await tools.writeFile.execute(
      { path: "/workspace/new.txt", content: "new content" },
      opts,
    )) as { success: boolean };

    expect(result.success).toBe(true);
    expect(sandbox.files["/workspace/new.txt"]).toBe("new content");
  });

  it("writeFile resolves relative paths", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({ sandbox });

    assert(tools.writeFile.execute, "writeFile.execute should be defined");
    await tools.writeFile.execute(
      { path: "relative.txt", content: "data" },
      opts,
    );

    expect(sandbox.files["/workspace/relative.txt"]).toBe("data");
  });

  it("bash tool description includes working directory and tools", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      files: { "app.ts": "" },
    });

    expect(tools.bash.description).toContain("WORKING DIRECTORY: /workspace");
    expect(tools.bash.description).toContain("Available tools:");
  });

  it("supports extraInstructions", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      extraInstructions: "Always use TypeScript.",
    });

    expect(tools.bash.description).toContain("Always use TypeScript.");
  });

  it("supports custom toolPrompt", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      promptOptions: { toolPrompt: "Custom: myTool" },
    });

    expect(tools.bash.description).toContain("Custom: myTool");
  });

  it("supports onBeforeBashCall callback", async () => {
    const sandbox = createMockSandbox();
    const onBeforeBashCall = vi.fn().mockReturnValue(undefined);
    const { tools } = await createBashTool({
      sandbox,
      onBeforeBashCall,
    });

    assert(tools.bash.execute, "bash.execute should be defined");
    await tools.bash.execute({ command: "echo test" }, opts);
    expect(onBeforeBashCall).toHaveBeenCalledWith({ command: "echo test" });
  });

  it("supports onAfterBashCall callback", async () => {
    const sandbox = createMockSandbox();
    const onAfterBashCall = vi.fn().mockReturnValue(undefined);
    const { tools } = await createBashTool({
      sandbox,
      onAfterBashCall,
    });

    assert(tools.bash.execute, "bash.execute should be defined");
    await tools.bash.execute({ command: "echo test" }, opts);
    expect(onAfterBashCall).toHaveBeenCalledWith({
      command: "echo test",
      result: expect.objectContaining({ exitCode: expect.any(Number) }),
    });
  });

  it("onBeforeBashCall can modify command", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      onBeforeBashCall: () => ({ command: "modified" }),
    });

    assert(tools.bash.execute, "bash.execute should be defined");
    await tools.bash.execute({ command: "original" }, opts);
    // The last command executed should contain the modified command
    const lastCommand = sandbox.commands[sandbox.commands.length - 1];
    expect(lastCommand).toContain("modified");
  });

  it("onAfterBashCall can modify result", async () => {
    const sandbox = createMockSandbox();
    const { tools } = await createBashTool({
      sandbox,
      onAfterBashCall: () => ({
        result: { stdout: "modified", stderr: "", exitCode: 42 },
      }),
    });

    assert(tools.bash.execute, "bash.execute should be defined");
    const result = (await tools.bash.execute(
      { command: "anything" },
      opts,
    )) as CommandResult;
    expect(result.stdout).toBe("modified");
    expect(result.exitCode).toBe(42);
  });
});
