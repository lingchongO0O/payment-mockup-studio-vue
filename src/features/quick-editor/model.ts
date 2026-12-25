import { z } from "zod";
import { getDefinition } from "./definitions";

/**
 * V2 内容编辑器的核心数据模型与校验层。
 *
 * 这里只描述“用户能改的内容”（QuickContent / QuickDraft），
 * 不涉及模板的坐标、颜色、字号等视觉信息——那些固定在 definitions.ts 和 builtins.ts 里。
 * 所有从外部进入的数据（IndexedDB、命令结果）都必须经过本文件的校验。
 */

/** 支持的 7 套固定模板 ID（顺序与界面顶部标签一致）。 */
export const templateIds = [
  "wechat-success",
  "wechat-success-night",
  "wechat-details",
  "alipay-success",
  "alipay-details",
  "generic-payment",
  "blank",
] as const;
export type TemplateId = (typeof templateIds)[number];
export type GroupId = "basic" | "transaction" | "other";
export type FieldValue = string | number | boolean;
/** 图片引用：builtin 指 public/assets 里的内置图片，local 指用户上传并存入 IndexedDB 的图片。 */
export interface AssetRef {
  source: "builtin" | "local";
  id: string;
}
/** 用户在左侧点击“＋ 添加信息”创建的自定义条目（名称 + 纯文本内容）。 */
export interface CustomEntry {
  id: string;
  groupId: GroupId;
  label: string;
  value: string;
  visible: boolean;
}
/**
 * 一份草稿的全部可编辑内容。
 * - fields：模板预置字段的值，键如 "amount.text"、"bill.time.value"
 * - visibility：节点或列表条目的显隐开关
 * - listOrder：预置列表和三个自定义列表的顺序（键如 "basic.custom"）
 * - customEntries：三个分组下的自定义条目
 * - assets：图片字段的引用
 */
export const styles = [
  "merchant-payment",
  "qr-bill",
  "qr-detail",
  "legacy",
] as const;
export type WechatStyle = (typeof styles)[number];
export interface QuickContent extends StyleContent {
  style?: WechatStyle;
  savedStyles?: Partial<Record<WechatStyle, StyleContent>>;
}
export interface StyleContent {
  fields: Record<string, FieldValue>;
  iconSides: Record<string, "left" | "right">;
  visibility: Record<string, boolean>;
  listOrder: Record<string, string[]>;
  customEntries: CustomEntry[];
  assets: Record<string, AssetRef>;
}
/** 每个模板独立保存的一份草稿；revision 用作 IndexedDB 乐观锁版本号。 */
export interface QuickDraft {
  schemaVersion: 2;
  templateId: TemplateId;
  definitionVersion: 1;
  layoutVersion: 1;
  revision: number;
  updatedAt: string;
  content: QuickContent;
}
// 记录键名禁止原型污染相关的特殊键，避免 JSON 还原后污染对象原型。
const key = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => !["__proto__", "prototype", "constructor"].includes(s));
const entry = z
  .object({
    id: key,
    groupId: z.enum(["basic", "transaction", "other"]),
    label: z.string().max(200),
    value: z.string().max(30000),
    visible: z.boolean(),
  })
  .strict();
const styleContent = z
  .object({
    fields: z.record(
      key,
      z.union([z.string().max(30000), z.number().finite(), z.boolean()]),
    ),
    iconSides: z.record(key, z.enum(["left", "right"])).optional(),
    visibility: z.record(key, z.boolean()),
    listOrder: z.record(key, z.array(key)),
    customEntries: z.array(entry).max(300),
    assets: z.record(
      key,
      z
        .object({
          source: z.enum(["builtin", "local"]),
          id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        })
        .strict(),
    ),
  })
  .strict();
