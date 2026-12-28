import { describe, expect, it } from "vitest";
import {
  createQuickDraft,
  validateQuickDraft,
} from "../src/features/quick-editor/model";
import {
  definitions,
  compileDocument,
} from "../src/features/quick-editor/definitions";
import {
  applyQuickCommand,
  QuickHistory,
} from "../src/features/quick-editor/commands";
describe("V2 content boundary", () => {
  it("registers five independent defaults and all three lists", () => {
    expect(definitions).toHaveLength(5);
    for (const d of definitions) {
      const a = createQuickDraft(d.id),
        b = createQuickDraft(d.id);
      expect(validateQuickDraft(a)).toEqual(a);
      expect(Object.keys(a.content.listOrder)).toEqual(
        expect.arrayContaining([
          "basic.custom",
          "transaction.custom",
          "other.custom",
        ]),
      );
      expect(compileDocument(a).canvas.width).toBe(d.size.width);
      a.content.customEntries.push({
        id: "test",
        groupId: "basic",
        label: "x",
        value: "y",
        visible: true,
      });
      expect(b.content.customEntries).toHaveLength(0);
    }
  });
  it("rejects unknown fields, versions, geometry and invalid orders", () => {
    for (const change of [
      (d: any) => (d.layoutVersion = 9),
      (d: any) => (d.content.fields.x = "bad"),
      (d: any) => (d.x = 1),
      (d: any) => (d.content.listOrder["basic.custom"] = ["absent"]),
    ]) {
      const d = createQuickDraft("wechat-success-night");
      change(d);
      expect(() => validateQuickDraft(d)).toThrow();
    }
  });
  it("keeps stable identity through add edit hide sort delete undo and redo", () => {
    const h = new QuickHistory(createQuickDraft("wechat-success-night").content);
    h.commit(
      applyQuickCommand(
        h.present,
        { type: "add", groupId: "basic", id: "first" },
        "wechat-success-night",
      ),
    );
    h.commit(
      applyQuickCommand(
        h.present,
        {
          type: "entry",
          id: "first",
          patch: { label: "<script>", value: "一\n二", visible: false },
        },
        "wechat-success-night",
      ),
    );
    h.commit(
      applyQuickCommand(h.present, { type: "remove", id: "first" }, "wechat-success-night"),
    );
    h.undo();
    expect(h.present.customEntries[0]).toMatchObject({
      id: "first",
      value: "一\n二",
      visible: false,
    });
    h.redo();
    expect(h.present.customEntries).toHaveLength(0);
    expect(() =>
      applyQuickCommand(
        h.present,
        { type: "move", listId: "basic.custom", id: "foreign", index: 0 },
        "wechat-success-night",
      ),
    ).toThrow();
  });
});
