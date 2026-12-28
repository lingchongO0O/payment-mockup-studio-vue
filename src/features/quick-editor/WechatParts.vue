<script setup lang="ts">
import type { WechatPart } from "./wechatScene";
defineProps<{ parts: WechatPart[] }>();
const paths: Record<string, string> = {
  close: "M6 6L44 44M44 6L6 44",
  back: "M34 4L13 25L34 46",
  next: "M14 6L33 25L14 44",
  help: "M48 25A23 23 0 1 1 2 25A23 23 0 1 1 48 25M19 20C19 11 33 11 31 20C30 24 25 24 25 29M25 34v2",
  group: "M10 4H41V45H10ZM15 12H29M15 19H29M19 31L25 37L40 22",
  store: "M10 5H41V44H10ZM15 14H32M15 21H32M15 28H23",
  proof:
    "M45 25A20 20 0 1 1 5 25A20 20 0 1 1 45 25M25 14L28 21L36 22L30 28L32 35L25 31L18 35L20 28L14 22L22 21Z",
  history: "M42 20H10L19 11M8 30H40L31 39",
  mini: "M15 25C-1 27 2 46 14 45Q25 45 25 35V15C25 1 47 2 46 15Q46 23 36 25",
  chat: "M11 38C-6 27 6 6 25 6C51 6 55 41 25 42L17 41L10 45Z",
};
</script>
<template>
  <div
    v-for="(part, i) in parts"
    :key="i"
    :data-field="part.fieldId"
    :style="part.style"
  >
    <svg
      v-if="part.icon"
      width="100%"
      height="100%"
      viewBox="0 0 50 50"
      fill="none"
    >
      <template v-if="part.icon === 'pay'">
        <path
          fill="currentColor"
          d="M9 39C-8 23 6 4 25 4C56 4 58 45 25 45L17 44L8 48Z"
        />
        <path fill="white" d="M11 19L21 24L47 11L49 13L19 32Z" />
      </template>
      <template v-else>
        <path
          :d="paths[part.icon]"
          stroke="currentColor"
          :stroke-width="
            ['back', 'next', 'close', 'mini'].includes(part.icon) ? 4 : 2.8
          "
          stroke-linejoin="round"
        />
        <g v-if="part.icon === 'chat'" fill="currentColor">
          <circle v-for="x in [15, 25, 35]" :key="x" :cx="x" cy="24" r="2.6" />
        </g>
      </template>
    </svg>
    <template v-else>{{ part.text }}</template>
  </div>
</template>