const schema = z
  .object({
    schemaVersion: z.literal(2),
    templateId: z.enum(templateIds),
    definitionVersion: z.literal(1),
    layoutVersion: z.literal(1),
    revision: z.number().int().nonnegative(),
    updatedAt: z.string().datetime(),
    content: styleContent
      .extend({
        style: z.enum(styles).optional(),
        savedStyles: z
          .object({
            "merchant-payment": styleContent.optional(),
            "qr-bill": styleContent.optional(),
            "qr-detail": styleContent.optional(),
            legacy: styleContent.optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
  })
  .strict();
function sameKeys(a: object, b: object) {
  const x = Object.keys(a).sort(),
    y = Object.keys(b).sort();
  return JSON.stringify(x) === JSON.stringify(y);
}
/**
 * 单个字段的业务校验，返回错误文案或 undefined（合法）。
 * 只允许模板定义中登记过的字段；图片字段走 stageImage 单独处理，不在这里改值。
 */
export function fieldError(
  templateId: TemplateId,
  id: string,
  value: FieldValue,
  style?: WechatStyle,
): string | undefined {
  const f = getDefinition(templateId, style).fields.find((f) => f.id === id);
  if (!f || f.control === "image") return "未知字段";
  // 开关字段只接受布尔值。
  if (f.control === "toggle")
    return typeof value === "boolean" ? undefined : "需要开关值";
  // 数字字段要求有限数字且在模板声明的上下界内。Battery 上限为 100，其余为 1e12。
  if (f.control === "number")
    return typeof value === "number" &&
      Number.isFinite(value) &&
      value >= (f.min ?? 0) &&
      value <= (f.max ?? 1e12)
      ? undefined
      : "数字超出有效范围";
  if (typeof value !== "string") return "需要文本";
  if (value.length > 30000) return "内容最多 30000 字符";
  // 金额字段限制为最多 12 位整数、2 位小数。
  if (f.control === "amount" && !/^\d{1,12}(\.\d{1,2})?$/.test(value))
    return "请输入有效金额（最多两位小数）";
  if (f.control === "select" && !f.options?.includes(value)) return "选项无效";
  // 状态栏时间：00:00 至 23:59。
  if (id === "statusbar.time" && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(value))
    return "时间格式为 00:00 至 23:59";
  // 账单日期时间：格式正确后还要构造 Date 反查一遍，拒绝 2 月 30 日这类不存在的日期。
  if (id === "bill.time.value" || id === "details.time.value") {
    const parts = value.match(
      /^(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})日? (\d{1,2}):(\d{2})(?::(\d{2}))?$/,
    );
    if (!parts) return "请输入完整日期和时间";
    const [, year, month, day, hour, minute, second = "0"] = parts;
    const date = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    );
    if (
      date.getFullYear() !== Number(year) ||
      date.getMonth() !== Number(month) - 1 ||
      date.getDate() !== Number(day) ||
      Number(hour) > 23 ||
      Number(minute) > 59 ||
      Number(second) > 59
    )
      return "日期或时间无效";
  }
  return undefined;
}
/**
 * 完整校验一份草稿：
 * 1. Zod 检查基础类型与 schemaVersion 等版本号；
 * 2. 字段/显隐/素材/顺序的键集合必须与模板默认值完全一致（白名单）；
 * 3. 逐字段业务校验；
 * 4. 自定义条目 ID 唯一，每组最多 100 条；
 * 5. listOrder 不能有重复，且成员集合不能跨组或遗漏。
 */
export function validateQuickDraft(value: unknown): QuickDraft {
  const d = schema.parse(value) as QuickDraft,
    c = d.content,
    def = getDefinition(d.templateId, c.style ?? "legacy"),
    base = def.defaults;
  if (d.templateId === "wechat-details") {
    c.style ??= "legacy";
    for (const [style, content] of Object.entries(c.savedStyles ?? {})) {
      if (style === c.style || !content) throw new Error("样式快照无效");
      const restored = validateQuickDraft({
        ...d,
        content: { ...content, style },
      });
      if (!content.iconSides) {
        const { style: _, ...normalized } = restored.content;
        c.savedStyles![style as WechatStyle] = normalized;
      }
    }
  } else if (c.style || c.savedStyles) throw new Error("样式与模板不匹配");
  if (!c.iconSides) {
    const list = "statusbar.icons",
      old = c.listOrder[list];
    const legacy = [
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
    ];
    if (
      base.visibility.statusbar &&
      (!old ||
        old.length !== legacy.length ||
        legacy.some((id) => !old.includes(id)))
    )
      throw new Error("旧状态栏顺序无效");
    c.iconSides = { ...base.iconSides };
    c.visibility.statusbar = base.visibility.statusbar;
    const prior = old ?? [];
    c.listOrder[list] = [
      ...prior.filter((id) => base.iconSides[id] === "left"),
      ...prior.filter((id) => base.iconSides[id] === "right").reverse(),
      ...base.listOrder[list].filter((id) => !prior.includes(id)),
    ];
    for (const id of base.listOrder[list])
      if (!prior.includes(id)) {
        const k = "statusbar." + id;
        c.visibility[k] = base.visibility[k];
        c.assets[k + ".assetId"] = base.assets[k + ".assetId"];
      }
    if (!old)
      for (const [id, v] of Object.entries(base.fields))
        if (id.startsWith("statusbar.")) c.fields[id] = v;
  }
  if (!sameKeys(c.iconSides, base.iconSides)) throw new Error("状态栏位置无效");
  if (
    !sameKeys(c.fields, base.fields) ||
    !sameKeys(c.visibility, base.visibility) ||
    !sameKeys(c.assets, base.assets) ||
    !sameKeys(c.listOrder, base.listOrder)
  )
    throw new Error("草稿包含未知或缺失字段");
  for (const [id, v] of Object.entries(c.fields)) {
    const error = fieldError(d.templateId, id, v, c.style);
    if (error) throw new Error(`${id}: ${error}`);
  }
  const ids = new Set<string>();
  for (const e of c.customEntries) {
    if (ids.has(e.id)) throw new Error("条目 ID 重复");
    ids.add(e.id);
  }
  for (const group of ["basic", "transaction", "other"] as const) {
    if (c.customEntries.filter((e) => e.groupId === group).length > 100)
      throw new Error("每组最多 100 条");
  }
  for (const [id, order] of Object.entries(c.listOrder)) {
    // 自定义列表的合法成员来自同组 customEntries；预置列表必须与模板默认成员集合一致。
    const expected = id.endsWith(".custom")
      ? c.customEntries
          .filter((e) => e.groupId === id.split(".")[0])
          .map((e) => e.id)
      : base.listOrder[id];
    if (
      new Set(order).size !== order.length ||
      JSON.stringify([...order].sort()) !== JSON.stringify([...expected].sort())
    )
      throw new Error("条目顺序无效或跨组");
  }
  return d;
}
/** 用模板默认内容创建一份全新的草稿（深拷贝，多个模板之间互相独立）。 */
export function createQuickDraft(templateId: TemplateId): QuickDraft {
  const definition = getDefinition(templateId);
  return {
    schemaVersion: 2,
    templateId,
    definitionVersion: 1,
    layoutVersion: 1,
    revision: 0,
    updatedAt: new Date().toISOString(),
    content: structuredClone(definition.defaults),
  };
}
export function switchWechatStyle(
  current: QuickContent,
  target: WechatStyle,
): QuickContent {
  const { style = "legacy", savedStyles = {}, ...active } = current;
  if (style === target) return current;
  const saved = { ...savedStyles, [style]: active };
  // 离开扫码页时同步另一份已存在的扫码快照，避免经原版或商家页切回后读到旧值。
  function copyPayment(from: StyleContent, to: StyleContent) {
    for (const id of Object.keys(to.fields))
      if (
        id === "merchant.text" ||
        id === "amount.text" ||
        id.startsWith("bill.")
      )
        to.fields[id] = from.fields[id];
  }
  if (style.startsWith("qr-")) {
    const other = style === "qr-detail" ? "qr-bill" : "qr-detail";
    const previous = saved[other];
    if (previous) {
      saved[other] = { ...previous, fields: { ...previous.fields } };
      copyPayment(active, saved[other]!);
    }
  }
  const next: QuickContent = structuredClone(
    saved[target] ?? getDefinition("wechat-details", target).defaults,
  );
  delete saved[target];
  if (target.startsWith("qr-")) {
    const shared = style.startsWith("qr-")
      ? active
      : saved[target === "qr-detail" ? "qr-bill" : "qr-detail"];
    if (shared) copyPayment(shared, next);
  }
  return { ...next, style: target, savedStyles: saved };
}
