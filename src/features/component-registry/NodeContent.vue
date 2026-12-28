<script setup lang="ts">
import { computed } from "vue";
import type { DesignNode, Item } from "../../types/design";
import type { Measure } from "../editor/layout";
import StatusBarView from "./views/StatusBarView.vue";
import ImageRewards from "./views/ImageRewards.vue";
import BillView from "./views/BillView.vue";
import ManagementView from "./views/ManagementView.vue";
import WechatServicesView from "./views/WechatServicesView.vue";

const props = withDefaults(
  defineProps<{
    node: DesignNode;
    assets?: Record<string, string>;
    measure?: Measure;
  }>(),
  { assets: () => ({}) },
);
const p = computed(() => props.node.props);
const items = computed(() => (p.value.items ?? p.value.icons ?? []) as Item[]);
const amountStyle = computed(() => ({
  display: "flex",
  justifyContent:
    p.value.align === "left"
      ? "flex-start"
      : p.value.align === "right"
        ? "flex-end"
        : "center",
  alignItems: "baseline",
  gap: "8px",
  fontVariantNumeric: "tabular-nums",
}));
const amountText = computed(() =>
  p.value.deductionEnabled && Number.isFinite(Number(p.value.text))
    ? (Number(p.value.text) - Number(p.value.deductionAmount)).toFixed(2)
    : String(p.value.text),
);
</script>
<template>
  <template v-if="node.type === 'Text'"
    >{{ String(p.text) }}{{ p.arrow ? " ›" : "" }}</template
  >
  <template v-else-if="node.type === 'Image'">
    <img
      v-if="p.assetId && assets[String(p.assetId)]"
      :draggable="false"
      :src="assets[String(p.assetId)]"
      :style="{
        width: '100%',
        height: '100%',
        objectFit: p.fit as any,
        objectPosition: 'top left',
      }"
    />
  </template>
  <template v-else-if="node.type === 'Header'">
    <div
      :style="{
        display: 'flex',
        alignItems: 'center',
        height: '100%',
        gap: '30px',
      }"
    >
      <span>{{ p.back ? "‹" : "" }}</span>
      <span
        :data-field="node.id + '.text'"
        :style="{ flex: 1, textAlign: p.align === 'left' ? 'left' : 'center' }"
        >{{ String(p.text) }}</span
      >
      <span :data-field="node.id + '.trailing'">{{ String(p.trailing) }}</span>
    </div>
  </template>
  <template v-else-if="node.type === 'Amount'">
    <div :style="amountStyle">
      <span :data-field="node.id + '.currency'" :style="{ fontSize: '0.7em' }">
        <img
          v-if="p.currencyAssetId && assets[String(p.currencyAssetId)]"
          :src="assets[String(p.currencyAssetId)]"
          :style="{ width: '90px', height: '90px' }"
        />
        <template v-else>{{ String(p.currency) }}</template>
      </span>
      <span :data-field="node.id + '.text'">{{ amountText }}</span>
      <span
        v-if="p.deduction"
        :data-field="node.id + '.deductionAmount'"
        :style="{ fontSize: '0.3em' }"
        >立减 {{ String(p.deduction) }}</span
      >
    </div>
  </template>
  <template v-else-if="node.type === 'Status'">
    <div
      :style="{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        gap: '24px',
      }"
    >
      <span
        v-if="p.symbol === 'check'"
        :style="{
          borderRadius: '50%',
          border: '4px solid currentColor',
          width: '64px',
          height: '64px',
          lineHeight: '60px',
          fontSize: '44px',
        }"
        >✓</span
      >
      {{ String(p.text) }}
    </div>
  </template>
  <StatusBarView
    v-else-if="node.type === 'StatusBar'"
    :node="node"
    :assets="assets"
  />
  <BillView
    v-else-if="node.type === 'BillDetails'"
    :node="node"
    :assets="assets"
    :measure="measure"
  />
  <template v-else-if="node.type === 'InfoCard'">
    <div v-if="p.presentation === 'note'">
      <div
        v-for="i in items.filter((entry) => entry.visible)"
        :key="i.id"
        :data-field="node.id + '.' + i.id + (i.assetId ? '.assetId' : '.value')"
      >
        {{ i.value }}
      </div>
    </div>
    <WechatServicesView
      v-else-if="p.presentation === 'wechat-services'"
      :node="node"
      :assets="assets"
    />
    <ManagementView
      v-else-if="p.presentation === 'alipay-management'"
      :node="node"
      :assets="assets"
    />
    <template v-else>
      <div :style="{ fontWeight: 600, marginBottom: '50px' }">
        {{ String(p.title) }}
      </div>
      <div
        v-for="i in items.filter((entry) => entry.visible)"
        :key="i.id"
        :data-field="node.id + '.' + i.id + (i.assetId ? '.assetId' : '.value')"
        :style="{
          display: 'flex',
          gap: '40px',
          minHeight: '120px',
          alignItems: 'flex-start',
        }"
      >
        <span
          :data-field="node.id + '.' + i.id + '.label'"
          :style="{ minWidth: '260px' }"
          >{{ i.label }}</span
        >
        <span :style="{ flex: 1, textAlign: 'right', color: '#999999' }"
          >{{ i.value
          }}<small :data-field="node.id + '.' + i.id + '.note'" v-if="i.note">{{
            i.note
          }}</small></span
        >
      </div>
    </template>
  </template>
  <template v-else-if="node.type === 'RewardList'">
    <ImageRewards
      v-if="p.displayMode !== 'cards'"
      :node="node"
      :assets="assets"
    />
    <div v-else>
      <div
        v-for="i in items.filter((entry) => entry.visible)"
        :key="i.id"
        :data-field="node.id + '.' + i.id + (i.assetId ? '.assetId' : '.value')"
        :style="{
          minHeight: '160px',
          marginBottom: `${Number(p.gap)}px`,
          display: 'flex',
          gap: '35px',
          alignItems: 'center',
          padding: '35px',
          background: String(p.background),
          borderRadius: `${Number(p.radius)}px`,
        }"
      >
        <img
          v-if="i.assetId && assets[i.assetId]"
          :src="assets[i.assetId]"
          :style="{ width: '75px', height: '75px', objectFit: 'contain' }"
        />
        <span
          v-else
          :style="{
            width: '75px',
            height: '75px',
            borderRadius: '50%',
            background: '#f7c75b',
            color: '#ffffff',
            textAlign: 'center',
          }"
          >◇</span
        >
        <div>
          <strong :data-field="node.id + '.' + i.id + '.label'">{{
            i.label
          }}</strong>
          <div :style="{ fontSize: '0.8em', color: '#999999' }">
            {{ i.value }}
          </div>
        </div>
      </div>
    </div>
  </template>
</template>
