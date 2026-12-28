<script setup lang="ts">
import { computed } from "vue";
import type { CSSProperties } from "vue";
import type { DesignNode } from "../../../types/design";
import { billRows, type Measure } from "../../editor/layout";
const props = defineProps<{
  node: DesignNode;
  assets?: Record<string, string>;
  measure?: Measure;
}>();
const p = computed(() => props.node.props);
const assets = computed(() => props.assets ?? {});
const rows = computed(() => billRows(props.node, props.measure));
const labelFontSize = computed(
  () => `${p.value.presentation === "wechat" ? 39 : p.value.fontSize}px`,
);
const noteFontSize = computed(() =>
  p.value.presentation === "wechat" ? `${p.value.fontSize}px` : "0.9em",
);
const labelColor = computed(() =>
  p.value.color === "#ffffff" ? "#ffffff" : "#999999",
);
</script>
<template>
  <div :style="{ position: 'relative' }">
    <div
      v-for="row in rows"
      :key="row.item.id"
      :style="{
        position: 'absolute',
        top: `${row.y}px`,
        left: '0px',
        right: '0px',
        display: 'flex',
        gap: '0px',
        lineHeight: p.lineHeight,
      }"
    >
      <span
        :data-field="node.id + '.' + row.item.id + '.label'"
        v-if="row.item.kind !== 'barcode'"
        :style="{
          width: `${Number(p.labelWidth)}px`,
          flexShrink: 0,
          color: labelColor,
          fontSize: labelFontSize,
        }"
        >{{ row.item.label }}</span
      >
      <div
        :data-field="node.id + '.' + row.item.id + '.value'"
        :style="{ flex: 1 }"
      >
        <template v-if="row.item.kind === 'barcode'">
          <div :style="{ width: '100%', textAlign: 'center' }">
            <img
              v-if="row.item.assetId && assets[row.item.assetId]"
              :src="assets[row.item.assetId]"
              :style="{ width: '720px', height: '195px', objectFit: 'contain' }"
            />
            <div :style="{ fontSize: '38px', color: '#999999' }">
              {{ row.item.value }}
            </div>
          </div>
        </template>
        <template v-else-if="row.item.kind === 'recharge'">
          <div
            :style="{
              marginTop: '55px',
              background: '#f6f7fa',
              borderRadius: '28px',
              padding: '28px',
              height: '308px',
            }"
          >
            <div>{{ row.item.value }}</div>
            <div
              :style="{
                display: 'flex',
                gap: '28px',
                alignItems: 'center',
                marginTop: '25px',
              }"
            >
              <img
                v-if="row.item.assetId && assets[row.item.assetId]"
                :src="assets[row.item.assetId]"
                :style="{
                  width: '140px',
                  height: '140px',
                  objectFit: 'contain',
                }"
              />
              <span
                v-else
                :style="{
                  width: '140px',
                  height: '140px',
                  background: '#e4f4fb',
                  color: '#2384c4',
                  display: 'grid',
                  placeItems: 'center',
                }"
                >话费</span
              >
              <span :data-field="node.id + '.' + row.item.id + '.note'">{{
                row.item.note
              }}</span>
            </div>
          </div>
        </template>
        <template v-else-if="row.item.kind === 'reward'">
          <span
            :style="{
              padding: '12px 30px',
              background: '#fff0df',
              borderRadius: '43px',
              color: '#f46b16',
              fontSize: '40px',
            }"
            >◉ {{ row.item.value }}</span
          >
        </template>
        <template v-else>
          <div
            :style="{ textAlign: p.valueAlign as CSSProperties['textAlign'] }"
          >
            <div v-for="(line, index) in row.lines" :key="index">
              {{ line || "\u00a0" }}
            </div>
            <div
              :data-field="node.id + '.' + row.item.id + '.note'"
              v-for="(line, index) in row.noteLines"
              :key="index"
              :style="{ color: '#999999', fontSize: noteFontSize }"
            >
              {{ line }}
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
