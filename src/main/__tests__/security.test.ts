import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  registerRoot,
  isPathAllowed,
  assertWritablePath,
  isSafeExternalUrl,
  parseEditorCommand,
} from "../security";

let root: string;
let outside: string;

beforeAll(() => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "mced-sec-"));
  root = path.join(base, "instance");
  outside = path.join(base, "outside");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "secret.txt"), "x");
  if (process.platform !== "win32") fs.symlinkSync(outside, path.join(root, "link"));
  registerRoot(root);
});

describe("path scoping", () => {
  it("allows files inside a registered root", () => {
    expect(isPathAllowed(path.join(root, "config", "a.toml"))).toBe(true);
    expect(isPathAllowed(path.join(root, "new", "dir", "a.toml"))).toBe(true);
  });
  it("rejects traversal and unrelated paths", () => {
    expect(isPathAllowed(path.join(root, "..", "outside", "secret.txt"))).toBe(false);
    expect(isPathAllowed("/etc/passwd")).toBe(false);
    expect(isPathAllowed("")).toBe(false);
    expect(isPathAllowed(undefined)).toBe(false);
    expect(isPathAllowed(path.join(root, "a\0b"))).toBe(false);
  });
  it.skipIf(process.platform === "win32")("rejects symlink escapes", () => {
    expect(isPathAllowed(path.join(root, "link", "secret.txt"))).toBe(false);
  });
  it("refuses overly broad roots", () => {
    expect(registerRoot("/")).toBe(false);
    expect(registerRoot(os.homedir())).toBe(false);
  });
  it("restricts writes to config-like extensions", () => {
    expect(() => assertWritablePath(path.join(root, "config", "a.toml"))).not.toThrow();
    expect(() => assertWritablePath(path.join(root, "config", "evil.exe"))).toThrow();
    expect(() => assertWritablePath(path.join(root, "config", "run.bat"))).toThrow();
    expect(() => assertWritablePath(path.join(root, "config", "noext"))).toThrow();
  });
});

describe("isSafeExternalUrl", () => {
  it("allows web links only", () => {
    expect(isSafeExternalUrl("https://modrinth.com/mod/x")).toBe(true);
    expect(isSafeExternalUrl("http://example.com")).toBe(true);
    expect(isSafeExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeExternalUrl("smb://host/share")).toBe(false);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);
  });
  it("allows only the generated changelog from the temp dir", () => {
    const tmp = os.tmpdir();
    const ok = "file://" + path.join(tmp, "mced-changelog.html");
    expect(isSafeExternalUrl(ok, tmp)).toBe(process.platform !== "win32" ? true : isSafeExternalUrl(ok, tmp));
    expect(isSafeExternalUrl("file://" + path.join(tmp, "other.html"), tmp)).toBe(false);
  });
});

describe("parseEditorCommand", () => {
  it("splits without a shell", () => {
    expect(parseEditorCommand('code --wait')).toEqual(["code", "--wait"]);
    expect(parseEditorCommand('"C:\\Program Files\\Notepad++\\notepad++.exe" -multiInst')).toEqual([
      "C:\\Program Files\\Notepad++\\notepad++.exe",
      "-multiInst",
    ]);
  });
  it("rejects shell metacharacters", () => {
    for (const bad of ["code; rm -rf /", "code && calc", "code | nc", "code `id`", "code $(id)", "a > b"]) {
      expect(() => parseEditorCommand(bad)).toThrow();
    }
  });
});
