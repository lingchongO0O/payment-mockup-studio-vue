import {
  blankDocument,
  createNode,
  defaultItem,
  propSchemas,
  type DesignDocument,
  type DesignNode,
  type NodeType,
  type Item,
} from "../types/design";
import { builtinAssets, builtinId } from "../services/builtin-assets";

/**
 * 7 套内置模板的静态设计文档（坐标、尺寸、颜色、字体、默认文案、背景图等）。
 * 这是模板视觉的“真源”；V2 只能通过 definitions.ts 的白名单字段修改其中的内容文本。
 */
/** 创建模板节点的辅助函数：默认使用 PingFang 字体，用 Zod 补全并校验属性。 */
function node(
  type: NodeType,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  props: Record<string, unknown> = {},
  layoutRole?: DesignNode["layoutRole"],
): DesignNode {
  const base = createNode(type);
  return {
    ...base,
    id: name,
    name,
    x,
    y,
    width,
    height,
    props: propSchemas[type].parse({
      ...base.props,
      fontFamily: "PingFang",
      ...props,
    }) as DesignNode["props"],
    layoutRole,
  };
}
function image(
  name: string,
  path: string,
  x: number,
  y: number,
  width?: number,
  height?: number,
  alternatives: string[] = [],
): DesignNode {
  const asset = builtinAssets[builtinId(path)];
  return node(
    "Image",
    name,
    x,
    y,
    width ?? asset.width,
    height ?? asset.height,
    {
      assetId: asset.id,
      fit: "fill",
      alternatives: alternatives.map((path, index) => ({
        name: "样式 " + (index + 1),
        assetId: builtinId(path),
      })),
    },
  );
}
function txt(
  name: string,
  text: string,
  y: number,
  size = 42,
  color = "#333333",
  width = 1290,
  fontFamily = "PingFang",
): DesignNode {
  return node("Text", name, 0, y, width, size * 1.6, {
    text,
    fontSize: size,
    color,
    align: "center",
    fontFamily,
  });
}
function rows(values: [string, string, string?][]): Item[] {
  return values.map(([label, value, note]) => ({
    ...defaultItem(label, value),
    note: note ?? "",
  }));
}
function imageItem(label: string, path: string, visible = true): Item {
  const a = builtinAssets[builtinId(path)];
  return {
    ...defaultItem(label, ""),
    assetId: a.id,
    imageWidth: a.width,
    imageHeight: a.height,
    visible,
  };
}
export function status(
  width = 1290,
  time = "18:45",
  battery = 80,
  night = false,
  timeX = 140,
  baseline = 88,
): DesignNode {
  const suffix = night ? "" : "nighi";
  const defs = [
    ["闹钟", "Iosalarm", "left", true],
    ["5G", "Ioslte5Ga", "right", true],
    ["信号", "Iosltea", "right", true],
    ["Wi-Fi", "IosWifi", "right", false],
    ["位置", "Ioslocat", "left", false],
    ["勿扰", "Iossleep", "left", false],
    ["静音", "IosBell", "left", false],
    ["电话", "Phone", "left", false],
    ["微信", "Wechat", "left", false],
    ["支付宝", "Alipay", "left", false],
  ] as const;
  const icons = defs.map(([label, file, side, visible]) => ({
    ...imageItem(label, "icons/" + file + suffix + "Icon.png", visible),
    side,
  }));
  return node("StatusBar", "statusbar", 0, 0, width, 145, {
    time,
    battery,
    icons,
    color: night ? "#ffffff" : "#000000",
    fontSize: 50,
    fontWeight: width === 1170 ? "400" : "700",
    timeX,
    baseline,
    iconStart: timeX + 150,
    batteryX: width === 1170 ? 1040 : 1087,
    batteryWidth: width === 1170 ? 67 : 80,
    batteryHeight: width === 1170 ? 36 : 38,
    signalHeight: width === 1170 ? 36 : 42,
    rightGap: width === 1170 ? 20 : 22,
    batteryOutline: false,
  });
}
function wechat(night = false): DesignDocument {
  const d = blankDocument(),
    dir = night ? "wechat-success-night" : "wechat-success",
    prefix = "templates/" + dir + "/icons/",
    fg = night ? "#9e9e9e" : "#1a1a1a";
  d.canvas.sizePolicy = "fixed";
  d.canvas.background = night ? "#191919" : "#ffffff";
  d.components = [
    image("background", prefix + "background.png", 0, 0),
    status(1290, "18:45", 80, night),
    txt("merchant", "简知", 560, 55, fg, 1290, "AlipayNumber"),
    node("Amount", "amount", 0, night ? 705 : 700, 1290, 190, {
      text: "4680.00",
      currency: "¥ ",
      fontSize: 140,
      fontFamily: "AlipayNumber",
      fontWeight: "700",
      color: night ? "#ffffff" : "#1a1a1a",
      lineHeight: 1,
    }),
    node("RewardList", "coupons", 32, 965, 1226, 281, {
      displayMode: "single-image",
      background: "transparent",
      padding: 0,
      gap: 0,
      items: [
        imageItem("优惠样式一", prefix + "reward-1.png"),
        imageItem("优惠样式二", prefix + "reward-2.png", false),
      ],
    }),
    image("charity-icon", prefix + "help-flower.png", 400, 2103, 45, 45),
    node("Text", "charity", 470, 2098, 800, 70, {
      text: "助力乡村儿童营养改善 >",
      fontSize: 40,
      color: "#808080",
      lineHeight: 1.35,
    }),
    image("notification", prefix + "payicon.png", 0, 133),
    node("Text", "notification-amount", 389, 281, 500, 65, {
      amountSourceId: "amount",
      visibilitySourceId: "notification",
      text: "4680.00",
      fontSize: 40,
      color: night ? "#9e9e9e" : "#6e6e6e",
    }),
  ];
  d.components.find((n) => n.name === "notification")!.visible = false;
  d.components.at(-1)!.visible = false;
  return d;
}
function wechatDetails(): DesignDocument {
  const d = blankDocument();
  d.canvas.sizePolicy = "fixed";
  d.layout.type = "wechat-details";
  const servicePaths = [1, 2, 3].map(
    (i) => "templates/wechat-details/icons/bill-service-" + i + ".png",
  );
  d.components = [
    {
      ...image(
        "background",
        "templates/wechat-details/icons/background.png",
        0,
        0,
        1290,
        950,
      ),
      props: {
        ...createNode("Image").props,
        assetId: builtinId("templates/wechat-details/icons/background.png"),
        fit: "cover",
      },
    },
    status(1290, "18:40", 80, false, 100),
    {
      ...txt("navigation", "账单", 192, 52, "#000000"),
      props: {
        ...txt("navigation", "账单", 192, 52, "#000000").props,
        fontWeight: "700",
      },
    },
    (() => {
      const n = image(
        "merchant-icon",
        "icons/merchanticon3.png",
        567.5,
        350,
        155,
        155,
        [1, 2, 3, 4, 5].map((i) => "icons/merchanticon" + i + ".png"),
      );
      n.props.radius = 78;
      return n;
    })(),
    txt("merchant", "简知", 558, 48, "#000000", 1290, "AlipayNumber"),
    node("Amount", "amount", 0, 670, 1290, 140, {
      text: "4680.00",
      currency: "-",
      fontSize: 100,
      fontFamily: "AlipayNumber",
      fontWeight: "400",
    }),
    node(
      "BillDetails",
      "bill",
      95,
      1025,
      1100,
      900,
      {
        presentation: "wechat",
        fontSize: 41,
        labelWidth: 261,
        rowHeight: 87,
        lineHeight: 55 / 41,
        items: rows([
          ["当前状态", "支付成功"],
          ["收款方备注", "二维码付款"],
          ["支付时间", "2025年10月17日 21:33:33"],
          ["商品", "训练营:【升级版】平衡焕能瑜伽营"],
          ["商户全称", "广州简知信息科技有限公司"],
          [
            "收单机构",
            "财付通支付科技有限公司",
            "由中国银联股份有限公司提供收款清算服务",
          ],
          [
            "支付方式",
            "中原银行储蓄卡(9820)",
            "由中国银联股份有限公司提供付款清算服务",
          ],
          ["交易单号", "4200002882202510172887219911"],
          ["商户单号", "202510174046600814"],
        ]),
      },
      "bill",
    ),
    node(
      "InfoCard",
      "services",
      0,
      2007,
      1290,
      790,
      {
        presentation: "wechat-services",
        title: "账单服务",
        padding: 0,
        items: servicePaths.map((p, i) =>
          imageItem("服务样式 " + (i + 1), p, i === 0),
        ),
        background: "#ffffff",
      },
      "services",
    ),
  ];
  return d;
}
function alipaySuccess(): DesignDocument {
  const d = blankDocument();
  d.canvas = {
    width: 1170,
    height: 2532,
    background: "#1677ff",
    sizePolicy: "fixed",
  };
  d.layout.type = "alipay-success";
  d.components = [
    image("background", "templates/alipay-success/icons/background.png", 0, 0),
    status(1170, "03:00", 68, true, 65, 74),
    node("Amount", "amount", 0, 373, 1170, 180, {
      text: "4680.00",
      currency: "¥",
      currencyAssetId: builtinId("templates/alipay-success/icons/currency.png"),
      fontSize: 145,
      fontFamily: "AlipayNumber",
      fontWeight: "400",
      color: "#ffffff",
      lineHeight: 1,
    }),
    node(
      "BillDetails",
      "payment-info",
      70,
      630,
      1025,
      170,
      {
        presentation: "standard",
        valueAlign: "right",
        labelWidth: 430,
        fontSize: 42,
        rowHeight: 75,
        color: "#ffffff",
        lineHeight: 1,
        items: rows([
          ["简知", "¥ 4680.00"],
          ["支付宝随机立减", "- ¥ 0.08"],
          ["交易方式", "工商银行储蓄卡(5871)"],
        ]).map((i, index) => ({
          ...i,
          visible: index !== 1,
          kind: (["payee", "deduction", "payment-method"] as const)[index],
        })),
      },
      "payment-info",
    ),
    node(
      "RewardList",
      "rewards",
      58,
      952,
      1056,
      850,
      {
        displayMode: "images",
        gap: 66,
        background: "transparent",
        items: [
          "支付积分",
          "蚂蚁庄园",
          "绿色能量",
          "里程币",
          "水果店",
          "健康能量",
          "绿色能量+71",
          "支付积分+18",
          "蚂蚁庄园+80",
        ].map((label, i) =>
          imageItem(
            label,
            "templates/alipay-success/icons/reward-" + (i + 1) + ".png",
            i < 4,
          ),
        ),
      },
      "rewards",
    ),
  ];
  return d;
}
function alipayDetails(): DesignDocument {
  const d = blankDocument();
  d.canvas = {
    width: 1240,
    height: 2796,
    sizePolicy: "content-height",
    background: "#f5f5f5",
  };
  d.layout.type = "alipay-details";
  const billItems = rows([
    ["支付时间", "2026-01-01 12:00:00"],
    ["付款方式", "花呗"],
    ["商品说明", "收钱码收款"],
    ["支付奖励", "立即领取10积分"],
    ["收单机构", "支付宝支付科技有限公司"],
    ["清算机构", "中国银联股份有限公司"],
    ["收款方全称", "示例收款方"],
    ["推荐服务", ""],
    ["充值号码", "138****0000"],
    ["交易对象", "示例运营商"],
    ["交易详情", "示例运营商", "138****0000 · 示例运营商50元话费 · 充值成功"],
    ["订单号", "2026010100000000000000000000"],
    ["商家订单号", "DEMO202601010001"],
  ]).map((i, index): Item => ({
    ...i,
    kind: index === 3 ? "reward" : index === 10 ? "recharge" : "plain",
    visible: index !== 7,
    scenarios:
      index >= 8 && index <= 10
        ? ["recharge"]
        : [3, 5, 6].includes(index)
          ? ["payment"]
          : undefined,
  }));
  billItems.push({
    ...defaultItem("订单图片", "示例订单 · 点击查看订单号"),
    kind: "barcode",
    visible: false,
    scenarios: ["recharge"],
  });
  d.components = [
    status(1240, "21:10", 36, false, 80, 88),
    node("Header", "navigation", 50, 162, 1150, 120, {
      text: "账单详情",
      trailing: "全部账单",
      fontSize: 56,
      align: "left",
    }),
    node("Container", "bill-background", 40, 392, 1160, 650, {
      background: "#ffffff",
      radius: 42,
    }),
    image(
      "merchant-icon",
      "icons/merchanticon1.png",
      553,
      352,
      134,
      134,
      [1, 2, 3, 4, 5].map((i) => "icons/merchanticon" + i + ".png"),
    ),
    txt("merchant", "示例商户", 527, 46, "#333333", 1240),
    node("Amount", "amount", 0, 613, 1240, 140, {
      text: "8.00",
      currency: "-",
      fontSize: 102,
      fontFamily: "AlipayNumber",
      fontWeight: "700",
    }),
    txt("status", "交易成功", 759, 46, "#333333", 1240),
    node("BillDetails", "express-payment", 80, 906, 1084, 100, {
      items: rows([["管理极速付款", "极速付款"]]),
      labelWidth: 310,
      fontSize: 42,
      rowHeight: 106,
      color: "#153f72",
    }),
    node("Divider", "card-divider", 80, 1009, 1084, 2, {
      background: "#e4e4e4",
    }),
    node(
      "BillDetails",
      "bill",
      40,
      1050,
      1160,
      650,
      {
        presentation: "alipay",
        background: "#ffffff",
        radius: 42,
        padding: 40,
        labelWidth: 310,
        fontSize: 42,
        rowHeight: 106,
        lineHeight: 55 / 42,
        items: billItems,
      },
      "bill",
    ),
    node(
      "InfoCard",
      "management",
      40,
      1900,
      1160,
      1400,
      {
        presentation: "alipay-management",
        title: "账单管理",
        background: "#ffffff",
        radius: 42,
        padding: 0,
        items: rows([
          ["联系收款方", ""],
          ["查看往来记录", ""],
          ["开发票", ""],
          ["AA收款", ""],
          ["往来流水证明", ""],
          ["申请电子回单", ""],
          ["对此订单有疑问", ""],
        ]).map((i, index) => ({
          ...i,
          visible: [0, 1, 4, 5, 6].includes(index),
        })),
      },
      "management",
    ),
    node(
      "InfoCard",
      "recharge-note",
      0,
      3300,
      1240,
      230,
      {
        presentation: "note",
        title: "",
        items: rows([
          [
            "",
            "话费一般3小时内到账。月初为充值高峰期，会有延迟到账情况。若迟迟未到账可点击“联系商家”咨询。",
          ],
        ]),
        fontSize: 38,
        color: "#da9148",
        padding: 40,
      },
      "note",
    ),
  ];
  d.components.at(-1)!.visible = false;
  return d;
}
function generic(): DesignDocument {
  const d = blankDocument();
  d.canvas.background = "#f2f6f3";
  d.components = [
    node("Header", "navigation", 80, 160, 1130, 100, {
      text: "支付界面",
      trailing: "完成",
    }),
    node("Status", "success", 80, 440, 1130, 120, {
      text: "支付完成",
      fontSize: 62,
    }),
    node("Amount", "amount", 80, 670, 1130, 220, {
      text: "128.00",
      currency: "¥",
      fontSize: 140,
    }),
    node("InfoCard", "details", 80, 1100, 1130, 600, {
      title: "订单信息",
      padding: 60,
      radius: 38,
      items: rows([
        ["商品", "设计示例"],
        ["支付方式", "账户余额"],
        ["时间", "2026-01-01 12:00"],
      ]),
    }),
  ];
  return d;
}
export const builtins = [
  {
    id: "wechat-success",
    name: "微信支付成功",
    category: "微信",
    document: wechat(),
  },
  {
    id: "wechat-success-night",
    name: "微信支付成功 · 夜间",
    category: "微信",
    document: wechat(true),
  },
  {
    id: "wechat-details",
    name: "微信账单详情",
    category: "微信",
    document: wechatDetails(),
  },
  {
    id: "alipay-success",
    name: "支付宝支付成功",
    category: "支付宝",
    document: alipaySuccess(),
  },
  {
    id: "alipay-details",
    name: "支付宝账单详情",
    category: "支付宝",
    document: alipayDetails(),
  },
  {
    id: "generic-payment",
    name: "通用支付界面",
    category: "通用",
    document: generic(),
  },
  {
    id: "blank",
    name: "空白演示模板",
    category: "通用",
    document: blankDocument(),
  },
];
