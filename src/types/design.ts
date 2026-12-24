import { z } from "zod";

/**
 * 底层设计文档模型（最初为 V1 设计器定义，V2 继续复用其中的节点/属性 schema 和预算常量）。
 *
 * DesignDocument 描述整张模板画布的完整几何与样式；V2 不直接让用户编辑它，
 * 而是由 quick-editor/definitions.ts 把它包装成白名单字段后再编译回来。
 */
// 保守且经过测试的资源预算上限；证据与测试环境见 Docs/VALIDATION.md。
export const budgets = {
  edge: 16384,
  pixels: 40_000_000,
  components: 500,
  history: 100,
  historyBytes: 20 * 1024 * 1024,
  imageBytes: 16 * 1024 * 1024,
  imagePixels: 24_000_000,
  jsonBytes: 64 * 1024 * 1024,
};
const text = z.string().max(30000);
const color = z
  .string()
  .regex(
    /^(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|transparent)$/,
  );
const assetId = z
  .string()
  .max(100)
  .regex(/^[a-zA-Z0-9_-]*$/);
const num = z.number().finite();
/** 列表条目（账号信息行、状态栏图标、奖励项等）的通用 schema。 */
export const itemSchema = z
  .object({
    id: z.string().min(1).max(100),
    label: text,
    value: text,
    visible: z.boolean(),
    note: text,
    assetId: assetId.optional(),
    imageWidth: num.positive().max(budgets.edge).optional(),
    imageHeight: num.positive().max(budgets.edge).optional(),
    side: z.enum(["left", "right"]).optional(),
    kind: z
      .enum([
        "plain",
        "reward",
        "recharge",
        "barcode",
        "payee",
        "deduction",
        "payment-method",
      ])
      .optional(),
    scenarios: z
      .array(z.enum(["payment", "recharge"]))
      .max(2)
      .optional(),
  })
  .strict();
