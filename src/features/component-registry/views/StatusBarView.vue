<script setup lang="ts">
import { computed } from "vue";
import type { DesignNode, Item } from "../../../types/design";
import type { Measure } from "../../editor/layout";
const props = defineProps<{
  node: DesignNode;
  assets?: Record<string, string>;
  measure?: Measure;
}>();
const p = computed(() => props.node.props);
const assets = computed(() => props.assets ?? {});
const placed = computed(() => {
  const icons = ((p.value.icons as Item[]) ?? []).filter((i) => i.visible);
  let left = Number(p.value.iconStart);
  let right = Number(p.value.batteryX) - Number(p.value.rightGap);
  return icons.map((i) => {
    const h =
      i.side === "right"
        ? Number(p.value.signalHeight)
        : Number(p.value.iconHeight);
    const w = (h * (i.imageWidth ?? 36)) / (i.imageHeight ?? 36);
    const x = i.side === "right" ? (right -= w) : left;
    if (i.side === "right") right -= Number(p.value.iconGap);
    else left += w + Number(p.value.iconGap);
    return { i, h, w, x };
  });
});
</script>
<template>
  <!-- Vue 的内联样式不会给数字自动补 px，因此这里的几何值全部写成带单位的字符串。 -->
  <div :style="{ position: 'relative', height: '100%', padding: '0px' }">
    <span
      data-field="statusbar.time"
      :style="{
        position: 'absolute',
        left: `${Number(p.timeX)}px`,
        top: `${Number(p.baseline)}px`,
        transform: 'translateY(-50%)',
        lineHeight: 1,
      }"
      >{{ String(p.time) }}</span
    >
    <span
      v-for="{ i, h, w, x } in placed"
      :key="i.id"
      :style="{
        position: 'absolute',
        left: `${x}px`,
        top: `${Number(p.baseline) - h / 2}px`,
        width: `${w}px`,
        height: `${h}px`,
        fontSize: `${h}px`,
        lineHeight: 1,
      }"
    >
      <template v-if="i.assetId"
        ><img
          v-if="assets[i.assetId]"
          :src="assets[i.assetId]"
          :style="{ width: `${w}px`, height: `${h}px` }"
      /></template>
      <template v-else>{{ i.value }}</template>
    </span>
    <span
      data-field="statusbar.battery"
      :style="{
        position: 'absolute',
        left: `${Number(p.batteryX)}px`,
        top: `${Number(p.baseline) - Number(p.batteryHeight) / 2}px`,
        width: `${Number(p.batteryWidth)}px`,
        height: `${Number(p.batteryHeight)}px`,
        border: p.batteryOutline ? '3px solid currentColor' : undefined,
        borderRadius: '8px',
        padding: p.batteryOutline ? '3px' : '4px',
        display: 'flex',
      }"
    >
      <span
        :style="{
          width: `${Number(p.battery)}%`,
          background: 'currentColor',
          height: '100%',
          borderRadius: '5px',
        }"
      ></span>
      <small
        v-if="p.showBatteryNumber"
        :style="{
          position: 'absolute',
          inset: '0',
          fontSize: '23px',
          textAlign: 'center',
        }"
        >{{ String(p.battery) }}</small
      >
    </span>
  </div>
</template>
