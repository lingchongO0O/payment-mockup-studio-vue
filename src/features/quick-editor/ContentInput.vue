<script setup lang="ts">
import { clockFields, clockValue } from "./fieldActions";
import { computed, ref, watch } from "vue";
import type { FieldDefinition } from "./definitions";
import type { FieldValue } from "./model";

const props = defineProps<{
  field: FieldDefinition;
  defaultValue: FieldValue;
  value: FieldValue;
  onBegin: () => void;
  onEnd: () => void;
  onCancel: () => void;
  onInvalid: (id: string, error?: string) => void;
  onValue: (value: FieldValue) => string | undefined;
}>();

const text = ref(String(props.value ?? ""));
const error = ref<string>();
let focused = false;
let initial = String(props.value ?? "");

watch(
  () => props.value,
  (value) => {
    if (!focused) text.value = String(value ?? "");
  },
);

const common = computed(() => ({
  id: "field-" + props.field.id,
  "aria-label": props.field.label,
  "aria-invalid": !!error.value,
}));

function update(raw: string) {
  text.value = raw;
  const value =
    props.field.control === "number"
      ? raw === ""
        ? Number.NaN
        : Number(raw)
      : raw;
  error.value = props.onValue(value);
  props.onInvalid(props.field.id, error.value);
}

function onFocus() {
  focused = true;
  initial = String(props.value ?? "");
  props.onBegin();
}

function onBlur() {
  focused = false;
  props.onEnd();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    props.onCancel();
    text.value = initial;
    error.value = undefined;
    props.onInvalid(props.field.id);
    (event.currentTarget as HTMLElement).blur();
  } else if (event.key === "Enter" && props.field.control !== "textarea") {
    (event.currentTarget as HTMLElement).blur();
  }
}

const copyStatus = ref("复制");
async function copyText() {
  try {
    await navigator.clipboard.writeText(text.value);
    copyStatus.value = "已复制";
  } catch {
    copyStatus.value = "复制失败";
  }
  setTimeout(() => (copyStatus.value = "复制"), 1500);
}
function apply(value: FieldValue) {
  props.onBegin();
  if (typeof value === "boolean") {
    error.value = props.onValue(value);
    props.onInvalid(props.field.id, error.value);
  } else update(String(value));
  props.onEnd();
}
function adjust(delta?: number) {
  apply(clockValue(text.value, props.field.id === "statusbar.time", delta));
}
function optionLabel(option: string) {
  return option === "payment"
    ? "支付"
    : option === "recharge"
      ? "充值"
      : option;
}
</script>

<template>
  <div class="quick-field" :data-input="field.id">
    <label :for="common.id">{{ field.label }}</label>
    <input
      v-if="field.control === 'toggle'"
      v-bind="common"
      type="checkbox"
      :checked="Boolean(value)"
      @change="onValue(($event.target as HTMLInputElement).checked)"
      @focus="onFocus"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <select
      v-else-if="field.control === 'select'"
      v-bind="common"
      :value="text"
      @change="update(($event.target as HTMLSelectElement).value)"
      @focus="onFocus"
      @blur="onBlur"
      @keydown="onKeydown"
    >
      <option
        v-for="option in field.options ?? []"
        :key="option"
        :value="option"
      >
        {{ optionLabel(option) }}
      </option>
    </select>
    <textarea
      v-else-if="field.control === 'textarea'"
      v-bind="common"
      rows="2"
      maxlength="30000"
      :value="text"
      @input="update(($event.target as HTMLTextAreaElement).value)"
      @focus="onFocus"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <input
      v-else
      v-bind="common"
      :value="text"
      :inputmode="field.control === 'amount' ? 'decimal' : undefined"
      @input="update(($event.target as HTMLInputElement).value)"
      @focus="onFocus"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <input
      v-if="field.property === 'battery'"
      type="range"
      min="0"
      max="100"
      aria-label="调节电量"
      :value="Number(value)"
      @input="
        onBegin();
        update(($event.target as HTMLInputElement).value);
      "
      @change="onEnd"
      @blur="onEnd"
    />
    <div class="field-tools">
      <template v-if="clockFields.includes(field.id)"
        ><button @click="adjust()">当前时间</button
        ><button :disabled="!!error" @click="adjust(-1)">−1 分钟</button
        ><button :disabled="!!error" @click="adjust(1)">
          +1 分钟
        </button></template
      >
      <button
        v-else-if="field.control === 'amount'"
        :disabled="!!error"
        @click="apply(Number(text).toFixed(2))"
      >
        补齐两位小数
      </button>
      <template
        v-else-if="field.control === 'text' || field.control === 'textarea'"
        ><button @click="apply('')">清空</button
        ><button @click="copyText">{{ copyStatus }}</button></template
      >
      <button @click="apply(defaultValue)">恢复默认</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
