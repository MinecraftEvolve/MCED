import { ConfigFile } from "@/types/config.types";
import { configService } from "./ConfigService";

interface ModWithJar {
  modId: string;
  jarPath?: string;
  configFiles?: unknown[];
}

/**
 * Fill ranges, labels and bundled defaults from the mod jars into (copies of) every mod's config files.
 * The mods passed in are deep-copied, so the live store is never touched. Entries without a jar (Other Configs,
 * Server Files) are kept as they are.
 */
export async function enrichWithJarInfo<T extends ModWithJar>(
  mods: T[],
  onProgress?: (done: number, total: number) => void
): Promise<T[]> {
  const copies = JSON.parse(JSON.stringify(mods)) as T[]; // keeps Other Configs / Server Files; they simply have no jar
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < copies.length) {
      const mod = copies[next++];
      try {
        if (mod.jarPath && mod.configFiles?.length) {
          const info = await window.api.getConfigHints(mod.jarPath, mod.modId);
          if (info?.success) await configService.applyJarInfo(mod.configFiles as ConfigFile[], info);
        }
      } catch {
        /* jar info is best effort */
      }
      onProgress?.(++done, copies.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return copies;
}
