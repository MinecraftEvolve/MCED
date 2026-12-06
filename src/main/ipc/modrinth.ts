import { ipcMain } from "electron";

export function registerModrinthHandlers(): void {
interface ModrinthSearchResult {
  hits: Array<{
    project_id: string;
    slug: string;
    title: string;
    description: string;
    icon_url?: string;
    downloads: number;
    follows: number;
    categories?: string[];
    versions?: string[];
    date_created: string;
    date_modified: string;
    license?: { name: string };
  }>;
}

interface ModrinthProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon_url?: string;
  downloads: number;
  followers: number;
  categories?: string[];
  versions?: string[];
  published: string;
  updated: string;
  license?: { name: string };
  source_url?: string;
  wiki_url?: string;
  issues_url?: string;
  discord_url?: string;
}

ipcMain.handle("modrinth:search", async (_event, query: string) => {
  try {
    const response = await fetch(
      `https://api.modrinth.com/v2/search?query=${encodeURIComponent(query)}&limit=1`
    );
    if (!response.ok) {
      return { success: false, error: `Search failed: ${response.status}` };
    }
    const data = (await response.json()) as ModrinthSearchResult;
    if (data.hits && data.hits.length > 0) {
      return { success: true, mod: data.hits[0] };
    }
    return { success: false, error: "No results" };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle("modrinth:getProject", async (_event, idOrSlug: string) => {
  try {
    const response = await fetch(`https://api.modrinth.com/v2/project/${idOrSlug}`);
    if (!response.ok) {
      return { success: false, error: `Project not found: ${response.status}` };
    }
    const data = (await response.json()) as ModrinthProject;
    // Return only serializable data
    return { success: true, project: JSON.parse(JSON.stringify(data)) };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return { success: false, error: errorMessage };
  }
});
}
