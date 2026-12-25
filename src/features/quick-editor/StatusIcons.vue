<script setup lang="ts">
import { computed, ref } from "vue";
import { getDefinition } from "./definitions";
import { zoneOf, type QuickCommand, type Zone } from "./commands";
import type { QuickDraft } from "./model";

interface IconItem {
  id: string;
  label: string;
}

const props = defineProps<{
  draft: QuickDraft;
  command: (command: QuickCommand) => void;
  urls: Record<string, string>;
}>();

const zones: Record<Zone, string> = {
  left: "左侧",
  right: "右侧",
  available: "备选",
};
const zoneNames: Zone[] = ["left", "right", "available"];
const selected = ref<string>();
const drag = ref<string>();
const target = ref<{ zone: Zone; before?: string }>();

const content = computed(() => props.draft.content);
const order = computed(() => content.value.listOrder["statusbar.icons"] ?? []);
const items = computed(() => {
  const bar = getDefinition(
    props.draft.templateId,
    props.draft.content.style,
  ).document.components.find((node) => node.type === "StatusBar");
  return (bar?.props.icons ?? []) as IconItem[];
});

function clear() {
  drag.value = undefined;
  target.value = undefined;
}

function select(id?: string) {
  if (id && !selected.value) target.value = undefined;
  selected.value = id;
}

function place(id: string, zone: Zone, before?: string) {
  clear();
  props.command({ type: "place", id, zone, before });
  selected.value = id;
}

function zoomIds(zone: Zone) {
  return order.value.filter(
    (id) =>
      zoneOf(content.value, id) === zone &&
      (zone !== "available" || !id.startsWith("merchanticon")),
  );
}

function activeFor(zone: Zone) {
  return selected.value && zoomIds(zone).includes(selected.value)
    ? selected.value
    : undefined;
}

function insertion(event: DragEvent) {
  const dragged = drag.value;
  const nodes = Array.from(
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
      "[data-icon]",
    ),
  ).filter((button) => button.dataset.icon !== dragged);
  for (const button of nodes) {
    const rect = button.getBoundingClientRect();
    if (
      event.clientY < rect.top - 3 ||
      (event.clientY <= rect.bottom + 3 &&
        event.clientX < rect.left + rect.width / 2)
    ) {
      return button.dataset.icon;
    }
  }
  return undefined;
}

function onDragStart(id: string, event: DragEvent) {
  event.dataTransfer?.setData("text/plain", id);
  drag.value = id;
}

function onDragOver(zone: Zone, event: DragEvent) {
  if (!drag.value) return;
  event.preventDefault();
  target.value = { zone, before: insertion(event) };
}

function onDrop(zone: Zone, event: DragEvent) {
  if (!drag.value) return;
  event.preventDefault();
  place(drag.value, zone, insertion(event));
}

function urlFor(id: string) {
  const ref = content.value.assets["statusbar." + id + ".assetId"];
  return ref ? props.urls[ref.id] : undefined;
}
</script>

<template>
  <div class="status-icons">
    <section v-for="zone in zoneNames" :key="zone">
      <div class="bar-title">
        {{ zones[zone] }}图标
        <small>{{ zoomIds(zone).length }}个</small>
      </div>
      <div
        :class="{ over: target?.zone === zone }"
        :data-zone="zone"
        @dragover="onDragOver(zone, $event)"
        @drop="onDrop(zone, $event)"
      >
        <button
          v-for="id in zoomIds(zone)"
          :key="id"
          type="button"
          :title="items.find((item) => item.id === id)?.label"
          :aria-label="items.find((item) => item.id === id)?.label"
          :aria-pressed="id === activeFor(zone)"
          :data-icon="id"
          :class="{ insert: target?.zone === zone && target?.before === id }"
          draggable="true"
          @dragstart="onDragStart(id, $event)"
          @dragend="clear"
          @click="select(activeFor(zone) === id ? undefined : id)"
        >
          <img draggable="false" alt="" :src="urlFor(id)" />
        </button>
        <span v-if="!zoomIds(zone).length" class="icon-empty"
          >拖动图标到这里</span
        >
        <i
          v-if="target?.zone === zone && !target?.before"
          class="icon-insert"
        ></i>
      </div>
      <div v-if="activeFor(zone)" class="icon-actions">
        <strong>{{
          items.find((item) => item.id === activeFor(zone))?.label
        }}</strong>
        <template v-if="zone !== 'available'">
          <button
            type="button"
            :disabled="zoomIds(zone).indexOf(activeFor(zone)!) <= 0"
            @click="
              place(
                activeFor(zone)!,
                zone,
                zoomIds(zone)[zoomIds(zone).indexOf(activeFor(zone)!) - 1],
              )
            "
          >
            前移
          </button>
          <button
            type="button"
            :disabled="
              zoomIds(zone).indexOf(activeFor(zone)!) ===
              zoomIds(zone).length - 1
            "
            @click="
              place(
                activeFor(zone)!,
                zone,
                zoomIds(zone)[zoomIds(zone).indexOf(activeFor(zone)!) + 2],
              )
            "
          >
            后移
          </button>
        </template>
        <template
          v-for="z in (['left', 'right'] as Zone[]).filter(
            (item) => item !== zone,
          )"
          :key="z"
        >
          <button type="button" @click="place(activeFor(zone)!, z)">
            {{ (zone === "available" ? "添加到" : "移至") + zones[z] }}
          </button>
        </template>
        <button
          v-if="zone !== 'available'"
          type="button"
          @click="place(activeFor(zone)!, 'available')"
        >
          移除
        </button>
      </div>
    </section>
    <div class="bar-title">
      <small>点击选择操作，拖动调整位置和顺序</small>
      <button
        type="button"
        @click="
          select(undefined);
          command({ type: 'resetBar' });
        "
      >
        恢复默认
      </button>
    </div>
  </div>
</template>
