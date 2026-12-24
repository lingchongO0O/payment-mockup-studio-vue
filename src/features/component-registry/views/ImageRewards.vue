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
const items = computed(() => {
  const visible = ((p.value.items as Item[]) ?? []).filter((i) => i.visible);
  return p.value.displayMode === "single-image" ? visible.slice(0, 1) : visible;
});
function height(i: Item) {
  return (
    (props.node.width * (i.imageHeight ?? 160)) /
    (i.imageWidth ?? props.node.width)
  );
}
</script>
<template>
  <div>
    <div
      v-for="i in items"
      :key="i.id"
      :style="{ height: `${height(i)}px`, marginBottom: `${Number(p.gap)}px` }"
    >
      <img
        v-if="i.assetId && assets[i.assetId]"
        :src="assets[i.assetId]"
        :style="{ width: '100%', height: '100%', objectFit: 'contain' }"
      />
    </div>
  </div>
</template>
