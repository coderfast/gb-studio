import net from "net";
import {
  _setLayerLoaderForTests,
  isMcpLinkRunning,
  startMcpLink,
  stopMcpLink,
} from "./mcpLink";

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

const makeFakeLayer = () => {
  const state = { stopped: 0, lastPort: 0 };
  const layer = {
    startServer: jest.fn(async ({ port }: { port: number }) => {
      state.lastPort = port;
      return { port, inProcess: true, corePath: "test://core" };
    }),
    stopServer: jest.fn(async () => {
      state.stopped += 1;
      return { ok: true, stopped: true };
    }),
  };
  return { layer, state };
};

// Fase 2 (in-process): el call site importa la capa \AI\src_mcp_api_calls con
// import() real, que el runtime de jest no permite sin --experimental-vm-modules —
// por eso aquí se inyecta un layer doble para la orquestación, y la cobertura HTTP
// real del servidor vive en protocoltest (stdio+HTTP) + el e2e headless in-process.
describe("mcpLink (Fase 2 in-process)", () => {
  afterEach(async () => {
    await stopMcpLink();
    _setLayerLoaderForTests(null);
    delete process.env.GBS_MCP_PORT;
    delete process.env.GBS_MCP_SERVER;
  });

  test("starts through the layer with the resolved port and stops", async () => {
    const port = await getFreePort();
    process.env.GBS_MCP_PORT = String(port);
    const { layer, state } = makeFakeLayer();
    _setLayerLoaderForTests(async () => layer);

    const started = await startMcpLink();
    expect(started.port).toBe(port);
    expect(state.lastPort).toBe(port);
    expect(isMcpLinkRunning()).toBe(true);

    await stopMcpLink();
    expect(isMcpLinkRunning()).toBe(false);
    expect(state.stopped).toBe(1);
  });

  test("rejects when the server is already running", async () => {
    process.env.GBS_MCP_PORT = String(await getFreePort());
    const { layer } = makeFakeLayer();
    _setLayerLoaderForTests(async () => layer);
    await startMcpLink();
    await expect(startMcpLink()).rejects.toThrow("ya está en marcha");
  });

  test("rejects when GBS_MCP_SERVER points to a missing script", async () => {
    process.env.GBS_MCP_SERVER = "Z:\\does\\not\\exist\\server.mjs";
    const { layer } = makeFakeLayer();
    _setLayerLoaderForTests(async () => layer);
    await expect(startMcpLink()).rejects.toThrow("GBS_MCP_SERVER no existe");
    expect(layer.startServer).not.toHaveBeenCalled();
  });

  test("rejects when GBS_MCP_PORT is invalid", async () => {
    process.env.GBS_MCP_PORT = "0";
    const { layer } = makeFakeLayer();
    _setLayerLoaderForTests(async () => layer);
    await expect(startMcpLink()).rejects.toThrow("GBS_MCP_PORT inválida");
    expect(layer.startServer).not.toHaveBeenCalled();
  });

  test("stop is idempotent when never started", async () => {
    await expect(stopMcpLink()).resolves.toBeUndefined();
    expect(isMcpLinkRunning()).toBe(false);
  });
});