/** 所有节点共享的样式属性（字体、颜色、尺寸、边距等）。 */
export const commonProps = {
  fontFamily: z
    .enum([
      "Noto Sans SC Variable",
      "PingFang",
      "AlipayNumber",
      "Microsoft YaHei",
    ])
    .default("Noto Sans SC Variable"),
  color: color.default("#222222"),
  background: color.default("transparent"),
  fontSize: num.min(1).max(500).default(42),
  fontWeight: z.enum(["400", "500", "600", "700"]).default("400"),
  align: z.enum(["left", "center", "right"]).default("left"),
  radius: num.min(0).max(1000).default(0),
  padding: num.min(0).max(500).default(0),
  margin: num.min(0).max(500).default(0),
  borderWidth: num.min(0).max(100).default(0),
  borderColor: color.default("#dddddd"),
  lineHeight: num.min(0.5).max(5).default(1.35),
};
/** 每种节点类型的属性 schema（按节点类型区分白名单）。 */
export const propSchemas = {
  Text: z
    .object({
      ...commonProps,
      text,
      arrow: z.boolean().default(false),
      amountSourceId: z.string().max(100).default(""),
      visibilitySourceId: z.string().max(100).default(""),
    })
    .strict(),
  Container: z.object(commonProps).strict(),
  Divider: z.object(commonProps).strict(),
  Image: z
    .object({
      ...commonProps,
      assetId,
      fit: z.enum(["contain", "cover", "fill"]),
      alternatives: z
        .array(z.object({ name: z.string().max(200), assetId }).strict())
        .max(102)
        .default([]),
    })
    .strict(),
  Header: z
    .object({ ...commonProps, text, trailing: text, back: z.boolean() })
    .strict(),
  Amount: z
    .object({
      ...commonProps,
      text,
      currency: text,
      deduction: text,
      currencyAssetId: assetId.default(""),
      deductionEnabled: z.boolean().default(false),
      deductionAmount: num.min(0).max(1e12).default(0.08),
    })
    .strict(),
  InfoCard: z
    .object({
      ...commonProps,
      title: text,
      items: z.array(itemSchema).max(200),
      presentation: z
        .enum(["standard", "wechat-services", "alipay-management", "note"])
        .default("standard"),
      stickerText: text.default("已解锁贴纸，去兑换好礼"),
      billCategory: text.default("日用百货"),
      billTag: text.default("请选择"),
      billRemark: text.default("添加"),
      includeInBudget: z.boolean().default(true),
      scenario: z.enum(["payment", "recharge"]).default("payment"),
    })
    .strict(),
  Status: z
    .object({ ...commonProps, text, symbol: z.enum(["check", "none"]) })
    .strict(),
  StatusBar: z
    .object({
      ...commonProps,
      time: text,
      battery: num.min(0).max(100),
      icons: z.array(itemSchema).max(102),
      timeX: num.min(0).max(budgets.edge).default(100),
      baseline: num.min(0).max(500).default(88),
      iconStart: num.min(0).max(budgets.edge).default(250),
      iconHeight: num.positive().max(200).default(36),
      signalHeight: num.positive().max(200).default(42),
      iconGap: num.min(0).max(200).default(20),
      batteryX: num.min(0).max(budgets.edge).default(1087),
      batteryWidth: num.positive().max(200).default(80),
      batteryHeight: num.positive().max(200).default(38),
      rightGap: num.min(0).max(200).default(22),
      batteryOutline: z.boolean().default(true),
      showBatteryNumber: z.boolean().default(false),
    })
    .strict(),
  BillDetails: z
    .object({
      ...commonProps,
      items: z.array(itemSchema).max(200),
      labelWidth: num.min(0).max(1000),
      rowHeight: num.min(1).max(1000),
      scenario: z.enum(["payment", "recharge"]),
      presentation: z
        .enum(["standard", "wechat", "alipay"])
        .default("standard"),
      valueAlign: z.enum(["left", "right"]).default("left"),
    })
    .strict(),
  RewardList: z
    .object({
      ...commonProps,
      items: z.array(itemSchema).max(200),
      gap: num.min(0).max(500),
      displayMode: z.enum(["cards", "images", "single-image"]).default("cards"),
    })
    .strict(),
};
export type NodeType = keyof typeof propSchemas;
export type Item = z.infer<typeof itemSchema>;
// The renderer resolves props against the registered type before use.
export type Props = z.infer<(typeof propSchemas)[NodeType]>;
const baseNodeSchema = z
  .object({
    id: z.string().min(1).max(100),
    type: z.enum(Object.keys(propSchemas) as [NodeType, ...NodeType[]]),
    name: z.string().max(200),
    x: num.min(-budgets.edge).max(budgets.edge),
    y: num.min(-budgets.edge).max(budgets.edge),
    width: num.positive().max(budgets.edge),
    height: num.positive().max(budgets.edge),
    visible: z.boolean(),
    locked: z.boolean(),
    props: z.unknown(),
    layoutRole: z
      .enum([
        "bill",
        "management",
        "services",
        "note",
        "rewards",
        "payment-info",
      ])
      .optional(),
  })
  .strict();
export type DesignNode = Omit<z.infer<typeof baseNodeSchema>, "props"> & {
  props: Record<string, unknown> & z.infer<z.ZodObject<typeof commonProps>>;
};
export const canvasSchema = z
  .object({
    width: num.int().positive().max(budgets.edge),
    height: num.int().positive().max(budgets.edge),
    background: color,
    sizePolicy: z.enum(["fixed", "custom", "content-height"]),
  })
  .strict();
export const layoutSchema = z
  .object({
    type: z.enum([
      "absolute",
      "wechat-details",
      "alipay-success",
      "alipay-details",
    ]),
    version: z.literal(1),
    config: z.object({}).strict(),
  })
  .strict();
const documentSchema = z
  .object({
    schemaVersion: z.literal(1),
    canvas: canvasSchema,
    layout: layoutSchema,
    components: z.array(baseNodeSchema).max(budgets.components),
  })
  .strict();
