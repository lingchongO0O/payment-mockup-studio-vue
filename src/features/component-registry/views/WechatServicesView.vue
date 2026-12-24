<script setup lang="ts">
import { computed } from "vue";
import type { DesignNode, Item } from "../../../types/design";
import type { Measure } from "../../editor/layout";
const props = defineProps<{
  node: DesignNode;
  assets?: Record<string, string>;
  measure?: Measure;
}>();
const assets = computed(() => props.assets ?? {});
const item = computed(() =>
  ((props.node.props.items as Item[]) ?? []).find((i) => i.visible),
);
</script>
<template>
  <div :style="{ position: 'relative', height: '100%', background: '#ffffff' }">
    <div
      :style="{
        height: '26px',
        background: '#eeeeee',
        borderTop: '2px solid #e5e5e5',
        borderBottom: '2px solid #e5e5e5',
      }"
    ></div>
    <div
      :style="{
        margin: '70px 95px 0',
        height: '110px',
        fontSize: '44px',
        borderBottom: '2px solid #e5e5e5',
      }"
    >
      {{ String(node.props.title) }}
    </div>
    <img
      v-if="item?.assetId && assets[item.assetId]"
      :src="assets[item.assetId]"
      :style="{
        position: 'absolute',
        top: '205px',
        left: 0,
        width: '1290px',
        height: '587px',
      }"
    />
  </div>
</template>
