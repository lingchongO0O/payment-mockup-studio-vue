import { describe, expect, it } from "vitest";
import { createQuickDraft } from "../src/features/quick-editor/model";
import { compileQuickScene } from "../src/features/quick-editor/scene";
const ids = [
  "wechat-success",
  "wechat-success-night",
  "wechat-details",
  "alipay-success",
  "alipay-details",
] as const;
function add(
  d: ReturnType<typeof createQuickDraft>,
  groupId: "basic" | "transaction" | "other",
  label = "名称",
  value = "内容",
) {
  const id = `${groupId}-${d.content.customEntries.length}`;
  d.content.customEntries.push({ id, groupId, label, value, visible: true });
  d.content.listOrder[`${groupId}.custom`].push(id);
  return id;
}
describe("V2 template scenes", () => {
  it.each(ids)("keeps default %s exportable", (id) => {
    expect(compileQuickScene(createQuickDraft(id)).diagnostics).toEqual([]);
  });
  it.each(ids)(
    "compiles %s with fixed width and its three distinct content regions",
    (id) => {
      const d = createQuickDraft(id);
      for (const group of ["basic", "transaction", "other"] as const)
        add(d, group);
      const s = compileQuickScene(d);
      expect(s.width).toBe(
        ["alipay-details","wechat-details"].includes(id) ? 1240 : id === "alipay-success" ? 1170 : 1290,
      );
      expect(s.rows.map((r) => r.groupId)).toEqual([
        "basic",
        "transaction",
        "other",
      ]);
      expect(s.rows[1].y).toBeGreaterThanOrEqual(
        s.rows[0].y + s.rows[0].height,
      );
      expect(s.rows[2].y).toBeGreaterThanOrEqual(
        s.rows[1].y + s.rows[1].height,
      );
    },
  );
  it("does not render empty or hidden entries and follows the stable order", () => {
    const d = createQuickDraft("wechat-success-night");
    add(d, "basic", " ", "\n");
    const a = add(d, "basic", "单列", "");
    const b = add(d, "basic", "", "第二行\n第三行");
    const c = add(d, "basic", "隐藏", "保留");
    d.content.customEntries.find((e) => e.id === c)!.visible = false;
    d.content.listOrder["basic.custom"] = [b, a, c, "basic-0"];
    const s = compileQuickScene(d);
    expect(s.rows.map((r) => r.id)).toEqual([b, a]);
    expect(s.rows[0].valueLines).toEqual(["第二行", "第三行"]);
  });
  it("measures both columns, wraps long words and does not mutate the draft", () => {
    const d = createQuickDraft("wechat-success-night");
    add(d, "basic", "长标签".repeat(50), "W".repeat(400));
    const before = JSON.stringify(d),
      s = compileQuickScene(d);
    expect(s.rows[0].labelLines.length).toBeGreaterThan(1);
    expect(s.rows[0].valueLines.length).toBeGreaterThan(1);
    expect(s.rows[0].height).toBeGreaterThan(100);
    expect(JSON.stringify(d)).toBe(before);
  });
  it("grows Alipay details by visible content and restores height when hidden", () => {
    const d = createQuickDraft("alipay-details"),
      base = compileQuickScene(d);
    add(d, "basic", "补充", "内容\n".repeat(30));
    add(d, "transaction", "订单", "字".repeat(800));
    const s = compileQuickScene(d);
    expect(s.height).toBeGreaterThan(base.height + 1000);
    d.content.customEntries.forEach((e) => (e.visible = false));
    expect(compileQuickScene(d).height).toBe(base.height);
  });
  it.each(ids.filter((id) => id !== "alipay-details" && id !== "wechat-details"))(
    "locates fixed overflow in %s without changing its output size",
    (id) => {
      const d = createQuickDraft(id),
        entry = add(d, "transaction", "长文", "长内容\n".repeat(150));
      const s = compileQuickScene(d);
      expect(s.height).toBe(id === "alipay-success" ? 2532 : 2796);
      expect(
        s.diagnostics.some(
          (e) =>
            e.code === "overflow" &&
            e.groupId === "transaction" &&
            e.entryIds.includes(entry),
        ),
      ).toBe(true);
    },
  );
});
