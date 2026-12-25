import { builtinId } from "../../services/builtin-assets";
import type { TemplateDefinition } from "./definitions";
import type { WechatStyle, GroupId } from "./model";

export const styleChoices = [
  { id: "merchant-payment", label: "向商家付款" },
  { id: "qr-bill", label: "扫码付款·账单" },
  { id: "qr-detail", label: "扫码付款·交易详情" },
  { id: "legacy", label: "原版" },
] as const;
export function makeWechatDefinition(
  source: TemplateDefinition,
  style: Exclude<WechatStyle, "legacy">,
) {
  const def = structuredClone(source),
    c = def.defaults,
    merchant = style === "merchant-payment",
    detail = style === "qr-detail";
  def.size = { width: 1240, height: 2772, dynamicHeight: true };
  Object.assign(def.document.canvas, {
    width: 1240,
    height: 2772,
    sizePolicy: "content-height",
  });
  def.document.components = def.document.components.filter((n) =>
    ["statusbar", "merchant-icon"].includes(n.id),
  );
  const bar = def.document.components.find((n) => n.id === "statusbar")!;
  bar.width = 1240;
  bar.props.batteryX = Number(bar.props.batteryX) - 50;
  const image = def.document.components.find((n) => n.id === "merchant-icon")!;
  const size = detail ? 224 : 148;
  Object.assign(image, {
    x: detail ? 56 : 546,
    y: detail ? 350 : 363,
    width: size,
    height: size,
  });
  image.props.radius = size / 2;
  image.props.fit = "cover";
  const asset = builtinId(
    "templates/wechat-details/icons/" +
      (detail ? "sky" : merchant ? "ride" : "bag") +
      ".png",
  );
  const label = detail ? "收款人头像" : merchant ? "商家 Logo" : "钱袋图标";
  image.props.alternatives = [
    { name: "默认" + label, assetId: asset },
    ...(image.props.alternatives as { name: string; assetId: string }[]),
  ];
  c.style = style;
  for (const record of [c.fields, c.visibility, c.assets, c.listOrder]) {
    for (const key of Object.keys(record))
      if (!key.startsWith("statusbar") && !key.endsWith(".custom"))
        delete record[key];
  }
  c.visibility.statusbar = false;
  c.visibility["merchant-icon"] = true;
  c.assets["merchant-icon.assetId"] = { source: "builtin", id: asset };
  def.fields = def.fields.filter(
    (f) => f.nodeId === "statusbar" || f.nodeId === "merchant-icon",
  );
  def.fields.find((f) => f.nodeId === "merchant-icon")!.label = label;
  function add(
    nodeId: string,
    label: string,
    value: string,
    groupId: GroupId,
    itemId?: string,
  ) {
    const key = itemId ? nodeId + "." + itemId : nodeId,
      property = itemId ? "value" : "text",
      id = key + "." + property;
    def.fields.push({
      id,
      label,
      nodeId,
      groupId,
      itemId,
      property,
      optional: true,
      control: nodeId === "amount" ? "amount" : "text",
      listId: itemId ? nodeId + ".items" : undefined,
    });
    c.fields[id] = value;
    c.visibility[key] = true;
    if (itemId) (c.listOrder[nodeId + ".items"] ??= []).push(itemId);
  }
  add(
    "merchant",
    merchant ? "商家名称" : "收款人姓名",
    merchant ? "喵走出行" : "小禾",
    "basic",
  );
  add("amount", "支付金额", merchant ? "2.50" : "8.00", "basic");
  if (detail) add("message", "留言按钮", "留言", "basic");
  const bill = (id: string, label: string, value: string) =>
    add("bill", label, value, "transaction", id);
  bill("status", "当前状态", "支付成功");
  if (!merchant) {
    bill("remark", "收款方备注", "二维码收款");
    bill("method", "支付方式", "零钱");
  }
  bill("time", "支付时间", "2026年12月08日 08:15:50");
  if (merchant) {
    bill("product", "商品", "支付骑行订单");
    bill("merchant-full", "商户全称", "示例出行科技有限公司");
    bill("acquirer", "收单机构", "财付通支付科技有限公司");
    bill("method", "支付方式", "零钱");
  }
  bill(
    "transaction-id",
    "交易单号",
    merchant
      ? "4500000000202612080000000000"
      : "10001073012026120800000000000000",
  );
  if (merchant) {
    bill("merchant-order", "商户单号", "261208081550000000000000000000");
    add("mini", "商家小程序", "喵走出行", "other");
  }
  const service = (id: string, title: string) =>
    add("services", title, title, "other", id);
  service("help", "对订单有疑惑");
  if (merchant) {
    service("group", "发起群收款");
    service("store", "在此商户的交易");
  }
  if (!detail) service("proof", "申请电子凭证");
  if (style === "qr-bill") service("history", "查看往来交易");
  add("footer", "底部服务声明", "本服务由财付通提供", "other");
  return def;
}
