import type { DesignDocument, DesignNode, Item } from "../../types/design";

/**
 * 布局与文本测量工具（V1 编写，V2 场景编译复用）。
 * Measure 用于测量一段文本在指定字号/字重/字体下的像素宽度，
 * wrapLines 据此做逐字符换行，从而在渲染前就能算出真实行数与高度。
 */
export type Measure = (
  text: string,
  fontSize: number,
  weight: string,
  family?: string,
) => number;
/** 无 DOM 环境下的近似测量：中文/全角按 1 个字宽、其他字符按 0.55 估算。 */
export const approximateMeasure: Measure = (text, size) =>
  [...text].reduce(
    (w, char) => w + size * (/[^\x00-\xff]/.test(char) ? 1 : 0.55),
    0,
  );
/** 按测量结果逐字符折行，保留原文中的换行符（按段处理）。 */
export function wrapLines(
  text: string,
  width: number,
  size: number,
  weight: string,
  measure: Measure,
  family?: string,
): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const char of paragraph) {
      if (line && measure(line + char, size, weight, family) > width) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
    lines.push(line);
    return lines;
  });
}
/** 测量账单组件每一行的高度与换行结果（V2 用它处理奖励/充值/条码等特殊行）。 */
export function billRows(n: DesignNode, measure: Measure = approximateMeasure) {
  const props = n.props,
    fs = props.fontSize,
    lineHeight = fs * props.lineHeight;
  const items = props.items as Item[];
  let y = 0;
  return items
    .filter(
      (i) =>
        i.visible &&
        (!i.scenarios ||
          i.scenarios.includes(props.scenario as "payment" | "recharge")),
    )
    .map((item) => {
      const lines = wrapLines(
        item.value,
        Math.max(1, n.width - Number(props.labelWidth) - props.padding * 2),
        fs,
        props.fontWeight,
        measure,
        props.fontFamily,
      );
      const noteLines = item.note
        ? wrapLines(
            item.note,
            Math.max(1, n.width - Number(props.labelWidth) - props.padding * 2),
            props.presentation === "wechat" ? fs : fs * 0.9,
            "400",
            measure,
            props.fontFamily,
          )
        : [];
      let height = Math.max(
        Number(props.rowHeight),
        (lines.length + noteLines.length) * lineHeight + 40,
      );
      if (props.presentation === "wechat")
        height = Math.max(
          (lines.length + noteLines.length) * lineHeight,
          Number(props.rowHeight) +
            Math.max(0, lines.length + noteLines.length - 1) * lineHeight,
        );
      if (item.kind === "recharge") height = 445;
      if (item.kind === "reward") height = 125;
      if (item.kind === "barcode") height = 300;
      const row = { item, y, lines, noteLines, height };
      y += height;
      return row;
    });
}
export function resolveLayout(
  document: DesignDocument,
  measure: Measure = approximateMeasure,
): DesignDocument {
  const d = structuredClone(document);
  for (const n of d.components.filter((n) => n.type === "Text")) {
    const amount = d.components.find(
      (source) =>
        source.id === n.props.amountSourceId && source.type === "Amount",
    );
    if (amount) {
      const value = Number(amount.props.text);
      n.props.text = Number.isFinite(value)
        ? value.toFixed(2)
        : String(amount.props.text);
    }
    const visibility = d.components.find(
      (source) =>
        source.id === n.props.visibilitySourceId && source.type === "Image",
    );
    if (visibility) n.visible = visibility.visible;
  }
  if (d.layout.type === "absolute") return d;
  if (d.layout.type === "alipay-success") {
    const amount = d.components.find((n) => n.type === "Amount"),
      info = d.components.find((n) => n.layoutRole === "payment-info");
    if (amount && info) {
      const enabled = !!amount.props.deductionEnabled;
      info.y = enabled ? 575 : 630;
      info.props.rowHeight = enabled ? 65 : 75;
      info.height = enabled ? 200 : 170;
      for (const item of info.props.items as Item[]) {
        if (item.kind === "deduction") {
          item.visible = enabled;
          item.value = `- ¥ ${Number(amount.props.deductionAmount).toFixed(2)}`;
        }
        if (item.kind === "payee")
          item.value = `¥ ${Number.isFinite(Number(amount.props.text)) ? Number(amount.props.text).toFixed(2) : amount.props.text}`;
      }
    }
  }
  let bottom = d.layout.type === "alipay-details" ? 1012 : 1025;
  for (const n of d.components.filter((n) => n.layoutRole === "bill")) {
    n.y = bottom;
    n.height = n.visible
      ? billRows(n, measure).reduce((h, row) => h + row.height, 0) +
        n.props.padding * 2 +
        (d.layout.type === "alipay-details" ? 23 : 0)
      : 0;
    bottom = n.y + n.height;
  }
  for (const role of ["management", "services", "note"] as const) {
    const n = d.components.find((n) => n.layoutRole === role);
    if (!n) continue;
    if (!n.visible) {
      n.y = bottom;
      n.height = 0;
      continue;
    }
    n.y = bottom + (role === "services" ? 89 : 26);
    if (n.type === "InfoCard")
      n.height = n.visible
        ? 180 +
          (n.props.items as Item[])
            .filter((i) => i.visible)
            .reduce(
              (h, i) =>
                h +
                Math.max(
                  120,
                  wrapLines(
                    i.value,
                    n.width - 400,
                    n.props.fontSize,
                    n.props.fontWeight,
                    measure,
                    n.props.fontFamily,
                  ).length *
                    n.props.fontSize *
                    n.props.lineHeight +
                    40,
                ),
              0,
            )
        : 0;
    if (n.props.presentation === "alipay-management")
      n.height = n.visible
        ? 920 +
          Math.ceil(
            (n.props.items as Item[]).filter((i) => i.visible).length / 2,
          ) *
            114
        : 0;
    if (n.props.presentation === "wechat-services")
      n.height = n.visible ? 790 : 0;
    if (n.props.presentation === "note")
      n.height =
        (n.props.items as Item[])
          .filter((i) => i.visible)
          .reduce(
            (height, item) =>
              height +
              wrapLines(
                item.value,
                n.width - n.props.padding * 2,
                n.props.fontSize,
                n.props.fontWeight,
                measure,
                n.props.fontFamily,
              ).length *
                n.props.fontSize *
                n.props.lineHeight,
            0,
          ) +
        n.props.padding * 2;
    bottom = n.y + n.height;
  }
  const rewards = d.components.find((n) => n.layoutRole === "rewards");
  if (rewards)
    rewards.height =
      (rewards.props.items as Item[]).filter((i) => i.visible).length *
      (160 + Number(rewards.props.gap));
  if (rewards && rewards.props.displayMode === "images")
    rewards.height = (rewards.props.items as Item[])
      .filter((i) => i.visible)
      .reduce(
        (h, i) =>
          h +
          (rewards.width * (i.imageHeight ?? 160)) /
            (i.imageWidth ?? rewards.width) +
          Number(rewards.props.gap),
        0,
      );
  if (d.layout.type === "alipay-details")
    d.canvas.height = Math.ceil(bottom + 70);
  return d;
}
export function browserMeasure(): Measure {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) throw new Error("浏览器文字测量不可用");
  return (text, size, weight, family = "Noto Sans SC Variable") => {
    ctx.font = `${weight} ${size}px "${family}", "Microsoft YaHei", sans-serif`;
    return ctx.measureText(text).width;
  };
}

/** 每个工作台单独缓存，导出仍使用独立的 browserMeasure。 */
export function createPreviewMeasure(
  raw: Measure = browserMeasure(),
  limit = 4096,
) {
  const widths = new Map<string, number>();
  const measure: Measure = (
    text,
    size,
    weight,
    family = "Noto Sans SC Variable",
  ) => {
    if (text.length > 128) return raw(text, size, weight, family);
    const key = [size, weight, family.length, family, text].join(":");
    const cached = widths.get(key);
    if (cached !== undefined) return cached;
    const width = raw(text, size, weight, family);
    if (widths.size >= limit) widths.clear();
    widths.set(key, width);
    return width;
  };
  return { measure, clear: () => widths.clear() };
}
