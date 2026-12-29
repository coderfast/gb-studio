import net from "net";
import { isMcpLinkRunning, startMcpLink, stopMcpLink } from "./mcpLink";

const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

type RpcResult = {
  result?: {
    serverInfo?: { name?: string };
    tools?: unknown[];
  };
  error?: { code?: number };
};

const rpc = async (
  port: number,
  body: unknown,
): Promise<{ status: number; json: RpcResult | null }> => {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", connection: "close" },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    json: res.status === 202 ? null : ((await res.json()) as RpcResult),
  };
};

describe("mcpLink", () => {
  afterEach(async () => {
    await stopMcpLink();
    delete process.env.GBS_MCP_PORT;
    delete process.env.GBS_MCP_SERVER;
  });

  test("starts the linked gbs-mcp server over HTTP and stops it", async () => {
    process.env.GBS_MCP_PORT = String(await getFreePort());

    const { port } = await startMcpLink();
    expect(isMcpLinkRunning()).toBe(true);

    const init = await rpc(port, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "test", version: "0" },
      },
    });
    expect(init.status).toBe(200);
    expect(init.json?.result?.serverInfo?.name).toBe("gbs-mcp");

    const list = await rpc(port, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    expect(list.status).toBe(200);
    expect((list.json?.result?.tools ?? []).length).toBeGreaterThanOrEqual(26);

    await stopMcpLink();
    expect(isMcpLinkRunning()).toBe(false);
    await expect(
      rpc(port, { jsonrpc: "2.0", id: 3, method: "ping" }),
    ).rejects.toThrow();
  }, 15000);

  test("rejects when the server is already running", async () => {
    process.env.GBS_MCP_PORT = String(await getFreePort());
    await startMcpLink();
    await expect(startMcpLink()).rejects.toThrow("ya está en marcha");
  }, 15000);

  test("rejects when GBS_MCP_SERVER points to a missing script", async () => {
    process.env.GBS_MCP_SERVER = "Z:\\does\\not\\exist\\server.mjs";
    await expect(startMcpLink()).rejects.toThrow("GBS_MCP_SERVER no existe");
  });

  test("rejects when GBS_MCP_PORT is invalid", async () => {
    process.env.GBS_MCP_PORT = "0";
    await expect(startMcpLink()).rejects.toThrow("GBS_MCP_PORT inválida");
  });
});