export interface DesignDocument {
  schemaVersion: 1;
  canvas: z.infer<typeof canvasSchema>;
  layout: z.infer<typeof layoutSchema>;
  components: DesignNode[];
}
export interface Project {
  id: string;
  name: string;
  document: DesignDocument;
  revision: number;
  createdAt: string;
  updatedAt: string;
  builtinTemplateId?: string;
}
export interface Template {
  id: string;
  name: string;
  category: string;
  document: DesignDocument;
  createdAt: string;
  updatedAt: string;
  builtinTemplateId?: string;
}
export interface Asset {
  id: string;
  name: string;
  mime: string;
  width: number;
  height: number;
  blob: Blob;
  ownerType: "project" | "template";
  ownerId: string;
}
export const id = () => crypto.randomUUID();
/** 生成一个空的绝对布局文档（V1 新建项目/空白模板使用）。 */
export function blankDocument(): DesignDocument {
  return {
    schemaVersion: 1,
    canvas: {
      width: 1290,
      height: 2796,
      sizePolicy: "custom",
      background: "#ffffff",
    },
    layout: { type: "absolute", version: 1, config: {} },
    components: [],
  };
}
/**
 * 校验完整设计文档：
 * - 组件 ID 唯一、布局角色唯一且与布局类型/组件类型匹配；
 * - 固定尺寸模板的画布尺寸必须正确（支付宝成功 1170×2532，其余 1290×2796）；
 * - 支付宝动态布局要求 1240 宽及 bill/management 角色；
 * - 金额/显示联动字段引用的来源节点必须存在且类型正确。
 */
