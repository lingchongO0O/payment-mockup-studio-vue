import type { TemplateDefinition } from "./definitions";
import type { QuickContent, GroupId } from "./model";
export const clockFields = [
  "statusbar.time",
  "bill.time.value",
  "details.time.value",
];
export function clockValue(
  value: string,
  short: boolean,
  delta?: number,
  now = new Date(),
) {
  const parts = value.match(/\d+/g)?.map(Number) ?? [];
  const [y, m, d, h, min, sec = 0] = short ? [2000, 1, 1, ...parts] : parts;
  const date =
    delta === undefined ? now : new Date(y, m - 1, d, h, min + delta, sec);
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = pad(date.getHours()) + ":" + pad(date.getMinutes());
  if (short) return time;
  const year = date.getFullYear(),
    month = pad(date.getMonth() + 1),
    day = pad(date.getDate());
  const prefix = value.includes("年")
    ? year + "年" + month + "月" + day + "日"
    : [year, month, day].join("-");
  return (
    prefix +
    " " +
    time +
    (parts.length === 5 ? "" : ":" + pad(date.getSeconds()))
  );
}
/** 保留自定义条目和其他样式快照。 */
export function restorePanel(
  content: QuickContent,
  def: TemplateDefinition,
  panel: GroupId | "statusbar",
) {
  const next = structuredClone(content),
    base = def.defaults;
  const nodes = new Set<string>();
  for (const f of def.fields) {
    if ((f.nodeId === "statusbar" ? "statusbar" : f.groupId) !== panel)
      continue;
    nodes.add(f.nodeId);
    if (f.control === "image")
      next.assets[f.id] = structuredClone(base.assets[f.id]);
    else next.fields[f.id] = base.fields[f.id];
  }
  for (const [key, v] of Object.entries(base.visibility))
    if (nodes.has(key.split(".")[0])) next.visibility[key] = v;
  for (const [key, v] of Object.entries(base.listOrder))
    if (nodes.has(key.split(".")[0]) && !key.endsWith(".custom"))
      next.listOrder[key] = [...v];
  if (panel === "statusbar") next.iconSides = { ...base.iconSides };
  return next;
}
