import {
  approximateMeasure,
  billRows,
  resolveLayout,
  wrapLines,
  type Measure,
} from "../editor/layout";
import {
  budgets,
  createNode,
  type DesignDocument,
  type DesignNode,
  type Item,
} from "../../types/design";
import { wechatScene, type WechatPart } from "./wechatScene";
import { compileDocument } from "./definitions";
import type { GroupId, QuickDraft } from "./model";

/**
 * 场景层：把草稿编译成“带真实文字测量的可渲染场景”。
 *
 * 关键工作：
 * 1. 复用模板原布局（resolveLayout）作为视觉基线；
 * 2. 对账单/卡片列表逐行测量换行与行高，按实际高度撑开卡片并下移后续节点；
 * 3. 把用户自定义条目插入到对应分组锚点，并顺延后续内容；
 * 4. 固定模板发现内容超界时产出 LayoutDiagnostic（精确到分组和条目），
 *    由界面提示并阻止导出，而不是静默截断或缩小字号；
 * 5. 支付宝账单详情模板按内容动态撑高画布，其余模板固定尺寸。
 */

/** 布局诊断：overflow 表示内容超出固定展示区/画布，resource-limit 表示超出输出预算。 */
export interface LayoutDiagnostic {
  code: "overflow" | "resource-limit" | "invalid-content";
  groupId?: GroupId;
  entryIds: string[];
  message: string;
}
/** 一行已测量好的文本行（预置列表行或自定义条目行共用）。 */
export interface QuickSceneRow {
  id: string;
  groupId: GroupId;
  x: number;
  y: number;
  width: number;
  height: number;
  labelWidth: number;
  labelLines: string[];
  valueLines: string[];
  noteLines: string[];
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  color: string;
  labelColor: string;
  valueAlign: "left" | "right";
  background: string;
  padding: number;
}
interface PresetRows {
  nodeId: string;
  rows: QuickSceneRow[];
  title?: string;
  titleHeight: number;
}
/** 编译结果：最终设计文档 + 渲染所需的行数据 + 诊断信息 + 画布尺寸。 */
export interface ResolvedQuickScene {
  document: DesignDocument;
  rows: QuickSceneRow[];
  diagnostics: LayoutDiagnostic[];
  width: number;
  height: number;
  wechat?: WechatPart[];
  presetRows: PresetRows[];
  measure: Measure;
}
const groupNames = {
  basic: "基本信息",
  transaction: "交易信息",
  other: "其他条目",
};
// 背景、状态栏、导航栏等装饰性/框架节点不参与随内容下移。
const immovable = new Set([
  "background",
  "bill-background",
  "statusbar",
  "navigation",
  "notification",
  "notification-amount",
]);
/** 根据节点 ID 推断它属于左侧哪个内容分组（用于把溢出诊断归到对应分组）。 */
function nodeGroup(n: DesignNode): GroupId {
  return ["merchant", "merchant-icon", "amount", "status", "success"].includes(
    n.id,
  )
    ? "basic"
    : ["bill", "details", "payment-info", "express-payment"].includes(n.id)
      ? "transaction"
      : "other";
}
/**
 * 测量一个列表条目（或一条自定义信息）的排版结果：
 * 根据 name/value/note 的文字宽度计算换行，得到实际行高与总高度。
 * 预置列表行和自定义条目都走这里，保证视觉与测量口径一致。
 */
