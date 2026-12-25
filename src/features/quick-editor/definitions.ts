import { makeWechatDefinition } from "./wechatStyles";
import { builtinAssets, builtinId } from "../../services/builtin-assets";
import { builtins, status } from "../../templates/builtins";
import type { DesignDocument, DesignNode, Item } from "../../types/design";
import type {
  QuickContent,
  QuickDraft,
  TemplateId,
  GroupId,
  FieldValue,
  WechatStyle,
} from "./model";

/**
 * 模板定义层：连接“可编辑草稿”与“固定视觉模板”的桥梁。
 *
 * - 启动时 build() 会遍历 7 套模板文档，按白名单提取出可编辑字段（FieldDefinition）
 *   和默认内容（QuickContent）；
 * - 用户编辑只修改字段值；
 * - compileDocument() 再把草稿内容回填到模板文档的副本上，供渲染/测量使用。
 * 这样模板的坐标、颜色、字体等视觉属性始终固定，不会被用户内容破坏。
 */
export interface FieldDefinition {
  id: string;
  groupId: GroupId;
  label: string;
  control:
    "text" | "textarea" | "amount" | "number" | "toggle" | "image" | "select";
  optional: boolean;
  listId?: string;
  options?: string[];
  nodeId: string;
  property: string;
  itemId?: string;
  min?: number;
  max?: number;
}
export interface TemplateDefinition {
  id: TemplateId;
  name: string;
  document: DesignDocument;
  size: { width: number; height: number; dynamicHeight: boolean };
  fields: FieldDefinition[];
  defaults: QuickContent;
}
/**
 * 模板列表项的稳定语义 ID：即使是模板文档里的默认条目，
 * 也要换成固定键（如 status、remark、time），避免随机 ID 导致草稿无法稳定恢复。
 */
const rowKeys: Record<string, string[]> = {
  "wechat-details.bill": [
    "status",
    "remark",
    "time",
    "product",
    "merchant-full",
    "acquirer",
    "method",
    "transaction-id",
    "merchant-order",
  ],
  "alipay-success.payment-info": ["payee", "deduction", "method"],
  "alipay-details.bill": [
    "time",
    "method",
    "product",
    "reward",
    "acquirer",
    "clearing",
    "payee",
    "recommended",
    "phone",
    "counterparty",
    "recharge",
    "order",
    "merchant-order",
    "order-image",
  ],
  "alipay-details.express-payment": ["express"],
  "alipay-details.management": [
    "contact",
    "history",
    "invoice",
    "aa",
    "statement",
    "receipt",
    "help",
  ],
  "alipay-details.recharge-note": ["notice"],
  "generic-payment.details": ["product", "method", "time"],
};
const names: Record<string, string> = {
  merchant: "商家名称",
  amount: "支付金额",
  status: "交易状态",
  success: "支付状态",
  navigation: "页面标题",
  charity: "助力提示",
  notification: "支付通知",
  coupons: "优惠样式",
  rewards: "奖励",
  services: "账单服务",
  management: "账单管理",
  "merchant-icon": "商家头像",
  "payment-info": "支付信息",
  "recharge-note": "充值提示",
  "express-payment": "极速付款",
  details: "订单信息",
  bill: "账单详情",
  statusbar: "状态栏",
};
const propertyNames: Record<string, string> = {
  text: "内容",
  trailing: "右侧文字",
  time: "时间",
  battery: "电量",
  currency: "金额前缀",
  deductionEnabled: "随机立减",
  deductionAmount: "立减金额",
  title: "标题",
  stickerText: "贴纸提示",
  billCategory: "账单分类",
  billTag: "标签",
  billRemark: "备注",
  includeInBudget: "计入收支",
  scenario: "账单场景",
  showBatteryNumber: "显示电量数字",
};
/**
 * 从一套内置模板文档推导出 TemplateDefinition。
 * 按节点类型白名单决定暴露哪些属性，并把模板默认值收集成 QuickContent.defaults。
 */
