<script setup lang="ts">
import { computed } from "vue";
import type { QuickSceneRow } from "./scene";
const props = defineProps<{
  row: QuickSceneRow;
  nodeId?: string;
  fixedLabel?: boolean;
}>();
const r = computed(() => props.row);
function field(key: string) {
  return (props.nodeId ?? "custom") + "." + r.value.id + "." + key;
}
const both = computed(
  () => !!r.value.labelLines.length && !!r.value.valueLines.length,
);
const rowStyle = computed(() => ({
  position: "absolute" as const,
  left: `${r.value.x}px`,
  top: `${r.value.y}px`,
  width: `${r.value.width}px`,
  height: `${r.value.height}px`,
  boxSizing: "border-box" as const,
  padding: `${r.value.padding}px 0`,
  display: "flex",
  fontFamily: `"${r.value.fontFamily}", "Microsoft YaHei", sans-serif`,
  fontSize: `${r.value.fontSize}px`,
  lineHeight: `${r.value.lineHeight}px`,
  fontWeight: 400,
  color: r.value.color,
  background: r.value.background,
  whiteSpace: "pre" as const,
  overflow: "visible",
}));
</script>
<template>
  <div :data-entry-id="r.id" :data-group-id="r.groupId" :style="rowStyle">
    <div
      v-if="r.labelLines.length > 0"
      :data-field="field(fixedLabel ? 'value' : 'label')"
      :style="{
        width: `${both ? r.labelWidth : r.width}px`,
        flexShrink: 0,
        color: r.labelColor,
      }"
    >
      <div v-for="(v, i) in r.labelLines" :key="i">{{ v || "\u00a0" }}</div>
    </div>
    <div
      v-if="r.valueLines.length > 0 || r.noteLines.length > 0"
      :data-field="field('value')"
      :style="{ flex: 1, textAlign: r.valueAlign }"
    >
      <div v-for="(v, i) in r.valueLines" :key="i">{{ v || "\u00a0" }}</div>
      <div
        v-if="r.noteLines.length > 0"
        :data-field="field('note')"
        :style="{ color: '#999999' }"
      >
        <div v-for="(v, i) in r.noteLines" :key="i">{{ v || "\u00a0" }}</div>
      </div>
    </div>
  </div>
</template>
