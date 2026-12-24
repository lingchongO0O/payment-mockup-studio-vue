import type { CSSProperties } from "vue";
import {
  propSchemas,
  createNode,
  type DesignNode,
  type NodeType,
} from "../../types/design";
import type { Measure } from "../editor/layout";

/** 节点元数据与纯样式工具。这里不保存组件引用：渲染由 NodeContent.vue 负责。 */
const names: Record<NodeType, [string, string, string]> = {
  Text: ["文本", "基础", "T"],
  Image: ["图片", "基础", "▧"],
  Container: ["容器", "基础", "□"],
  Divider: ["分割线", "基础", "—"],
  Header: ["顶部导航", "导航", "↔"],
  Amount: ["金额", "展示", "¥"],
  Status: ["状态", "展示", "✓"],
  InfoCard: ["信息卡片", "信息", "▤"],
  StatusBar: ["状态栏", "导航", "▂"],
  BillDetails: ["账单条目", "信息", "≡"],
  RewardList: ["奖励列表", "信息", "◇"],
};
export const registry = Object.fromEntries(
  (Object.keys(propSchemas) as NodeType[]).map((type) => [
    type,
    {
      type,
      name: names[type][0],
      category: names[type][1],
      icon: names[type][2],
      schema: propSchemas[type],
      defaults: createNode(type).props,
    },
  ]),
) as Record<
  NodeType,
  {
    type: NodeType;
    name: string;
    category: string;
    icon: string;
    schema: (typeof propSchemas)[NodeType];
    defaults: DesignNode["props"];
  }
>;
export function nodeStyle(n: DesignNode): CSSProperties {
  const p = n.props;
  return {
    fontFamily: `"${p.fontFamily}", "Microsoft YaHei", sans-serif`,
    color: p.color,
    background: p.background,
    // Vue 不会像 React 那样给内联样式中的数字自动补 px；尺寸必须显式带单位。
    fontSize: `${p.fontSize}px`,
    fontWeight: p.fontWeight,
    textAlign: p.align,
    lineHeight: p.lineHeight,
    borderRadius: `${p.radius}px`,
    padding: `${p.padding}px`,
    margin: `${p.margin}px`,
    border: `${p.borderWidth}px solid ${p.borderColor}`,
    boxSizing: "border-box",
    overflow: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };
}
export type { Measure };
