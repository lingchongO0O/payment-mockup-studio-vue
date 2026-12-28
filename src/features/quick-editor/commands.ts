import { getDefinition } from "./definitions";
import type { Item } from "../../types/design";
import { budgets } from "../../types/design";
import {
  createQuickDraft,
  validateQuickDraft,
  type QuickContent,
  type GroupId,
  type TemplateId,
  type FieldValue,
  type CustomEntry,
} from "./model";

/**
 * 编辑命令与撤销/重做历史。
 *
 * applyQuickCommand 采用“不可变更新”思路：复制当前内容 → 应用修改 → 整体校验，
 * 校验失败直接抛错，保证内存中永远不会出现非法草稿。
 */
export type Zone = "left" | "right" | "available";
export function zoneOf(c: QuickContent, id: string): Zone {
  return c.visibility["statusbar." + id] ? c.iconSides[id] : "available";
}
export type QuickCommand =
  | { type: "place"; id: string; zone: Zone; before?: string }
  | { type: "resetBar" }
  | { type: "add"; groupId: GroupId; id?: string }
  | {
      type: "entry";
      id: string;
      patch: Partial<Pick<CustomEntry, "label" | "value" | "visible">>;
    }
  | { type: "remove"; id: string }
  | { type: "move"; listId: string; id: string; index: number }
  | { type: "field"; id: string; value: FieldValue }
  | { type: "visibility"; id: string; value: boolean };
export function applyQuickCommand(
  content: QuickContent,
  command: QuickCommand,
  templateId: TemplateId,
): QuickContent {
  const c = structuredClone(content);
  if (command.type === "place") {
    const { id, zone, before } = command,
      order = c.listOrder["statusbar.icons"];
    if (!order.includes(id) || id === before) throw new Error("图标无效");
    order.splice(order.indexOf(id), 1);
    const index = before === undefined ? order.length : order.indexOf(before);
    if (index < 0 || (before && zoneOf(c, before) !== zone))
      throw new Error("位置无效");
    order.splice(index, 0, id);
    c.visibility["statusbar." + id] = zone !== "available";
    if (zone !== "available") {
      c.iconSides[id] = zone;
      const p = getDefinition(templateId, c.style).document.components.find(
        (n) => n.type === "StatusBar",
      )!.props;
      const icons = (p.icons as Item[]).filter(
        (i) => c.visibility["statusbar." + i.id],
      );
      const total = icons.reduce(
        (w, i) =>
          w +
          Number(p.iconGap) +
          (Number(
            c.iconSides[i.id] === "right" ? p.signalHeight : p.iconHeight,
          ) *
            (i.imageWidth ?? 36)) /
            (i.imageHeight ?? 36),
        0,
      );
      if (total > Number(p.batteryX) - Number(p.rightGap) - Number(p.iconStart))
        throw new Error("状态栏空间不足，请先移除部分图标");
    }
  } else if (command.type === "resetBar") {
    const base = structuredClone(getDefinition(templateId, c.style).defaults);
    c.iconSides = base.iconSides;
    c.listOrder["statusbar.icons"] = base.listOrder["statusbar.icons"];
    for (const id of Object.keys(base.visibility))
      if (id === "statusbar" || id.startsWith("statusbar."))
        c.visibility[id] = base.visibility[id];
    for (const id of Object.keys(base.assets))
      if (id.startsWith("statusbar.")) c.assets[id] = base.assets[id];
  } else if (command.type === "add") {
    // 新增自定义条目：同时插入条目数组和对应分组的自定义列表顺序。
    const id = command.id ?? crypto.randomUUID();
    c.customEntries.push({
      id,
      groupId: command.groupId,
      label: "",
      value: "",
      visible: true,
    });
    c.listOrder[`${command.groupId}.custom`].push(id);
  } else if (command.type === "entry" || command.type === "remove") {
    const e = c.customEntries.find((e) => e.id === command.id);
    if (!e) throw new Error("条目不存在");
    if (command.type === "entry") Object.assign(e, command.patch);
    else {
      c.customEntries = c.customEntries.filter(
        (item) => item.id !== command.id,
      );
      c.listOrder[`${e.groupId}.custom`] = c.listOrder[
        `${e.groupId}.custom`
      ].filter((id) => id !== e.id);
    }
  } else if (command.type === "move") {
    // 列表内排序：先校验成员存在且目标下标合法，再取出并插入到新位置。
    const order = c.listOrder[command.listId];
    if (
      !order ||
      !order.includes(command.id) ||
      !Number.isInteger(command.index) ||
      command.index < 0 ||
      command.index >= order.length
    )
      throw new Error("排序成员或位置无效");
    order.splice(order.indexOf(command.id), 1);
    order.splice(command.index, 0, command.id);
  } else if (command.type === "field") c.fields[command.id] = command.value;
  else c.visibility[command.id] = command.value;
  // 用模板默认信封包住修改后的 content 再整体校验，防止出现未知字段/非法排序。
  return validateQuickDraft({ ...createQuickDraft(templateId), content: c })
    .content;
}
/**
 * 内存中的撤销/重做栈（只存在于当前会话，刷新或切换模板后重置）。
 * 同时受“最多 100 步”和“历史快照总字节约 20MiB”两个预算约束，超限时丢弃最旧的快照。
 */
export class QuickHistory {
  // 历史快照仅按引用移动，撤销和重做时沿用已计算的 UTF-8 大小。
  private readonly sizes = new WeakMap<QuickContent, number>();
  private readonly encoder = new TextEncoder();
  private snapshotBytes(snapshot: QuickContent) {
    let size = this.sizes.get(snapshot);
    if (size === undefined) {
      size = this.encoder.encode(JSON.stringify(snapshot)).byteLength;
      this.sizes.set(snapshot, size);
    }
    return size;
  }
  past: QuickContent[] = [];
  future: QuickContent[] = [];
  constructor(public present: QuickContent) {}
  commit(next: QuickContent) {
    // 内容没变化就不产生历史记录（避免无意义的撤销点）。
    if (JSON.stringify(next) === JSON.stringify(this.present)) return;
    this.past.push(structuredClone(this.present));
    this.present = structuredClone(next);
    // 产生新分支后清空重做栈。
    this.future = [];
    let bytes = 0;
    this.past = this.past.slice(-budgets.history);
    // 从最新往回累加字节数，超出预算就截掉更旧的部分。
    for (let i = this.past.length - 1; i >= 0; i--) {
      bytes += this.snapshotBytes(this.past[i]);
      if (bytes > budgets.historyBytes) {
        this.past.splice(0, i + 1);
        break;
      }
    }
  }
  undo() {
    const p = this.past.pop();
    if (p) {
      this.future.push(this.present);
      this.present = p;
    }
    return this.present;
  }
  redo() {
    const p = this.future.pop();
    if (p) {
      this.past.push(this.present);
      this.present = p;
    }
    return this.present;
  }
}
