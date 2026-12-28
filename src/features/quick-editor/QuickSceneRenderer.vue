<script setup lang="ts">
import { computed } from "vue";
import type { DesignNode, Item } from "../../types/design";
import { nodeStyle } from "../component-registry/registry";
import NodeContent from "../component-registry/NodeContent.vue";
import WechatParts from "./WechatParts.vue";
import SceneTextRow from "./SceneTextRow.vue";
import type { QuickSceneRow, ResolvedQuickScene } from "./scene";

const props = withDefaults(
  defineProps<{ scene: ResolvedQuickScene; assets?: Record<string, string> }>(),
  { assets: () => ({}) },
);
const d = computed(() => props.scene.document);
const visibleNodes = computed(() =>
  d.value.components.filter((n) => n.visible),
);
const sceneStyle = computed(() => ({
  position: "relative" as const,
  width: `${props.scene.width}px`,
  height: `${props.scene.height}px`,
  background: d.value.canvas.background,
  overflow: "hidden",
  fontFamily: '"PingFang", "Microsoft YaHei", sans-serif',
}));
function presetFor(id: string) {
  return props.scene.presetRows.find((p) => p.nodeId === id);
}
function nodeBox(n: DesignNode) {
  return {
    ...nodeStyle(n),
    position: "absolute" as const,
    left: `${n.x}px`,
    top: `${n.y}px`,
    width: `${n.width}px`,
    height: `${n.height}px`,
  };
}
function special(n: DesignNode, r: QuickSceneRow) {
  const item = ((n.props.items as Item[]) ?? []).find((i) => i.id === r.id);
  return (
    !!item?.kind &&
    !["plain", "payee", "deduction", "payment-method"].includes(item.kind)
  );
}
function specialStyle(n: DesignNode, r: QuickSceneRow) {
  const pad = Number(n.props.padding);
  return {
    position: "absolute" as const,
    left: `${pad}px`,
    top: `${r.y + pad}px`,
    width: `${n.width - pad * 2}px`,
    height: `${r.height}px`,
  };
}
function specialNode(n: DesignNode, r: QuickSceneRow): DesignNode {
  const item = ((n.props.items as Item[]) ?? []).find((i) => i.id === r.id)!;
  return {
    ...n,
    height: r.height,
    props: { ...n.props, padding: 0, items: [item] },
  };
}
</script>
<template>
  <div class="scene quick-scene" :style="sceneStyle">
    <template v-if="scene.wechat"
      ><WechatParts :parts="scene.wechat" /><SceneTextRow
        node-id="bill"
        :fixed-label="true"
        v-for="r in presetFor('bill')?.rows"
        :key="r.id"
        :row="r"
    /></template>
    <template v-for="n in visibleNodes" :key="n.id">
      <div
        :data-field="
          ['Text', 'Status'].includes(n.type)
            ? n.id + '.text'
            : n.type === 'Image' &&
                ![
                  'background',
                  'bill-background',
                  'charity-icon',
                  'card-divider',
                ].includes(n.id)
              ? n.id + '.assetId'
              : undefined
        "
        :data-node-id="n.id"
        :style="nodeBox(n)"
      >
        <template v-if="presetFor(n.id)">
          <div
            v-if="presetFor(n.id)!.title"
            :data-field="n.id + '.title'"
            :style="{ fontWeight: 600, marginBottom: '50px' }"
          >
            {{ presetFor(n.id)!.title }}
          </div>
          <template v-for="r in presetFor(n.id)!.rows" :key="r.id">
            <div v-if="special(n, r)" :style="specialStyle(n, r)">
              <NodeContent
                :node="specialNode(n, r)"
                :assets="assets"
                :measure="scene.measure"
              />
            </div>
            <SceneTextRow
              v-else
              :node-id="n.id"
              :row="{ ...r, y: r.y + Number(n.props.padding) }"
            />
          </template>
        </template>
        <NodeContent
          v-else
          :node="n"
          :assets="assets"
          :measure="scene.measure"
        />
      </div>
    </template>
    <SceneTextRow v-for="r in scene.rows" :key="r.id" :row="r" />
  </div>
</template>
