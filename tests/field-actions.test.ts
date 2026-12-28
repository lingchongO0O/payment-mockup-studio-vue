import { expect, it } from "vitest";
import {
  clockValue,
  restorePanel,
} from "../src/features/quick-editor/fieldActions";
import {
  createQuickDraft,
  validateQuickDraft,
  switchWechatStyle,
  styles,
} from "../src/features/quick-editor/model";
import {
  getDefinition,
  definitions,
} from "../src/features/quick-editor/definitions";
import {
  applyQuickCommand,
  QuickHistory,
} from "../src/features/quick-editor/commands";
it("时间增减跨日，保留日期格式和秒", () => {
  expect(clockValue("00:00", true, -1)).toBe("23:59");
  expect(clockValue("2024年02月28日 23:59:45", false, 1)).toBe(
    "2024年02月29日 00:00:45",
  );
  expect(clockValue("2026-01-01 00:00", false, -1)).toBe("2025-12-31 23:59");
  expect(clockValue("08:00", true, undefined, new Date(2026, 1, 1, 7, 3))).toBe(
    "07:03",
  );
});
it("全部模板和微信样式恢复分组后仍符合草稿结构", () => {
  for (const { id } of definitions) {
    const d = createQuickDraft(id);
    for (const style of id === "wechat-details" ? styles : [undefined]) {
      if (style) d.content = switchWechatStyle(d.content, style);
      for (const group of [
        "basic",
        "transaction",
        "other",
        "statusbar",
      ] as const) {
        const content = restorePanel(
          d.content,
          getDefinition(id, style),
          group,
        );
        validateQuickDraft({ ...d, content });
        expect(content).toEqual(d.content);
      }
    }
  }
});
it("恢复预置值保留自定义项及其他分组，支持单步撤销重做", () => {
  const d = createQuickDraft("wechat-success");
  const c = applyQuickCommand(
    d.content,
    { type: "add", groupId: "basic" },
    d.templateId,
  );
  c.fields["amount.text"] = "123.45";
  c.fields["statusbar.time"] = "13:40";
  const history = new QuickHistory(c);
  const restored = restorePanel(c, getDefinition(d.templateId), "basic");
  expect(restored.fields["amount.text"]).toBe(d.content.fields["amount.text"]);
  expect(restored.fields["statusbar.time"]).toBe("13:40");
  expect(restored.customEntries).toEqual(c.customEntries);
  history.commit(restored);
  expect(history.undo()).toEqual(c);
  expect(history.redo()).toEqual(restored);
});
