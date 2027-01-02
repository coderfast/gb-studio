const MCP_SERVER_FLAG_ARGS = [
  "--mcp-server-on",
  "mcp-server-on",
  "--mcp-server-off",
  "mcp-server-off",
] as const;

export type McpServerCliFlag = "on" | "off";

export const isMcpServerFlagArg = (arg: string): boolean =>
  (MCP_SERVER_FLAG_ARGS as readonly string[]).includes(arg);

export const stripMcpServerFlagArgs = (argv: readonly string[]): string[] =>
  argv.filter((arg) => !isMcpServerFlagArg(arg));

/** First recognized flag in argv wins ("on" and "off" aliases included). */
export const parseMcpServerFlag = (
  argv: readonly string[],
): McpServerCliFlag | undefined => {
  for (const arg of argv) {
    if (arg === "--mcp-server-on" || arg === "mcp-server-on") {
      return "on";
    }
    if (arg === "--mcp-server-off" || arg === "mcp-server-off") {
      return "off";
    }
  }
  return undefined;
};
