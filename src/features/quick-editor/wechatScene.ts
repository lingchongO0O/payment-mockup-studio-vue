import type { CSSProperties } from "vue";
import { budgets, type DesignDocument } from "../../types/design";
import { wrapLines, type Measure } from "../editor/layout";
import type { QuickContent, GroupId } from "./model";
import type { QuickSceneRow, ResolvedQuickScene } from "./scene";
import { getDefinition } from "./definitions";

export interface WechatPart {
  style: CSSProperties;
  text?: string;
  fieldId?: string;
  icon?: string;
}

export function wechatScene(
  document: DesignDocument,
  c: QuickContent,
  measure: Measure,
  family: string,
): ResolvedQuickScene {
  const detail = c.style === "qr-detail",
    merchant = c.style === "merchant-payment";
  const parts: WechatPart[] = [],
    rows: QuickSceneRow[] = [];
  const ink = "#191919",
    blue = "#576b95",
    gray = "#737373",
    white = "#fff",
    bg = detail ? "#f5f5f5" : "#ededed";
  // 交易信息统一排版，列宽不同只影响换行。
  const x = detail ? 112 : 100,
    width = 1240 - 2 * x,
    serviceSize = detail ? 48 : 43,
    fs = 43,
    lh = 60,
    step = 86.5;
  const show = c.visibility,
    field = (key: string) => String(c.fields[key] ?? "");
  const box = (
    left: number,
    top: number,
    w: number,
    h: number,
    extra: CSSProperties = {},
  ): CSSProperties => ({
    position: "absolute",
    left: left + "px",
    top: top + "px",
    width: w + "px",
    height: h + "px",
    ...extra,
  });
  function rect(
    top: number,
    h: number,
    background = white,
    left = 0,
    w = 1240,
    radius = "0",
  ) {
    parts.push({
      style: box(left, top, w, h, { background, borderRadius: radius }),
    });
  }
  function icon(
    icon: string,
    left: number,
    top: number,
    size: number,
    color = ink,
  ) {
    parts.push({ icon, style: box(left, top, size, size, { color }) });
  }
  function text(
    value: string,
    left: number,
    center: number,
    w: number,
    size: number,
    align: CSSProperties["textAlign"] = "left",
    color = ink,
    weight = 400,
    fieldId?: string,
  ) {
    const line = Math.ceil(size * 1.36);
    const fontFamily = value === amount ? "Arial" : family;
    const lines = wrapLines(
      value,
      w,
      size,
      String(weight),
      measure,
      fontFamily,
    );
    parts.push({
      fieldId,
      text: lines.join("\n"),
      style: box(left, center - line / 2, w, lines.length * line, {
        whiteSpace: "pre",
        fontFamily,
        fontWeight: weight,
        fontSize: size + "px",
        lineHeight: line + "px",
        textAlign: align,
        color,
      }),
    });
    return (lines.length - 1) * line;
  }
  const rule = (top: number) => rect(top, 1.5, "#e5e5e5", x, width);
  let y = 0;
  function row(
    id: string,
    groupId: GroupId,
    label: string,
    value: string,
    color = ink,
  ) {
    const labelWidth = label && value ? (detail ? 304 : 269) : 0;
    const lines = (v: string, w: number) =>
      v ? wrapLines(v, w, fs, "400", measure, family) : [];
    const labelLines = lines(label, labelWidth || width),
      valueLines = lines(value, width - labelWidth);
    const height =
      step + (Math.max(1, labelLines.length, valueLines.length) - 1) * lh;
    const item: QuickSceneRow = {
      id,
      groupId,
      x,
      y,
      width,
      height,
      labelWidth,
      labelLines,
      valueLines,
      noteLines: [],
      fontSize: fs,
      lineHeight: lh,
      fontFamily: family,
      color,
      labelColor: gray,
      valueAlign: "left",
      background: "transparent",
      padding: 0,
    };
    y += height;
    return item;
  }
  function custom(group: GroupId) {
    for (const id of c.listOrder[group + ".custom"]) {
      const e = c.customEntries.find((e) => e.id === id);
      if (e?.visible && (e.label.trim() || e.value.trim()))
        rows.push(row(id, group, e.label, e.value));
    }
  }
  document.canvas.background = bg;
  const name = field("merchant.text"),
    title = merchant ? name : "扫二维码付款-给" + name;
  const amount = "−" + field("amount.text");
  // extra 记录头部文本换行占用的额外高度，y 从基本信息开始顺次累加。
  let extra = 0,
    top = 0;
  if (detail) {
    icon("back", 43, 183, 66);
    if (show.message) {
      const label = field("message.text");
      const more =
        (wrapLines(label, 138, 46, "500", measure, family).length - 1) * 63;
      rect(406, 112 + more, white, 954, 230, "56px");
      icon("chat", 992, 437, 50);
      text(label, 1052, 462, 138, 46, "left", ink, 500, "message.text");
      extra = more;
    }
    if (show.merchant)
      extra = Math.max(
        extra,
        text(
          name,
          show["merchant-icon"] ? 323 : 56,
          461,
          (show.message ? 922 : 1184) - (show["merchant-icon"] ? 323 : 56),
          68,
          "left",
          ink,
          600,
          "merchant.text",
        ),
      );
    top = 724 + extra;
    parts.unshift({
      style: box(0, 0, 1240, 690 + extra, { background: "#f2f2f2" }),
    });
    rect(658 + extra, 70, white, 0, 1240, "28px 28px 0 0");
    text("主页", 56, 742 + extra, 200, 52, "left", "#808080");
    icon("pay", 896, 713 + extra, 60, "#07c160");
    text("交易详情", 976, 742 + extra, 215, 51, "left", ink, 700);
    rect(816 + extra, 7, ink, 1031, 98, "4px");
    if (show.amount)
      extra += text(
        amount,
        50,
        1015 + extra,
        1140,
        98,
        "center",
        ink,
        600,
        "amount.text",
      );
    if (show.merchant)
      extra += text(
        title,
        60,
        1127 + extra,
        1120,
        48,
        "center",
        ink,
        400,
        "merchant.text",
      );
    y = 1190 + extra;
  } else {
    icon("close", 36, 187, 52, "#333");
    text("全部账单", 880, 211, 308, 52, "right");
    if (show.merchant)
      extra = text(
        title,
        60,
        583,
        1120,
        52,
        "center",
        ink,
        400,
        "merchant.text",
      );
    if (show.amount)
      extra += text(
        amount,
        50,
        737 + extra,
        1140,
        94,
        "center",
        ink,
        600,
        "amount.text",
      );
    y = 843 + extra;
  }
  custom("basic");
  const divider = y + (detail ? 78 : 105);
  rule(divider);
  y = divider + (detail ? 89 : 81);
  const def = getDefinition("wechat-details", c.style);
  const bills: QuickSceneRow[] = [];
  for (const id of c.listOrder["bill.items"]) {
    if (!show["bill." + id]) continue;
    const key = "bill." + id + ".value";
    const label = def.fields.find((f) => f.id === key)!.label;
    bills.push(
      row(
        id,
        "transaction",
        label,
        field(key),
        id === "method" && !detail ? blue : ink,
      ),
    );
  }
  custom("transaction");
  y = Math.ceil(y + (detail ? 113 : 100));

  parts.unshift({ style: box(0, top, 1240, y - top, { background: white }) });
  if (merchant && show.mini) {
    y += 28;
    const start = y;
    text("商家小程序", 100, y + 79, 380, 43);
    const mini = field("mini.text");
    const w = Math.max(
      1,
      Math.min(525, Math.ceil(measure(mini, 43, "400", family)) + 2),
    );
    icon("mini", 1080 - w - 70, y + 54, 50, "#6966fa");
    const delta = text(
      mini,
      1080 - w,
      y + 79,
      w,
      43,
      "right",
      gray,
      400,
      "mini.text",
    );
    icon("next", 1100, y + 56, 46, "#b2b2b2");
    y += 158 + delta;
    parts.unshift({
      style: box(0, start, 1240, y - start, { background: white }),
    });
  }
  const services = c.listOrder["services.items"].filter(
    (id) => show["services." + id],
  );
  if (services.length) {
    y += detail || merchant ? 28 : 53;
    const start = y;
    text(
      detail ? "交易服务" : "账单服务",
      x,
      y + (detail ? 90 : 79),
      width,
      serviceSize,
    );
    y += detail ? 182 : 159;
    rule(y);
    y += detail ? 107 : 96;
    for (let i = 0; i < services.length; i += 2) {
      let delta = 0;
      for (const [col, id] of services.slice(i, i + 2).entries()) {
        const left = col ? 652 : x;
        icon(id, left, y - (detail ? 29 : 25), detail ? 58 : 50, blue);
        const tx = left + (detail ? 86 : 76);
        delta = Math.max(
          delta,
          text(
            field("services." + id + ".value"),
            tx,
            y,
            detail ? 900 : 414,
            serviceSize,
            "left",
            blue,
            400,
            "services." + id + ".value",
          ),
        );
      }
      y += delta + 123;
    }
    y -= detail ? 19 : 32;
    parts.unshift({
      style: box(0, start, 1240, y - start, { background: white }),
    });
  }
  const last = y;
  custom("other");
  if (y > last)
    parts.unshift({
      style: box(0, last, 1240, y - last, { background: white }),
    });
  // 保留短账单的底部留白，长内容则把服务声明推到最后。
  const footerY = Math.max(detail ? 2652 : 2668, y + 104);
  const more = show.footer
    ? text(
        field("footer.text"),
        60,
        footerY,
        1120,
        detail ? 40 : 37,
        "center",
        "#aaa",
        400,
        "footer.text",
      )
    : 0;
  const height = Math.ceil(footerY + more + (detail ? 120 : 104));
  document.canvas.height = height;
  return {
    document,
    rows,
    measure,
    width: 1240,
    height,
    wechat: parts,
    presetRows: [{ nodeId: "bill", rows: bills, titleHeight: 0 }],
    diagnostics:
      height > budgets.edge || height * 1240 > budgets.pixels
        ? [
            {
              code: "resource-limit",
              entryIds: rows.map((r) => r.id),
              message: "动态长图超过输出预算，请减少内容",
            },
          ]
        : [],
  };
}
