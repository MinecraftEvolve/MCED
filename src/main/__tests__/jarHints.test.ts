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

describe("JarScanner.extractConfigInfo", () => {
  it("collects bundled defaults and annotation ranges", async () => {
    const zip = new AdmZip();
    zip.addFile("net/test/ModConfig.class", Buffer.from("yv66vgAAAEEANQoAAgADBwAEDAAFAAYBABBqYXZhL2xhbmcvT2JqZWN0AQAGPGluaXQ+AQADKClWCQAIAAkHAAoMAAsADAEADG5ldC90ZXN0L0NmZwEACXN0YWNrU2l6ZQEAAUkJAAgADgwADwAQAQAKcG93ZXJMZXZlbAEAAUQJAAgAEgwAEwAUAQAFcGxhaW4BAAFaAQAZUnVudGltZVZpc2libGVBbm5vdGF0aW9ucwEAF0xuZXQvdGVzdC9DZmckUmFuZ2VJbnQ7AQADbWluAwAAAAEBAANtYXgDAAAAQAEAFkxuZXQvdGVzdC9DZmckQ29tbWVudDsBAAV2YWx1ZQEABVN0YWNrAQAEc2l6ZQEAGkxuZXQvdGVzdC9DZmckUmFuZ2VEb3VibGU7BsAEAAAAAAAABkAeAAAAAAAAAQATTG5ldC90ZXN0L0NmZyROYW1lOwEAC3Bvd2VyX2xldmVsAQAEQ29kZQEAC05lc3RNZW1iZXJzBwApAQARbmV0L3Rlc3QvQ2ZnJE5hbWUHACsBABRuZXQvdGVzdC9DZmckQ29tbWVudAcALQEAGG5ldC90ZXN0L0NmZyRSYW5nZURvdWJsZQcALwEAFW5ldC90ZXN0L0NmZyRSYW5nZUludAEADElubmVyQ2xhc3NlcwEABE5hbWUBAAdDb21tZW50AQALUmFuZ2VEb3VibGUBAAhSYW5nZUludAAhAAgAAgAAAAMAAQALAAwAAQAVAAAAHwACABYAAgAXSQAYABlJABoAGwABABxbAAJzAB1zAB4AAQAPABAAAQAVAAAAGQACAB8AAgAXRAAgABlEACIAJAABABxzACUAAQATABQAAAABAAEABQAGAAEAJgAAACEAAwABAAAAFSq3AAEqEAi1AAcqD7UADSoEtQARsQAAAAAAAgAnAAAACgAEACgAKgAsAC4AMAAAACIABAAoAAgAMSYIACoACAAyJggALAAIADMmCAAuAAgANCYI", "base64"));
    zip.addFile("config/mymod-common.toml", Buffer.from("size = 3\n"));
    zip.addFile("config/readme.exe", Buffer.from("x"));
    const jar = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mced-")), "m.jar");
    zip.writeZip(jar);
    const info = await new JarScanner().extractConfigInfo(jar, "mymod");
    expect(info.bundled).toEqual([{ relativePath: "mymod-common.toml", content: "size = 3\n" }]);
    expect(info.fields.stacksize).toMatchObject({ min: 1, max: 64, comment: "Stack size" });
    expect(info.fields.power_level ?? info.fields.powerlevel).toMatchObject({ min: -2.5, max: 7.5 });
  });
});
