<script setup lang="ts">
import { computed, type CSSProperties } from "vue";
import type { DesignNode, Item } from "../../../types/design";
import type { Measure } from "../../editor/layout";
const props = defineProps<{
  node: DesignNode;
  assets?: Record<string, string>;
  measure?: Measure;
}>();
const p = computed(() => props.node.props);
const actions = computed(() =>
  ((p.value.items as Item[]) ?? []).filter((i) => i.visible),
);
function text(
  value: unknown,
  x: number,
  y: number,
  size = 42,
  color = "#333333",
  align: "left" | "right" = "left",
): CSSProperties {
  void value;
  return {
    position: "absolute",
    left: align === "right" ? undefined : `${x}px`,
    right: align === "right" ? `${props.node.width - x}px` : undefined,
    top: `${y - size * 0.675}px`,
    fontSize: `${size}px`,
    color,
    textAlign: align,
    lineHeight: 1.35,
  };
}
</script>
<template>
  <div :style="{ position: 'relative', height: '100%' }">
    <div :data-field="node.id + '.title'" :style="text(p.title, 40, 90, 46)">
      {{ String(p.title) }}
    </div>
    <div
      :data-field="node.id + '.stickerText'"
      :style="{
        position: 'absolute',
        right: '25px',
        top: '40px',
        borderRadius: '42px',
        background: '#dbf7ff',
        padding: '25px 35px',
        fontSize: '34px',
      }"
    >
      {{ String(p.stickerText) }} ›
    </div>
    <div :style="text('账单分类', 40, 245)">账单分类</div>
    <div
      :data-field="node.id + '.billCategory'"
      :style="text(`${p.billCategory} ›`, 1110, 245, 42, '#999999', 'right')"
    >
      {{ String(p.billCategory) }} ›
    </div>
    <div :style="text('标签', 40, 378)">标签</div>
    <div
      :data-field="node.id + '.billTag'"
      :style="text(`${p.billTag} ›`, 1110, 378, 42, '#999999', 'right')"
    >
      {{ String(p.billTag) }} ›
    </div>
    <div
      :style="{
        position: 'absolute',
        left: '40px',
        right: '36px',
        top: '445px',
        height: '133px',
        borderRadius: '28px',
        background: '#f6f7fa',
        display: 'flex',
        alignItems: 'center',
        padding: '35px',
        fontSize: '40px',
      }"
    >
      {{
        p.scenario === "recharge"
          ? "为您推荐     话费 ＋"
          : "▣  使用记账本，查看自定义分类、标签统计"
      }}
      ›
    </div>
    <div :style="text('计入收支', 40, 680)">计入收支</div>
    <span
      :data-field="node.id + '.includeInBudget'"
      :style="{
        position: 'absolute',
        right: '36px',
        top: '648px',
        width: '97px',
        height: '60px',
        borderRadius: '30px',
        background: p.includeInBudget ? '#1677ff' : '#d5d7da',
      }"
    >
      <span
        :style="{
          position: 'absolute',
          left: p.includeInBudget ? '43px' : '6px',
          top: '6px',
          width: '48px',
          height: '48px',
          borderRadius: '50%',
          background: '#ffffff',
        }"
      ></span>
    </span>
    <div :style="text('备注', 40, 810)">备注</div>
    <div
      :data-field="node.id + '.billRemark'"
      :style="text(`${p.billRemark} ›`, 1110, 810, 42, '#999999', 'right')"
    >
      {{ String(p.billRemark) }} ›
    </div>
    <div
      :style="{
        position: 'absolute',
        top: '865px',
        left: '40px',
        right: '36px',
        height: '2px',
        background: '#e4e4e4',
      }"
    ></div>
    <div
      v-for="(i, index) in actions"
      :key="i.id"
      :data-field="node.id + '.' + i.id + '.label'"
      :style="{
        position: 'absolute',
        left: `${40 + (index % 2) * 540}px`,
        top: `${925 + Math.floor(index / 2) * 114}px`,
        fontSize: '42px',
        color: '#153f72',
      }"
    >
      ▯　{{ i.label }}
    </div>
  </div>
</template>