function rowFor(
  n: DesignNode,
  item: Item,
  measure: Measure,
  groupId: GroupId,
): QuickSceneRow {
  const p = n.props,
    pad = Number(p.padding),
    fs = p.fontSize;
  const both = !!item.label.trim() && !!item.value.trim();
  // 只有名称或只有内容时占满整行；两者都有时按 labelWidth 分左右两列。
  const labelWidth = both
    ? Number(p.labelWidth ?? 260)
    : item.label.trim()
      ? n.width - pad * 2
      : 0;
  const valueWidth = both ? n.width - pad * 2 - labelWidth : n.width - pad * 2;
  const lines = (s: string, w: number) =>
    s
      ? wrapLines(s, Math.max(1, w), fs, p.fontWeight, measure, p.fontFamily)
      : [];
  const labelLines = lines(item.label, labelWidth),
    valueLines = lines(item.value, valueWidth);
  const noteLines = lines(item.note, valueWidth);
  const lh = fs * p.lineHeight;
  const height = Math.max(
    Number(p.rowHeight ?? 100) +
      (p.presentation === "wechat"
        ? Math.max(
            0,
            Math.max(labelLines.length, valueLines.length + noteLines.length) -
              1,
          ) * lh
        : 0),
    Math.max(labelLines.length, valueLines.length + noteLines.length) * lh +
      (p.presentation === "wechat" ? 0 : 40),
  );
  return {
    id: item.id,
    groupId,
    x: pad,
    y: 0,
    width: n.width - pad * 2,
    height,
    labelWidth,
    labelLines,
    valueLines,
    noteLines,
    fontSize: fs,
    lineHeight: lh,
    fontFamily: p.fontFamily,
    color: p.color,
    labelColor: p.color === "#ffffff" ? "#ffffff" : "#999999",
    valueAlign: p.valueAlign === "right" ? "right" : "left",
    background: "transparent",
    padding: 0,
  };
}
/** 计算图片列表（RewardList 非卡片模式）按宽度等比缩放后的总高度。 */
function imageListHeight(n: DesignNode) {
  const items = ((n.props.items ?? []) as Item[]).filter((i) => i.visible);
  const chosen =
    n.props.displayMode === "single-image" ||
    n.props.presentation === "wechat-services"
      ? items.slice(0, 1)
      : items;
  return chosen.reduce(
    (sum, i) =>
      sum +
      (n.width * (i.imageHeight ?? 160)) / (i.imageWidth ?? n.width) +
      Number(n.props.gap ?? 0),
    0,
  );
}
/**
 * 编译场景入口。
 * measure 默认为估算函数（测试/非浏览器环境），浏览器与导出时传入基于 canvas 的真实测量。
 * fallbackFonts 是字体预检失败的字体集合，对应节点会降级为 Microsoft YaHei。
 */
