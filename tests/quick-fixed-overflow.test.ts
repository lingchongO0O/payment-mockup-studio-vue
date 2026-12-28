import { it, expect } from "vitest";
import { createQuickDraft } from "../src/features/quick-editor/model";
import { compileQuickScene } from "../src/features/quick-editor/scene";
it.each([
  ["wechat-success", "amount.currency"],
  ["wechat-success-night", "amount.currency"],
  ["alipay-details", "navigation.trailing"],
])("blocks fixed extra text overflow %s %s", (id, key) => {
  const d = createQuickDraft(id as "wechat-success");
  d.content.fields[key] = "超长".repeat(400);
  expect(compileQuickScene(d).diagnostics.length).toBeGreaterThan(0);
});
