import { describe, expect, it } from "vitest";
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  findSlashQuery,
} from "../../../../../src/features/editor/slash/slash-commands";

describe("slash commands", () => {
  it("detects `/` at the start of a block or right after whitespace", () => {
    expect(findSlashQuery("/")).toEqual({ query: "", length: 1 });
    expect(findSlashQuery("/tar")).toEqual({ query: "tar", length: 4 });
    expect(findSlashQuery("hola /graf")).toEqual({ query: "graf", length: 5 });
    expect(findSlashQuery("/lista de tareas")).toEqual({
      query: "lista de tareas",
      length: 16,
    });
  });

  it("ignores slashes inside URLs, dates, paths, or when followed immediately by space", () => {
    expect(findSlashQuery("https://example.com")).toBeNull();
    expect(findSlashQuery("12/05/2026")).toBeNull();
    expect(findSlashQuery("carpeta/archivo")).toBeNull();
    expect(findSlashQuery("/ texto")).toBeNull();
    expect(findSlashQuery("sin barra")).toBeNull();
    expect(findSlashQuery(`/${"a".repeat(41)}`)).toBeNull();
  });

  it("filters commands accent-insensitively and prioritizes title matches", () => {
    expect(filterSlashCommands("")).toHaveLength(SLASH_COMMANDS.length);
    expect(filterSlashCommands("grafica")[0]?.id).toBe("chart");
    expect(filterSlashCommands("tabla")[0]?.id).toBe("table");
    expect(filterSlashCommands("título 2")[0]?.id).toBe("heading2");
    expect(filterSlashCommands("h1")[0]?.id).toBe("heading1");
    expect(filterSlashCommands("todo").map((item) => item.id)).toContain(
      "taskList",
    );
    expect(filterSlashCommands("excel").map((item) => item.id)).toContain(
      "spreadsheet",
    );
    expect(filterSlashCommands("zzzzzz")).toEqual([]);
  });
});
