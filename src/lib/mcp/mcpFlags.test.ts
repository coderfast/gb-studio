import {
  isMcpServerFlagArg,
  parseMcpServerFlag,
  stripMcpServerFlagArgs,
} from "lib/mcp/mcpFlags";

describe("parseMcpServerFlag", () => {
  it("returns 'on' for --mcp-server-on", () => {
    expect(parseMcpServerFlag(["app", "--mcp-server-on"])).toBe("on");
  });

  it("returns 'on' for the bare alias mcp-server-on", () => {
    expect(parseMcpServerFlag(["app", "mcp-server-on"])).toBe("on");
  });

  it("returns 'off' for --mcp-server-off", () => {
    expect(parseMcpServerFlag(["app", "--mcp-server-off"])).toBe("off");
  });

  it("returns 'off' for the bare alias mcp-server-off", () => {
    expect(parseMcpServerFlag(["app", "mcp-server-off"])).toBe("off");
  });

  it("returns undefined when no flag is present", () => {
    expect(parseMcpServerFlag(["app", "project.gbsproj"])).toBeUndefined();
    expect(parseMcpServerFlag([])).toBeUndefined();
  });

  it("returns the first recognized flag when both appear", () => {
    expect(
      parseMcpServerFlag(["app", "--mcp-server-on", "--mcp-server-off"]),
    ).toBe("on");
    expect(
      parseMcpServerFlag(["app", "--mcp-server-off", "--mcp-server-on"]),
    ).toBe("off");
  });

  it("does not treat other dash args as flags", () => {
    expect(
      parseMcpServerFlag(["app", "--mcp", "--mcp-server"]),
    ).toBeUndefined();
  });
});

describe("isMcpServerFlagArg", () => {
  it("recognizes the four flag forms", () => {
    expect(isMcpServerFlagArg("--mcp-server-on")).toBe(true);
    expect(isMcpServerFlagArg("mcp-server-on")).toBe(true);
    expect(isMcpServerFlagArg("--mcp-server-off")).toBe(true);
    expect(isMcpServerFlagArg("mcp-server-off")).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isMcpServerFlagArg("--mcp")).toBe(false);
    expect(isMcpServerFlagArg("mcp-server")).toBe(false);
    expect(isMcpServerFlagArg("project.gbsproj")).toBe(false);
    expect(isMcpServerFlagArg("")).toBe(false);
  });
});

describe("stripMcpServerFlagArgs", () => {
  it("removes flags and keeps the rest, in order", () => {
    expect(
      stripMcpServerFlagArgs([
        "electron",
        "--mcp-server-on",
        "project.gbsproj",
        "mcp-server-off",
      ]),
    ).toEqual(["electron", "project.gbsproj"]);
  });

  it("returns the original argv when no flag is present", () => {
    expect(stripMcpServerFlagArgs(["electron", "."])).toEqual([
      "electron",
      ".",
    ]);
  });

  it("does not mutate the input", () => {
    const argv = ["electron", "--mcp-server-on"];
    stripMcpServerFlagArgs(argv);
    expect(argv).toEqual(["electron", "--mcp-server-on"]);
  });
});
