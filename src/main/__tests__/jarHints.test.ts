import { describe, it, expect } from "vitest";
import AdmZip from "adm-zip";
import os from "os";
import path from "path";
import fs from "fs";
import { JarScanner } from "../jar-scanner";

describe("JarScanner.extractConfigHints", () => {
  it("reads labels and tooltips from the mod's lang file", async () => {
    const zip = new AdmZip();
    zip.addFile(
      "assets/mymod/lang/en_us.json",
      Buffer.from(JSON.stringify({ "mymod.configuration.maxPower": "Max Power", "mymod.configuration.maxPower.tooltip": "Upper limit" }))
    );
    const jar = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mced-")), "m.jar");
    zip.writeZip(jar);
    const hints = await new JarScanner().extractConfigHints(jar, "mymod");
    expect(hints.maxpower).toEqual({ label: "Max Power", tooltip: "Upper limit" });
    expect(await new JarScanner().extractConfigHints(jar, "absent")).toEqual({});
  });
});
