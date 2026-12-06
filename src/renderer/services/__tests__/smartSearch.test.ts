import { describe, it, expect } from "vitest";
import { SmartSearchService } from "../SmartSearchService";
import { consumeGoto, requestGoto } from "../gotoSetting";

const cfg = (name: string, settings: any[]) => ({ name, path: "/x/" + name, filename: name, format: "toml", content: "", settings });
const mods: any[] = [
  { modId: "create", name: "Create" },
  { modId: "sodium", name: "Sodium" },
];
const svc = new SmartSearchService();
svc.indexConfigs(
  mods,
  new Map<string, any>([
    ["create", [cfg("create-common.toml", [{ key: "stress.maxSpeed", value: 256, type: "integer", description: "Top rotation speed" }])]],
    ["sodium", [cfg("sodium-options.json", [{ key: "quality.renderDistance", value: 12, type: "integer" }])]],
  ])
);

describe("global search", () => {
  it("finds settings by name, description and mod", () => {
    expect(svc.search("render distance")[0].item.setting.key).toBe("quality.renderDistance");
    expect(svc.search("rotation")[0].item.modId).toBe("create");
    expect(svc.search("mod:sodium")).toHaveLength(1);
    expect(svc.getIndexedCount()).toBe(2);
  });
});

describe("goto hand-off", () => {
  it("is consumed once and only by the right mod", () => {
    requestGoto({ modId: "create", configName: "a", key: "k" });
    expect(consumeGoto("sodium")).toBeNull();
    expect(consumeGoto("create")?.key).toBe("k");
    expect(consumeGoto("create")).toBeNull();
  });
});
