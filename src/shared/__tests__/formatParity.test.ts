import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { CONFIG_EXTENSIONS } from "../configFormats";

/** The desktop app and the MCED-Remote agent must agree on which file types exist. */
describe("local vs remote-agent extension parity", () => {
  const java = fs.readFileSync(
    path.resolve(__dirname, "../../../mced-remote/src/main/java/com/mced/remote/security/PathSanitizer.java"),
    "utf8"
  );
  const block = java.match(/Set\.of\(([\s\S]*?)\);/)![1];
  const remote = new Set([...block.matchAll(/"([a-z0-9]+)"/g)].map((m) => "." + m[1]));

  it("every locally discoverable type can be read/written on a remote server", () => {
    const missing = CONFIG_EXTENSIONS.filter((e) => !remote.has(e));
    expect(missing).toEqual([]);
  });
  it("scans .txt, .xml, .snbt, .ini, .conf, .mcmeta and .hjson by default", () => {
    for (const e of [".txt", ".xml", ".snbt", ".ini", ".conf", ".mcmeta", ".hjson"]) {
      expect(CONFIG_EXTENSIONS).toContain(e);
    }
  });
});