export function validateDocument(value: unknown): DesignDocument {
  const d = documentSchema.parse(value);
  const ids = new Set<string>(),
    roles = new Set<string>();
  const components = d.components.map((n) => {
    if (ids.has(n.id)) throw new Error(`重复组件 ID: ${n.id}`);
    ids.add(n.id);
    if (n.layoutRole) {
      if (roles.has(n.layoutRole))
        throw new Error(`重复布局角色: ${n.layoutRole}`);
      roles.add(n.layoutRole);
    }
    const props = propSchemas[n.type].parse(n.props);
    const items =
      "items" in props
        ? (props.items as Item[])
        : "icons" in props
          ? (props.icons as Item[])
          : undefined;
    if (items && new Set(items.map((i) => i.id)).size !== items.length)
      throw new Error("重复条目 ID");
    return { ...n, props } as DesignNode;
  });
  if (d.layout.type === "alipay-details") {
    if (
      d.canvas.width !== 1240 ||
      d.canvas.sizePolicy !== "content-height" ||
      !roles.has("bill") ||
      !roles.has("management")
    )
      throw new Error("支付宝动态布局需要 1240 宽及 bill / management 角色");
  } else if (d.canvas.sizePolicy === "content-height")
    throw new Error("未知动态尺寸策略");
  const rolesByLayout: Record<string, Record<string, NodeType>> = {
    absolute: {},
    "wechat-details": { bill: "BillDetails", services: "InfoCard" },
    "alipay-success": { rewards: "RewardList", "payment-info": "BillDetails" },
    "alipay-details": {
      bill: "BillDetails",
      management: "InfoCard",
      note: "InfoCard",
    },
  };
  if (d.canvas.sizePolicy === "fixed") {
    const [width, height] =
      d.layout.type === "alipay-success" ? [1170, 2532] : [1290, 2796];
    if (d.canvas.width !== width || d.canvas.height !== height)
      throw new Error("固定模板尺寸不匹配");
  }
  if (
    ["wechat-details", "alipay-success"].includes(d.layout.type) &&
    d.canvas.sizePolicy !== "fixed"
  )
    throw new Error("该布局必须使用原始固定尺寸");
  if (d.layout.type === "wechat-details" && !roles.has("bill"))
    throw new Error("缺少账单布局角色");
  if (
    d.layout.type === "alipay-success" &&
    (!roles.has("rewards") || !roles.has("payment-info"))
  )
    throw new Error("缺少支付信息或奖励布局角色");
  for (const n of components) {
    if (n.type === "Text") {
      if (
        n.props.amountSourceId &&
        !components.some(
          (source) =>
            source.id === n.props.amountSourceId && source.type === "Amount",
        )
      )
        throw new Error("金额联动来源缺失或类型错误");
      if (
        n.props.visibilitySourceId &&
        !components.some(
          (source) =>
            source.id === n.props.visibilitySourceId && source.type === "Image",
        )
      )
        throw new Error("显示联动来源缺失或类型错误");
    }
    if (n.layoutRole && rolesByLayout[d.layout.type][n.layoutRole] !== n.type)
      throw new Error(`布局角色与组件类型不匹配：${n.layoutRole}`);
    if (n.layoutRole === "bill" && n.type !== "BillDetails")
      throw new Error("bill 角色必须为账单组件");
    if (n.layoutRole && d.layout.type === "absolute")
      throw new Error("绝对布局不接受自动角色");
  }
  return { ...d, components } as DesignDocument;
}
export const defaultItem = (label = "信息", value = "内容"): Item => ({
  id: id(),
  label,
  value,
  visible: true,
  note: "",
});
/** 新建一个指定类型的节点（默认位置/尺寸/属性），模板构建时在此基础上覆盖。 */
export function createNode(type: NodeType): DesignNode {
  const specifics: Record<NodeType, object> = {
    Text: { text: "双击属性，开始创作" },
    Container: { background: "#f3f5f4" },
    Divider: { background: "#dddddd" },
    Image: { assetId: "", fit: "contain" },
    Header: { text: "界面标题", trailing: "", back: true },
    Amount: {
      text: "8.00",
      currency: "¥",
      deduction: "",
      fontSize: 110,
      align: "center",
      fontWeight: "600",
    },
    InfoCard: {
      title: "信息卡片",
      items: [defaultItem()],
      background: "#ffffff",
      padding: 30,
      radius: 24,
    },
    Status: {
      text: "支付成功",
      symbol: "check",
      color: "#07a95b",
      align: "center",
    },
    StatusBar: {
      time: "18:45",
      battery: 80,
      icons: [defaultItem("信号", "▂▄▆█"), defaultItem("网络", "Wi-Fi")],
      fontSize: 50,
      fontWeight: "600",
    },
    BillDetails: {
      items: [
        defaultItem("支付时间", "2026-01-01 12:00:00"),
        defaultItem("付款方式", "花呗"),
      ],
      labelWidth: 300,
      rowHeight: 106,
      scenario: "payment",
    },
    RewardList: {
      items: [
        defaultItem("支付积分", "+10 积分"),
        defaultItem("蚂蚁庄园", "领取饲料"),
      ],
      gap: 40,
      background: "#ffffff",
      radius: 30,
    },
  };
  return {
    id: id(),
    type,
    name: type,
    x: 80,
    y: 300,
    width: type === "Divider" ? 1000 : 800,
    height: type === "Divider" ? 2 : type === "StatusBar" ? 100 : 160,
    visible: true,
    locked: false,
    props: propSchemas[type].parse(specifics[type]) as DesignNode["props"],
  };
}
/** 收集文档中所有被引用的素材 ID（节点图片、金额前缀图片、候选图、列表行图片）。 */
export function referencedAssets(d: DesignDocument): string[] {
  const found = new Set<string>();
  for (const n of d.components) {
    if (typeof n.props.assetId === "string" && n.props.assetId)
      found.add(n.props.assetId);
    if (typeof n.props.currencyAssetId === "string" && n.props.currencyAssetId)
      found.add(n.props.currencyAssetId);
    for (const a of (n.props.alternatives ?? []) as { assetId: string }[])
      if (a.assetId) found.add(a.assetId);
    const items = (n.props.items ?? n.props.icons) as Item[] | undefined;
    for (const i of items ?? []) if (i.assetId) found.add(i.assetId);
  }
  return [...found];
}
