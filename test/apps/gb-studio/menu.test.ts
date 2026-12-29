jest.mock("electron", () => ({
  app: { name: "GB Studio" },
  Menu: {
    buildFromTemplate: jest.fn((template: unknown) => ({
      template,
      getMenuItemById: jest.fn(),
    })),
    setApplicationMenu: jest.fn(),
  },
  MenuItem: class MenuItem {},
  shell: { openExternal: jest.fn() },
}));
jest.mock("about-window", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("lib/helpers/appSettings", () => ({
  settingsGetAll: jest.fn().mockResolvedValue({}),
}));
jest.mock("lib/themes/themeManager", () => ({ ThemeManager: class {} }));
jest.mock("lib/lang/l10nManager", () => ({ L10nManager: class {} }));

import { Menu } from "electron";
import menu from "../../../src/apps/gb-studio/menu";

type TemplateItem = {
  label?: string;
  id?: string;
  type?: string;
  checked?: boolean;
  click?: () => void;
  submenu?: TemplateItem[];
};

const buildTemplate = async (
  mcpServerRunning: boolean,
): Promise<TemplateItem[]> => {
  (Menu.buildFromTemplate as jest.Mock).mockClear();
  await menu.buildMenu({
    themeManager: { getPluginThemes: () => [] } as never,
    l10nManager: {
      getPluginL10Ns: () => [],
      getSystemL10Ns: () => [],
    } as never,
    mcpServerRunning,
  });
  const calls = (Menu.buildFromTemplate as jest.Mock).mock.calls;
  return calls[calls.length - 1][0] as TemplateItem[];
};

const findAiMcp = (template: TemplateItem[]): TemplateItem => {
  const item = template.find((entry) => entry.label === "AI-MCP");
  if (!item) {
    throw new Error("AI-MCP menu entry not found");
  }
  return item;
};

describe("AI-MCP native menu", () => {
  test("shows mcp-server on/off checkboxes reflecting the server state", async () => {
    const stopped = findAiMcp(await buildTemplate(false));
    expect(stopped.submenu).toHaveLength(2);
    expect(stopped.submenu?.[0]).toMatchObject({
      id: "mcpServerOn",
      label: "mcp-server on",
      type: "checkbox",
      checked: false,
    });
    expect(stopped.submenu?.[1]).toMatchObject({
      id: "mcpServerOff",
      label: "mcp-server off",
      type: "checkbox",
      checked: true,
    });

    const running = findAiMcp(await buildTemplate(true));
    expect(running.submenu?.[0]).toMatchObject({
      id: "mcpServerOn",
      checked: true,
    });
    expect(running.submenu?.[1]).toMatchObject({
      id: "mcpServerOff",
      checked: false,
    });
  });

  test("is positioned between the Plugins and View menus", async () => {
    const template = await buildTemplate(false);
    const labels = template.map((entry) => entry.label);
    const aiMcpIndex = labels.indexOf("AI-MCP");
    expect(aiMcpIndex).toBeGreaterThan(labels.indexOf("MENU_PLUGINS"));
    expect(aiMcpIndex).toBeLessThan(labels.indexOf("MENU_VIEW"));
  });

  test("clicking the options notifies mcpServerOn/mcpServerOff listeners", async () => {
    const template = await buildTemplate(false);
    const onSpy = jest.fn();
    const offSpy = jest.fn();
    menu.on("mcpServerOn", onSpy);
    menu.on("mcpServerOff", offSpy);
    try {
      findAiMcp(template).submenu?.[0]?.click?.();
      findAiMcp(template).submenu?.[1]?.click?.();
      expect(onSpy).toHaveBeenCalledTimes(1);
      expect(offSpy).toHaveBeenCalledTimes(1);
      expect(onSpy).toHaveBeenCalledWith(undefined);
      expect(offSpy).toHaveBeenCalledWith(undefined);
    } finally {
      menu.off("mcpServerOn", onSpy);
      menu.off("mcpServerOff", offSpy);
    }
  });

  test("both options are checkboxes with stable ids", async () => {
    const stopped = findAiMcp(await buildTemplate(false));
    expect(stopped.submenu?.every((item) => item.type === "checkbox")).toBe(
      true,
    );
    const ids = stopped.submenu?.map((item) => item.id);
    expect(ids).toEqual(["mcpServerOn", "mcpServerOff"]);
  });
});