function visualOrder(items: Item[]) {
  return [
    ...items.filter((i) => i.side !== "right"),
    ...items.filter((i) => i.side === "right").reverse(),
  ];
}
function build(index: number): TemplateDefinition {
  const source = builtins[index],
    document = structuredClone(source.document);

  if (!document.components.some((n) => n.type === "StatusBar"))
    document.components.unshift({
      ...status(document.canvas.width),
      visible: false,
    });
  document.canvas.sizePolicy =
    source.id === "alipay-details" ? "content-height" : "fixed";
  const fields: FieldDefinition[] = [],
    defaults: QuickContent = {
      fields: {},
      visibility: {},
      iconSides: {},
      assets: {},
      customEntries: [],
      listOrder: {
        "basic.custom": [],
        "transaction.custom": [],
        "other.custom": [],
      },
    };
  /**
   * 登记一个可编辑字段。
   * 字段 ID 统一采用 "节点ID.[条目ID.]属性名" 形式，例如 "amount.text"、
   * "bill.time.value"；同时把该字段的模板默认值写入 defaults。
   */
  const add = (
    n: DesignNode,
    property: string,
    groupId: GroupId,
    control: FieldDefinition["control"],
    label: string,
    item?: Item,
    listId?: string,
    optional = false,
  ) => {
    const id = `${n.id}.${item ? item.id + "." : ""}${property}`;
    const field: FieldDefinition = {
      id,
      nodeId: n.id,
      property,
      groupId,
      control,
      label,
      optional,
      itemId: item?.id,
      listId,
    };
    if (property === "scenario") field.options = ["payment", "recharge"];
    if (control === "number") {
      field.min = 0;
      field.max = property === "battery" ? 100 : 1e12;
    }
    if (
      id === "statusbar.time" ||
      id === "bill.time.value" ||
      id === "details.time.value"
    )
      field.control = "text";
    fields.push(field);
    const value = item
      ? (item as unknown as Record<string, unknown>)[property]
      : n.props[property];
    if (control === "image")
      defaults.assets[id] = { source: "builtin", id: String(value) };
    else defaults.fields[id] = value as FieldValue;
  };
  for (const n of document.components) {
    // 纯装饰节点不暴露给用户编辑。
    if (
      [
        "background",
        "bill-background",
        "card-divider",
        "charity-icon",
        "notification-amount",
      ].includes(n.id)
    )
      continue;
    // 根据节点归属决定它落在左侧哪个分组（基本信息 / 交易信息 / 其他条目）。
    const basic = [
        "merchant",
        "amount",
        "status",
        "success",
        "merchant-icon",
      ].includes(n.id),
      group: GroupId = basic
        ? "basic"
        : n.id === "bill" ||
            n.id === "payment-info" ||
            n.id === "express-payment" ||
            n.id === "details"
          ? "transaction"
          : "other";
    const title = names[n.id] ?? n.id;
    // 主字段（商家、金额、状态、标题）不可隐藏；其余节点允许显隐切换。
    const optional = ![
      "merchant",
      "amount",
      "status",
      "success",
      "navigation",
    ].includes(n.id);
    if (optional) defaults.visibility[n.id] = n.visible;
    // 每种节点类型只暴露白名单属性，其余样式属性保持模板固定值。
    const props: string[] =
      n.type === "Text" || n.type === "Status"
        ? ["text"]
        : n.type === "Header"
          ? ["text", "trailing"]
          : n.type === "Amount"
            ? [
                "text",
                "currency",
                ...(source.id === "alipay-success"
                  ? ["deductionEnabled", "deductionAmount"]
                  : []),
              ]
            : n.type === "StatusBar"
              ? ["time", "battery", "showBatteryNumber"]
              : n.type === "InfoCard"
                ? [
                    "title",
                    ...(n.props.presentation === "alipay-management"
                      ? [
                          "stickerText",
                          "billCategory",
                          "billTag",
                          "billRemark",
                          "includeInBudget",
                        ]
                      : []),
                  ]
                : n.type === "BillDetails" &&
                    source.id === "alipay-details" &&
                    n.id === "bill"
                  ? ["scenario"]
                  : [];
    for (const p of props) {
      const value = n.props[p],
        control =
          typeof value === "boolean"
            ? "toggle"
            : typeof value === "number"
              ? "number"
              : p === "scenario"
                ? "select"
                : n.type === "Amount" && p === "text"
                  ? "amount"
                  : "textarea";
      add(
        n,
        p,
        group,
        control,
        title + (props.length === 1 ? "" : " · " + (propertyNames[p] ?? p)),
        undefined,
        undefined,
        optional,
      );
    }
    if (n.type === "Image")
      add(n, "assetId", group, "image", title, undefined, undefined, optional);
    const key = n.type === "StatusBar" ? "icons" : "items";
    const items = n.props[key] as Item[] | undefined;
    if (items) {
      if (n.type === "StatusBar") {
        const suffix = builtinAssets[items[0].assetId!].name.includes("nighi")
          ? "nighi"
          : "";
        const extra: Record<string, string> = {
          chat: "消息",
          Ioslteb: "信号 B",
          Iosuser: "个人模式",
          lte3G: "3G",
          lte4Ga: "4G A",
          lte4Gb: "4G B",
          lte5Gb: "5G B",
          Taobao: "淘宝",
          Weibo: "微博",
          WifiArrow: "Wi-Fi 流量",
          Zhihu: "知乎",
        };
        const colors: Record<string, string> = {
          "12306": "铁路 12306",
          "163music": "网易云音乐",
          Alidrive: "阿里云盘",
          Atuin: "Atuin",
          Baidudrivea: "百度网盘 A",
          Baidudriveb: "百度网盘 B",
          Baidu: "百度",
          Bilibili: "哔哩哔哩",
          Chrome: "谷歌浏览器",
          Doubao: "豆包",
          Dsvideo: "DS 视频",
          Edge: "微软浏览器",
          Flclash: "FlClash",
          Googlecloud: "谷歌云",
          Googledrive: "谷歌云端硬盘",
          Google: "谷歌",
          Googlemap: "谷歌地图",
          Iptv: "网络电视",
          Kmplayer: "影音播放器",
          Miwifi: "小米路由器",
          Office: "微软办公",
          Onedev: "OneDev",
          Palworld: "幻兽帕鲁",
        };
        function append(id: string, label: string, file: string) {
          const a = builtinAssets[builtinId("icons/" + file + ".png")];
          items!.push({
            ...items![0],
            id,
            label,
            assetId: a.id,
            imageWidth: a.width,
            imageHeight: a.height,
            visible: false,
            side: "left",
          });
        }
        for (const [id, label] of Object.entries(extra))
          append(id, label, id + suffix + "Icon");
        for (const [id, label] of Object.entries(colors))
          append(id, label, "radius/" + id + "Icon");
        append("favicon", "站点图标", "favicon");
        for (let i = 1; i <= 5; i++)
          append("merchanticon" + i, "商户 " + i, "merchanticon" + i);
      }
      // 列表条目：逐行提取可编辑字段（label/value/note 或图片），并生成固定的语义 ID。
      const listId = `${n.id}.${key}`;
      const keys = rowKeys[`${source.id}.${n.id}`];
      for (const [i, item] of items.entries()) {
        item.id =
          keys?.[i] ??
          (n.type === "StatusBar"
            ? ([
                "alarm",
                "5g",
                "signal",
                "wifi",
                "location",
                "sleep",
                "silent",
                "phone",
                "wechat",
                "alipay",
              ][i] ?? item.id)
            : `option-${i + 1}`);
        defaults.visibility[`${n.id}.${item.id}`] = item.visible;
        if (n.type === "StatusBar") defaults.iconSides[item.id] = item.side!;
        if (!item.assetId) {
          for (const p of ["label", "value", "note"] as const)
            add(
              n,
              p,
              group,
              "textarea",
              `${title} · ${item.label || "说明"} · ${{ label: "名称", value: "内容", note: "附注" }[p]}`,
              item,
              listId,
              true,
            );
        } else
          add(
            n,
            "assetId",
            group,
            "image",
            `${title} · ${item.label}`,
            item,
            listId,
            true,
          );
      }
      defaults.listOrder[listId] = (
        n.type === "StatusBar" ? visualOrder(items) : items
      ).map((i) => i.id);
    }
  }
  return {
    id: source.id as TemplateId,
    name: source.name,
    document,
    size: {
      width: document.canvas.width,
      height: document.canvas.height,
      dynamicHeight: source.id === "alipay-details",
    },
    fields,
    defaults,
  };
}
// 模块加载时一次性把 7 套模板都编译成可编辑定义。
export const definitions = builtins.map((_, i) => build(i));
const wechat = definitions.find((d) => d.id === "wechat-details")!;
wechat.name = "微信支付详情";
const variants = {
  "merchant-payment": makeWechatDefinition(wechat, "merchant-payment"),
  "qr-bill": makeWechatDefinition(wechat, "qr-bill"),
  "qr-detail": makeWechatDefinition(wechat, "qr-detail"),
  legacy: wechat,
};
definitions[definitions.indexOf(wechat)] = variants["merchant-payment"];
export function getDefinition(id: TemplateId, style?: WechatStyle) {
  if (id === "wechat-details" && style) return variants[style];
  const d = definitions.find((d) => d.id === id);
  if (!d) throw new Error("未知模板");
  return d;
}
/**
 * 把草稿内容“编译”回一份完整的设计文档（模板文档的深拷贝）：
 * 1. 还原节点显隐、列表条目显隐与排序；
 * 2. 按字段定义把每个值写回对应节点/条目属性；
 * 3. 处理少量模板特有的联动（助力图标显隐、支付宝账单场景同步）。
 */