export function compileQuickScene(
  draft: QuickDraft,
  measure: Measure = approximateMeasure,
  fallbackFonts: Set<string> = new Set(),
): ResolvedQuickScene {
  // 1. 草稿回填模板文档，并应用字体降级。
  const input = compileDocument(draft);
  for (const n of input.components)
    if (fallbackFonts.has(n.props.fontFamily))
      n.props.fontFamily = "Microsoft YaHei";
  if (draft.content.style && draft.content.style !== "legacy")
    return wechatScene(
      input,
      draft.content,
      measure,
      fallbackFonts.has("PingFang") ? "Microsoft YaHei" : "PingFang",
    );
  // 2. 计算基础布局。rows 存放自定义条目行，presetRows 存放预置列表的测量行。
  const d = resolveLayout(input, measure),
    rows: QuickSceneRow[] = [],
    diagnostics: LayoutDiagnostic[] = [],
    presetRows: PresetRows[] = [];
  const byId = (id: string) => d.components.find((n) => n.id === id);
  /** 取某个节点底部 y 坐标（不可见时用 fallback 估算值）。 */
  const bottom = (id: string, fallback: number) => {
    const n = byId(id);
    return n?.visible ? n.y + n.height : fallback;
  };
  /** 把位于 from 之后的所有可移动节点与行整体下移 delta。 */
  const shift = (from: number, delta: number, excluded: string[] = []) => {
    if (!delta) return;
    for (const n of d.components)
      if (n.y >= from && !immovable.has(n.id) && !excluded.includes(n.id))
        n.y += delta;
    for (const r of rows) if (r.y >= from) r.y += delta;
  };
  // 以模板原有几何为视觉基线，对承载文本的列表行做共享测量：
  // 长标签/多行内容会撑高行高和卡片，避免与后续节点重叠。
  for (const n of d.components) {
    if (!n.visible) continue;
    if (n.type === "RewardList" && n.props.displayMode !== "cards")
      n.height = imageListHeight(n);
    const simpleCard =
      n.type === "InfoCard" && n.props.presentation === "standard";
    if (n.type !== "BillDetails" && !simpleCard) continue;
    const originalBottom = n.y + n.height;
    const titleHeight = simpleCard
      ? n.props.fontSize * n.props.lineHeight + 50
      : 0;
    const list: QuickSceneRow[] = [];
    let y = titleHeight;
    for (const item of (n.props.items as Item[]).filter(
      (i) =>
        i.visible &&
        (!i.scenarios ||
          i.scenarios.includes(n.props.scenario as "payment" | "recharge")),
    )) {
      const r = rowFor(n, item, measure, nodeGroup(n));
      const special = billRows(
        { ...n, props: { ...n.props, items: [item] } },
        measure,
      )[0];
      if (
        item.kind &&
        !["plain", "payee", "deduction", "payment-method"].includes(item.kind)
      )
        r.height = Math.max(r.height, special?.height ?? 0);
      r.y = y;
      list.push(r);
      y += r.height;
    }
    const measured =
      y + n.props.padding * 2 + (n.props.presentation === "alipay" ? 23 : 0);
    // 标准信息卡片保留模板原有留白（只撑大不缩小）；账单列表使用真实测量高度。
    n.height =
      simpleCard || n.layoutRole === "payment-info"
        ? Math.max(n.height, measured)
        : measured;
    shift(originalBottom, n.y + n.height - originalBottom, [n.id]);
    presetRows.push({
      nodeId: n.id,
      rows: list,
      title: simpleCard ? String(n.props.title) : undefined,
      titleHeight,
    });
  }
  // 复合管理卡片采用固定单元格，超长文本会被裁切，因此直接报告溢出而不是缩小字号。
  const diagnose = (groupId: GroupId, ids: string[], message: string) =>
    diagnostics.push({
      code: "overflow",
      groupId,
      entryIds: ids,
      message: `${groupNames[groupId]}：${message}，请缩短或隐藏相关条目`,
    });
  // 第二轮诊断：检查固定展示区的文本类节点、支付宝管理单元格、金额与前缀等是否超宽/超行。
  for (const n of d.components.filter((n) => n.visible)) {
    if (["Text", "Amount", "Status", "Header"].includes(n.type)) {
      const value = String(n.props.text ?? "");
      const textWidth = n.type === "Amount" ? n.width - 180 : n.width;
      const lines = wrapLines(
        value,
        Math.max(1, textWidth),
        n.props.fontSize,
        n.props.fontWeight,
        measure,
        n.props.fontFamily,
      );
      if (lines.length * n.props.fontSize * n.props.lineHeight > n.height + 1)
        diagnose(nodeGroup(n), [`${n.id}.text`], `${n.name}内容超出固定展示区`);
    }
    if (n.props.presentation === "alipay-management") {
      for (const key of [
        "title",
        "stickerText",
        "billCategory",
        "billTag",
        "billRemark",
      ]) {
        const available =
          key === "title" ? 500 : key === "stickerText" ? 600 : 650;
        if (
          measure(
            String(n.props[key] ?? ""),
            n.props.fontSize,
            n.props.fontWeight,
            n.props.fontFamily,
          ) > available ||
          String(n.props[key] ?? "").includes("\n")
        )
          diagnose("other", [`${n.id}.${key}`], `${key}超出模板固定单元格`);
      }
      for (const item of (n.props.items as Item[]).filter((i) => i.visible))
        if (
          measure(
            item.label,
            n.props.fontSize,
            n.props.fontWeight,
            n.props.fontFamily,
          ) > 460 ||
          item.label.includes("\n")
        )
          diagnose(
            "other",
            [item.id],
            `${item.label.slice(0, 20)}超出服务单元格`,
          );
    }
  }
  for (const n of d.components.filter((n) => n.visible)) {
    const fixedText = (key: string, value: string, width: number) => {
      if (
        value.includes("\n") ||
        measure(
          value,
          n.props.fontSize,
          n.props.fontWeight,
          n.props.fontFamily,
        ) > width
      )
        diagnose(
          nodeGroup(n),
          [`${n.id}.${key}`],
          `${n.name}的${key}超出固定展示区`,
        );
    };
    if (n.type === "Amount") {
      const prefix = String(n.props.currency);
      const prefixWidth = n.props.currencyAssetId
        ? 90
        : measure(
            prefix,
            n.props.fontSize * 0.7,
            n.props.fontWeight,
            n.props.fontFamily,
          );
      const amount = n.props.deductionEnabled
        ? (Number(n.props.text) - Number(n.props.deductionAmount)).toFixed(2)
        : String(n.props.text);
      if (
        prefix.includes("\n") ||
        prefixWidth +
          measure(
            amount,
            n.props.fontSize,
            n.props.fontWeight,
            n.props.fontFamily,
          ) +
          8 >
          n.width
      )
        diagnose(
          "basic",
          [`${n.id}.currency`, `${n.id}.text`],
          "金额及前缀超出固定展示区",
        );
    }
    if (n.type === "Header") {
      fixedText("trailing", String(n.props.trailing), n.width * 0.4);
      fixedText("text", String(n.props.text), n.width * 0.5);
    }
    if (n.type === "InfoCard" && n.props.presentation === "standard")
      fixedText("title", String(n.props.title), n.width - n.props.padding * 2);
    if (n.props.presentation === "wechat-services")
      fixedText("title", String(n.props.title), n.width - 190);
  }
  // 下面开始把三组自定义条目插入模板。不同模板有各自的锚点和左右边距。
  const night = draft.templateId === "wechat-success-night",
    blue = draft.templateId === "alipay-success";
  const width = d.canvas.width,
    left =
      draft.templateId === "alipay-details"
        ? 80
        : draft.templateId === "alipay-success"
          ? 70
          : 95;
  const rowWidth = width - left * 2;
  /**
   * 在某分组的锚点 y 处插入该组自定义条目，并把从 successorsAt 开始的后继内容整体下移。
   * 返回插入导致的高度增量 delta，供调用方计算下一个分组的锚点。
   */
  const custom = (groupId: GroupId, anchor: number, successorsAt = anchor) => {
    let y = anchor;
    const entries = new Map(draft.content.customEntries.map((e) => [e.id, e]));
    // 按用户排序后的 listOrder 遍历，保持条目顺序一致。
    for (const id of draft.content.listOrder[`${groupId}.custom`] ?? []) {
      const e = entries.get(id);
      // 隐藏、已删除或内容全空的条目不渲染。
      if (!e || !e.visible || (!e.label.trim() && !e.value.trim())) continue;
      // 复用 BillDetails 的默认外观做个“伪节点”，再统一走 rowFor 测量。
      const base = createNode("BillDetails");
      const pseudo: DesignNode = {
        ...base,
        x: left,
        width: rowWidth,
        props: {
          ...base.props,
          padding: 0,
          fontSize: 42,
          fontWeight: "400",
          lineHeight: 1.35,
          fontFamily: fallbackFonts.has("PingFang")
            ? "Microsoft YaHei"
            : "PingFang",
          color: blue ? "#ffffff" : night ? "#b0b0b0" : "#333333",
          labelWidth: groupId === "basic" ? 280 : 310,
          rowHeight: 98,
        },
      };
      const r = rowFor(
        pseudo,
        { id: e.id, label: e.label, value: e.value, note: "", visible: true },
        measure,
        groupId,
      );
      r.x = left;
      r.y = y;
      r.background = d.canvas.background;
      r.padding = 14;
      r.height += 28;
      rows.push(r);
      y += r.height;
    }
    const delta = y - anchor;
    // 只移动锚点之后的内容；本组新增的行保持在插入位置不被自己挤走。
    const inserted = rows.filter((r) => r.groupId === groupId);
    const shifted = new Set(inserted.filter((r) => r.y >= successorsAt));
    shift(successorsAt, delta);
    for (const r of shifted) r.y -= delta;
    return delta;
  };
  // 各模板的自定义分组锚点（基于模板原有节点底部位置，逐组向下顺延）。
  if (draft.templateId === "blank") {
    let y = 160;
    for (const g of ["basic", "transaction", "other"] as const) {
      const delta = custom(g, y);
      y += delta + (delta ? 70 : 0);
    }
  } else if (draft.templateId.startsWith("wechat-success")) {
    const basic = custom("basic", bottom("amount", 895) + 30, 965);
    const transaction = custom(
      "transaction",
      Math.max(bottom("coupons", 1246 + basic) + 40, 1350 + basic),
      2098 + basic,
    );
    custom("other", bottom("charity", 2168 + basic + transaction) + 35);
  } else if (draft.templateId === "wechat-details") {
    custom("basic", bottom("amount", 810) + 40, 1025);
    custom(
      "transaction",
      bottom("bill", 1900) + 30,
      byId("services")?.y ?? 2007,
    );
    custom("other", bottom("services", 2007) + 30);
  } else if (draft.templateId === "alipay-success") {
    custom("basic", bottom("amount", 553) + 20, byId("payment-info")?.y ?? 630);
    custom(
      "transaction",
      bottom("payment-info", 800) + 35,
      byId("rewards")?.y ?? 952,
    );
    custom("other", bottom("rewards", 1802) + 35);
  } else if (draft.templateId === "alipay-details") {
    const delta = custom(
      "basic",
      bottom("status", 833) + 20,
      byId("express-payment")?.y ?? 906,
    );
    const bg = byId("bill-background");
    if (bg) bg.height += delta;
    custom(
      "transaction",
      bottom("bill", 1800) + 26,
      byId("management")?.y ?? 1900,
    );
    custom(
      "other",
      Math.max(
        bottom("management", 0),
        bottom("recharge-note", 0),
        bottom("bill", 0),
      ) + 26,
    );
  } else {
    custom("basic", bottom("amount", 890) + 40, byId("details")?.y ?? 1100);
    custom("transaction", bottom("details", 1700) + 35);
    custom(
      "other",
      Math.max(
        bottom("details", 1700) + 120,
        ...rows.map((r) => r.y + r.height),
      ) + 35,
    );
  }
  // 计算所有可见内容的最低点，用于动态高度或固定画布溢出检查。
  const visible = d.components.filter((n) => n.visible && !immovable.has(n.id));
  const maxBottom = Math.max(
    0,
    ...visible.map((n) => n.y + n.height),
    ...rows.map((r) => r.y + r.height),
  );
  // 支付宝账单详情自动撑高；其余固定模板保持原始高度，并检查哪些分组把内容挤出了画布。
  if (draft.templateId === "alipay-details")
    d.canvas.height = Math.ceil(maxBottom + 70);
  else {
    d.canvas.height = draft.templateId === "alipay-success" ? 2532 : 2796;
    for (const g of ["basic", "transaction", "other"] as const) {
      const affected = rows.filter((r) => r.groupId === g);
      const displaced = visible.filter(
        (n) => nodeGroup(n) === g && n.y + n.height > d.canvas.height + 2,
      );
      if (
        affected.some((r) => r.y + r.height > d.canvas.height - 40) ||
        displaced.length
      ) {
        const causal = affected.length
          ? affected.map((r) => r.id)
          : rows.map((r) => r.id);
        diagnose(
          g,
          [...causal, ...displaced.map((n) => n.id)],
          "内容超出固定画布安全边界",
        );
      }
    }
    // Earlier groups that displace later content must also be identified.
    if (maxBottom > d.canvas.height + 2)
      for (const g of ["basic", "transaction", "other"] as const) {
        const affected = rows.filter((r) => r.groupId === g);
        if (affected.length && !diagnostics.some((e) => e.groupId === g))
          diagnose(
            g,
            affected.map((r) => r.id),
            "新增信息使后续区域超出画布",
          );
      }
  }
  if (
    d.canvas.height > budgets.edge ||
    d.canvas.width * d.canvas.height > budgets.pixels
  )
    diagnostics.push({
      code: "resource-limit",
      entryIds: rows.map((r) => r.id),
      message: "动态长图超过输出预算，请减少内容",
    });
  return {
    document: d,
    rows,
    diagnostics,
    width: d.canvas.width,
    height: d.canvas.height,
    presetRows,
    measure,
  };
}
