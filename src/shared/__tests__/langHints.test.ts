import { describe, it, expect } from "vitest";
import { buildHints, pickLangEntry, parseLangFile } from "../langHints";

describe("langHints", () => {
  it("reads NeoForge configuration keys", () => {
    const h = buildHints("mymod", {
      "mymod.configuration.maxStackSize": "Max Stack Size",
      "mymod.configuration.maxStackSize.tooltip": "How big stacks get",
      "mymod.configuration.client.button": "Client",
      "othermod.configuration.maxStackSize": "nope",
    });
    expect(h.maxstacksize).toEqual({ label: "Max Stack Size", tooltip: "How big stacks get" });
    expect(h.button).toBeUndefined();
  });
  it("reads Cloth AutoConfig keys and strips color codes", () => {
    const h = buildHints("mymod", {
      "text.autoconfig.mymod.option.general.showHud": "§aShow HUD",
      "text.autoconfig.mymod.option.general.showHud.@Tooltip": "Draws the HUD",
    });
    expect(h.showhud).toEqual({ label: "Show HUD", tooltip: "Draws the HUD" });
  });
  it("reads YACL style .name/.desc", () => {
    const h = buildHints("mymod", { "yacl3.config.mymod:config.fov.name": "FOV", "yacl3.config.mymod:config.fov.desc": "Field of view" });
    expect(h.fov).toEqual({ label: "FOV", tooltip: "Field of view" });
  });
  it("picks lang entries and parses legacy/loose json", () => {
    expect(pickLangEntry(["assets/m/lang/de_de.json", "assets/m/lang/en_us.json"], "m")).toBe("assets/m/lang/en_us.json");
    expect(pickLangEntry(["assets/m/lang/en_US.lang"], "m")).toBe("assets/m/lang/en_US.lang");
    expect(parseLangFile("a.b=Hello\n#c\n", "x.lang")).toEqual({ "a.b": "Hello" });
    expect(parseLangFile('{"a":"b", // c\n "d":"e",}', "x.json")).toEqual({ a: "b", d: "e" });
  });
});
