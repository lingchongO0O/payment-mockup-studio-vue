<script setup lang="ts">
defineProps<{ zoom: number }>();
defineEmits(["out", "in", "fit"]);
</script>
<template>
  <div class="quick-zoom">
    <button aria-label="缩小" @click="$emit('out')">−</button>
    <span>{{ Math.round(zoom * 100) }}%</span>
    <button aria-label="放大" @click="$emit('in')">＋</button>
    <button @click="$emit('fit')">适应窗口</button>
  </div>
</template>