export function compileDocument(draft: QuickDraft): DesignDocument {
  const definition = getDefinition(
      draft.templateId,
      draft.content.style ?? "legacy",
    ),
    d = structuredClone(definition.document),
    c = draft.content;
  for (const n of d.components) {
    if (Object.hasOwn(c.visibility, n.id)) n.visible = c.visibility[n.id];
    const key = n.type === "StatusBar" ? "icons" : "items";
    if (Array.isArray(n.props[key])) {
      const items = n.props[key] as Item[],
        order = c.listOrder[`${n.id}.${key}`];
      for (const item of items)
        item.visible = c.visibility[`${n.id}.${item.id}`] ?? item.visible;
      const sorted = order.map((id) => items.find((i) => i.id === id)!);
      if (n.type === "StatusBar") {
        for (const item of sorted) item.side = c.iconSides[item.id];
        // 渲染器从电池向左放置右侧图标。
        n.props[key] = visualOrder(sorted);
      } else n.props[key] = sorted;
    }
  }
  // 逐字段回填：字段可能落在节点自身属性上，也可能落在某个列表条目上。
  for (const f of definition.fields) {
    const n = d.components.find((n) => n.id === f.nodeId);
    // 新版微信详情的文本由 wechatScene 测量，仅图片和状态栏使用通用节点。
    if (!n && c.style && c.style !== "legacy") continue;
    if (!n) throw new Error("模板节点缺失：" + f.nodeId);
    const target = f.itemId
      ? ((n.props[n.type === "StatusBar" ? "icons" : "items"] as Item[]).find(
          (i) => i.id === f.itemId,
        )! as unknown as Record<string, unknown>)
      : (n.props as Record<string, unknown>);
    target[f.property] =
      f.control === "image" ? c.assets[f.id].id : c.fields[f.id];
  }
  // 微信支付成功页的“助力图标”跟随助力提示文本的显隐。
  const charity = d.components.find((n) => n.id === "charity-icon");
  if (charity) charity.visible = c.visibility.charity ?? true;
  // 支付宝账单详情页的账单管理卡片与账单详情共享同一个场景（支付 / 充值）。
  if (draft.templateId === "alipay-details") {
    const scenario = c.fields["bill.scenario"];
    const management = d.components.find((n) => n.id === "management");
    if (management) management.props.scenario = scenario;
  }
  return d;
}
