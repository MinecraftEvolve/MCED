import { ipcMain, app, safeStorage } from "electron";
import path from "path";
import { promises as fs } from "fs";
import { RemoteConfigService } from "../services/RemoteConfigService";
import { RemoteConnection } from "../../shared/types/remote.types";
import { MCEDMcpServer } from "../mcp-server";
import { assertPathAllowed } from "../security";

/** Remote (MCED-Remote agent) connections and the local MCP server. */
export function registerRemoteHandlers(): void {
// ─── Remote Config (MCED-Remote) ─────────────────────────────────────────────

const REMOTE_CONNECTIONS_FILE = path.join(app.getPath("userData"), "remote-connections.json");
let activeRemoteService: RemoteConfigService | null = null;
let activeRemoteConnectionId: string | null = null;

async function loadStoredConnections(): Promise<RemoteConnection[]> {
  try {
    const raw = await fs.readFile(REMOTE_CONNECTIONS_FILE, "utf-8");
    const data = JSON.parse(raw) as Array<RemoteConnection & { apiKeyEncrypted?: string }>;
    return data.map((c) => {
      let apiKey = c.apiKey || "";
      if (c.apiKeyEncrypted && safeStorage.isEncryptionAvailable()) {
        try {
          apiKey = safeStorage.decryptString(Buffer.from(c.apiKeyEncrypted, "base64"));
        } catch {}
      }
      const { apiKeyEncrypted: _, ...rest } = c;
      return { ...rest, apiKey };
    });
  } catch {
    return [];
  }
}

async function storeConnections(connections: RemoteConnection[]): Promise<void> {
  const data = connections.map((c) => {
    if (safeStorage.isEncryptionAvailable()) {
      const { apiKey, ...rest } = c;
      return { ...rest, apiKey: "", apiKeyEncrypted: safeStorage.encryptString(apiKey).toString("base64") };
    }
    return c;
  });
  await fs.writeFile(REMOTE_CONNECTIONS_FILE, JSON.stringify(data, null, 2), "utf-8");
}

ipcMain.handle("remote:getSavedConnections", async () => {
  const conns = await loadStoredConnections();
  return conns.map(({ apiKey: _, ...rest }) => ({ ...rest, apiKey: "" }));
});

ipcMain.handle("remote:saveConnection", async (_event, connection: RemoteConnection) => {
  const connections = await loadStoredConnections();
  const idx = connections.findIndex((c) => c.id === connection.id);
  if (idx >= 0) {
    connections[idx] = { ...connections[idx], ...connection };
  } else {
    connections.push(connection);
  }
  await storeConnections(connections);
});

ipcMain.handle("remote:deleteConnection", async (_event, id: string) => {
  const connections = await loadStoredConnections();
  await storeConnections(connections.filter((c) => c.id !== id));
  if (activeRemoteConnectionId === id) {
    activeRemoteService = null;
    activeRemoteConnectionId = null;
  }
});

ipcMain.handle("remote:testConnection", async (_event, connection: RemoteConnection) => {
  const svc = new RemoteConfigService(connection);
  return svc.testConnection(connection);
});

ipcMain.handle("remote:connect", async (_event, connectionId: string) => {
  const connections = await loadStoredConnections();
  const conn = connections.find((c) => c.id === connectionId);
  if (!conn) throw new Error(`Connection ${connectionId} not found`);
  const svc = new RemoteConfigService(conn);
  await svc.getStatus();
  activeRemoteService = svc;
  activeRemoteConnectionId = connectionId;
  // persist lastConnected
  conn.lastConnected = Date.now();
  await storeConnections(connections);
});

ipcMain.handle("remote:disconnect", async () => {
  activeRemoteService = null;
  activeRemoteConnectionId = null;
});

ipcMain.handle("remote:getActiveConnectionId", () => activeRemoteConnectionId);

ipcMain.handle("remote:getInfo", async () => {
  if (!activeRemoteService) throw new Error("Not connected");
  return activeRemoteService.getInfo();
});

ipcMain.handle("remote:listFiles", async (_event, filePath?: string, recursive?: boolean) => {
  if (!activeRemoteService) throw new Error("Not connected");
  return activeRemoteService.listFiles(filePath, recursive ?? false);
});

ipcMain.handle("remote:readFile", async (_event, filePath: string) => {
  if (!activeRemoteService) throw new Error("Not connected");
  return activeRemoteService.readFile(filePath);
});

ipcMain.handle("remote:writeFile", async (_event, filePath: string, content: string) => {
  if (!activeRemoteService) throw new Error("Not connected");
  return activeRemoteService.writeFile(filePath, content);
});

ipcMain.handle("remote:deleteFile", async (_event, filePath: string) => {
  if (!activeRemoteService) throw new Error("Not connected");
  return activeRemoteService.deleteFile(filePath);
});

ipcMain.handle("remote:uploadFile", async (_event, localPath: string, remotePath: string) => {
  if (!activeRemoteService) throw new Error("Not connected");
  assertPathAllowed(localPath);
  const content = await fs.readFile(localPath, "utf-8");
  return activeRemoteService.writeFile(remotePath, content);
});

// ─── MCP Server ───────────────────────────────────────────────────────────
let mcpServer: MCEDMcpServer | null = null;
let cachedInstanceData: any = null;
let cachedMods: any[] = [];
/** Prevents concurrent mcp:start calls from racing each other. */
let mcpStartLock: Promise<unknown> = Promise.resolve();

ipcMain.handle("mced:setInstanceData", (_event, data: any) => {
  cachedInstanceData = data?.instance ?? null;
  cachedMods = data?.mods ?? [];
});

ipcMain.handle("mcp:start", async (_event, port: number) => {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid port ${port}: must be an integer between 1024 and 65535`);
  }

  // Serialize starts so concurrent IPC calls don't race each other
  let resolve!: () => void;
  const thisLock = new Promise<void>((r) => { resolve = r; });
  const prev = mcpStartLock;
  mcpStartLock = thisLock;

  try {
    await prev; // wait for any in-flight start to finish

    // Stop whatever is running
    if (mcpServer) {
      mcpServer.stop();
      mcpServer = null;
    }
    mcpServer = new MCEDMcpServer(port);
    mcpServer.getInstanceData = () => cachedInstanceData;
    mcpServer.getMods = () => cachedMods;
    mcpServer.isRemoteConnected = () => !!activeRemoteService;
    mcpServer.listRemoteFiles = (path) =>
      activeRemoteService ? activeRemoteService.listFiles(path, false) : Promise.resolve([]);
    mcpServer.readRemoteFile = (path) => {
      if (!activeRemoteService) throw new Error("Not connected");
      return activeRemoteService.readFile(path);
    };
    mcpServer.writeRemoteFile = (path, content) => {
      if (!activeRemoteService) throw new Error("Not connected");
      return activeRemoteService.writeFile(path, content);
    };
    await mcpServer.start();
    return { port: mcpServer.getPort() };
  } finally {
    resolve();
  }
});

ipcMain.handle("mcp:stop", () => {
  mcpServer?.stop();
  mcpServer = null;
});

ipcMain.handle("mcp:getStatus", () => ({
  running: mcpServer?.isRunning() ?? false,
  port: mcpServer?.getPort() ?? null,
  token: mcpServer?.token ?? null,
}));
}
