<script setup lang="ts">
import { styleChoices } from "./wechatStyles";
import { definitions } from "./definitions";
import { builtinURLs } from "../../services/builtin-assets";
import { useQuickEditor } from "../../composables/useQuickEditor";
import QuickSceneRenderer from "./QuickSceneRenderer.vue";
import PreviewZoom from "./PreviewZoom.vue";
import ContentInput from "./ContentInput.vue";
import StatusIcons from "./StatusIcons.vue";

const {
  groups,
  panels,
  serviceChoices,
  compact,
  dark,
  message,
  collapsed,
  zoom,
  scale,
  busy,
  degradation,
  reload,
  inputEpoch,
  previewEl,
  d,
  definition,
  scene,
  saveState,
  saveError,
  transitioning,
  conflict,
  saveStatus,
  saveLabel,
  checking,
  health,
  checkHealth,
  canUndo,
  canRedo,
  begin,
  end,
  command,
  cancel,
  undo,
  move,
  dragStart,
  dragOver,
  drop,
  dragEnd,
  chooseImage,
  fieldValue,
  visibilityOf,
  hasVisibilityKey,
  toggleVisibility,
  toggleStatusbarVisibility,
  toggleEntryVisibility,
  setFieldValue,
  setInvalid,
  toggleGroup,
  presetFields,
  listsForGroup,
  rowFields,
  alternativesFor,
  imageRefId,
  customCount,
  customEntry,
  entryDiagnostics,
  customFields,
  addCustom,
  updateCustom,
  setTheme,
  onScaleChange,
  zoomOut,
  zoomIn,
  fitView,
  onPreviewClick,
  highlight,
  resetPanel,
  onRootKeydown,
  exportImage,
  cancelDegradation,
  confirmDegradation,
  retrySave,
  continueRecent,
  switchTemplate,
  selectService,
  selectStyle,
  localURLs,
  upload,
  confirmReload,
} = useQuickEditor();

function onSummaryClick(event: MouseEvent) {
  if (compact.value) {
    event.preventDefault();
    const details = (event.currentTarget as HTMLElement).parentElement;
    if (details) details.setAttribute("open", "");
    compact.value = false;
  }
}

function setPreview(element: unknown) {
  previewEl.value = element instanceof HTMLElement ? element : undefined;
}

function addInfo(group: keyof typeof groups) {
  if (group !== "statusbar") addCustom(group);
}
</script>

<template>
  <div
    class="quick-app"
    :data-theme="dark ? 'dark' : 'light'"
    :data-compact="compact"
    @keydown="onRootKeydown"
  >
    <header class="quick-topbar">
      <button
        aria-label="切换导航"
        :aria-expanded="!compact"
        @click="compact = !compact"
      >
        ☰
      </button>
      <div class="quick-brand">
        Payment <span>Mockup</span> Studio <small>V2</small>
      </div>
      <button :disabled="!d || transitioning || busy" @click="continueRecent">
        继续最近一次编辑
      </button>
      <div class="quick-actions">
        <span role="status" :data-save-state="saveStatus">{{ saveLabel }}</span>
        <button
          :disabled="checking || busy || transitioning"
          @click="checkHealth"
        >
          {{ checking ? "检查中…" : "存储检查" }}
        </button>
        <button v-if="saveState === 'error' && !conflict" @click="retrySave">
          重试保存
        </button>
        <div class="quick-themes">
          <button
            v-for="(name, i) in ['浅色', '深色']"
            :key="name"
            :aria-pressed="dark === !!i"
            @click="setTheme(i ? 'dark' : 'light')"
          >
            {{ i ? "☾" : "☀" }} {{ name }}
          </button>
        </div>
        <select aria-label="导出倍率" :value="scale" @change="onScaleChange">
          <option v-for="v in [1, 2, 3]" :key="v" :value="v">{{ v }}x</option>
        </select>
        <button
          class="quick-primary"
          :disabled="!d || transitioning || busy || !!scene?.diagnostics.length"
          @click="exportImage"
        >
          {{ busy ? "处理中…" : "导出 PNG" }}
        </button>
      </div>
    </header>

    <div v-if="health" class="quick-health" aria-live="polite">
      {{ health
      }}<button aria-label="关闭检查结果" @click="health = ''">×</button>
    </div>
    <div v-if="message || saveError" class="quick-notice" role="alert">
      {{ saveError }} {{ message !== saveError ? message : "" }}
      <button v-if="conflict" @click="reload = true">
        重新加载另一标签页版本
      </button>
    </div>

    <div v-if="!d || !scene" class="quick-loading">
      {{ saveError ? "草稿恢复失败，原记录已保留。" : "正在加载本地草稿…" }}
    </div>

    <main v-else class="quick-body">
      <div class="quick-columns">
        <nav class="quick-tabs" aria-label="模板">
          <details
            v-for="(name, i) in ['模板库', '微信支付详情']"
            :key="name"
            open
          >
            <summary :title="name" @click="onSummaryClick">
              <span aria-hidden="true">{{ i ? "▤" : "▦" }}</span>
              <b>{{ name }}</b>
            </summary>
            <div>
              <template v-if="i === 0">
                <button
                  v-for="t in definitions"
                  :key="t.id"
                  :data-template="t.id"
                  :aria-current="d?.templateId === t.id ? 'page' : undefined"
                  :disabled="transitioning || busy"
                  @click="switchTemplate(t.id)"
                >
                  {{ t.name }}
                </button>
              </template>
              <template v-else>
                <button
                  v-for="choice in styleChoices"
                  :key="choice.id"
                  :disabled="transitioning || busy"
                  :aria-pressed="
                    d.templateId === 'wechat-details' &&
                    d.content.style === choice.id
                  "
                  :data-style="choice.id"
                  @click="selectStyle(choice.id)"
                >
                  {{ choice.label }}
                </button>
              </template>
            </div>
          </details>
        </nav>

        <section
          @focusin="highlight"
          @focusout="highlight"
          class="quick-form"
          aria-label="编辑截图内容"
        >
          <div class="quick-history">
            <strong>内容编辑</strong>
            <button
              :disabled="!canUndo || busy || transitioning"
              @click="undo()"
            >
              撤销
            </button>
            <button
              :disabled="!canRedo || busy || transitioning"
              @click="undo(true)"
            >
              重做
            </button>
          </div>
          <fieldset
            :key="d.templateId + '-' + d.content.style + '-' + inputEpoch"
            :disabled="transitioning || busy"
          >
            <section
              v-for="group in panels"
              :key="group"
              class="quick-group"
              :data-group="group"
            >
              <div class="quick-group-head">
                <button
                  :aria-expanded="!collapsed[group]"
                  @click="toggleGroup(group)"
                >
                  {{ groups[group] }} {{ collapsed[group] ? "⌄" : "⌃" }}
                </button>
                <button
                  v-if="group !== 'statusbar'"
                  :disabled="customCount(group) >= 100"
                  @click="addInfo(group)"
                >
                  ＋ 添加信息
                </button>
                <button
                  class="panel-reset"
                  title="恢复预置值和顺序，保留自定义信息"
                  :aria-label="'恢复' + groups[group] + '默认值'"
                  @click="resetPanel(group)"
                >
                  恢复本组
                </button>
              </div>
              <p v-if="group !== 'statusbar' && customCount(group) >= 100">
                每组最多 100 条
              </p>
              <div :hidden="!!collapsed[group]">
                <div v-if="group === 'statusbar'" class="bar-title">
                  <label>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="显示状态栏"
                      :checked="visibilityOf('statusbar')"
                      @change="toggleStatusbarVisibility"
                    />
                    显示
                  </label>
                </div>

                <div
                  v-if="group === 'other' && d.content.style === 'legacy'"
                  class="quick-field"
                >
                  账单服务
                  <div>
                    <button
                      v-for="choice in serviceChoices"
                      :key="choice.id"
                      :aria-pressed="visibilityOf('services.' + choice.id)"
                      @click="selectService(choice.id)"
                    >
                      {{ choice.label }}
                    </button>
                  </div>
                </div>
                <div
                  v-for="f in presetFields(group)"
                  :key="f.id"
                  class="quick-preset"
                >
                  <label
                    v-if="
                      f.nodeId !== 'statusbar' &&
                      f.optional &&
                      hasVisibilityKey(f.nodeId)
                    "
                    class="quick-visibility"
                  >
                    <input
                      type="checkbox"
                      :aria-label="'显示 ' + f.label"
                      :checked="visibilityOf(f.nodeId)"
                      @change="toggleVisibility(f.nodeId, $event)"
                    />
                    显示
                  </label>
                  <div
                    v-if="f.control === 'image'"
                    class="quick-field"
                    :data-input="f.id"
                  >
                    <button
                      :id="'field-' + f.id"
                      class="image-reset"
                      @click="
                        chooseImage(f.id, definition!.defaults.assets[f.id].id)
                      "
                    >
                      恢复默认图片
                    </button>
                    {{ f.label }}
                    <div
                      class="builtin-images"
                      role="group"
                      :aria-label="f.label"
                    >
                      <button
                        v-for="a in alternativesFor(f)"
                        :key="a.assetId"
                        type="button"
                        :aria-label="a.name"
                        :title="a.name"
                        :aria-pressed="imageRefId(f.id) === a.assetId"
                        @click="chooseImage(f.id, a.assetId)"
                      >
                        <img alt="" :src="builtinURLs[a.assetId]" />
                      </button>
                    </div>
                    <input
                      v-if="
                        d.templateId === 'wechat-details' &&
                        f.nodeId === 'merchant-icon'
                      "
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      :aria-label="'上传' + f.label"
                      @change="upload($event, f.id)"
                    />
                  </div>
                  <ContentInput
                    v-else
                    :field="f"
                    :default-value="definition!.defaults.fields[f.id]"
                    :value="fieldValue(f.id)"
                    :on-begin="begin"
                    :on-end="end"
                    :on-cancel="cancel"
                    :on-invalid="setInvalid"
                    :on-value="(v) => setFieldValue(f.id, v)"
                  />
                </div>

                <StatusIcons
                  v-if="group === 'statusbar' && visibilityOf('statusbar')"
                  :key="d.templateId"
                  :draft="d"
                  :command="command"
                  :urls="builtinURLs"
                />

                <div
                  v-for="list in listsForGroup(group)"
                  :key="list"
                  class="quick-list"
                >
                  <template v-for="id in customFields(list)" :key="id">
                    <div
                      class="quick-preset-row"
                      draggable="true"
                      @dragstart="dragStart(list, id, $event)"
                      @dragover="dragOver(list, $event)"
                      @drop="drop(list, id, $event)"
                      @dragend="dragEnd"
                    >
                      <div class="quick-row-actions">
                        <label>
                          <input
                            type="checkbox"
                            :aria-label="'显示 ' + rowFields(list, id)[0].label"
                            :checked="
                              visibilityOf(
                                rowFields(list, id)[0].nodeId + '.' + id,
                              )
                            "
                            @change="
                              toggleVisibility(
                                rowFields(list, id)[0].nodeId + '.' + id,
                                $event,
                              )
                            "
                          />
                          显示
                        </label>
                        <span class="quick-sort">
                          <button
                            type="button"
                            aria-label="上移"
                            :disabled="customFields(list).indexOf(id) <= 0"
                            @click="
                              move(list, id, customFields(list).indexOf(id) - 1)
                            "
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label="下移"
                            :disabled="
                              customFields(list).indexOf(id) ===
                              customFields(list).length - 1
                            "
                            @click="
                              move(list, id, customFields(list).indexOf(id) + 1)
                            "
                          >
                            ↓
                          </button>
                        </span>
                      </div>
                      <template v-for="f in rowFields(list, id)" :key="f.id">
                        <span
                          v-if="f.control === 'image'"
                          class="quick-field"
                          tabindex="-1"
                          :id="'field-' + f.id"
                          >{{ f.label }}</span
                        >
                        <ContentInput
                          v-else
                          :field="f"
                          :default-value="definition!.defaults.fields[f.id]"
                          :value="fieldValue(f.id)"
                          :on-begin="begin"
                          :on-end="end"
                          :on-cancel="cancel"
                          :on-invalid="setInvalid"
                          :on-value="(v) => setFieldValue(f.id, v)"
                        />
                      </template>
                    </div>
                  </template>
                </div>

                <template v-if="group !== 'statusbar'">
                  <template
                    v-for="id in customFields(group + '.custom')"
                    :key="id"
                  >
                    <div
                      v-if="customEntry(id)"
                      class="quick-entry"
                      :data-custom-id="id"
                      draggable="true"
                      @dragstart="dragStart(group + '.custom', id, $event)"
                      @dragover="dragOver(group + '.custom', $event)"
                      @drop="drop(group + '.custom', id, $event)"
                      @dragend="dragEnd"
                    >
                      <div class="quick-entry-inputs">
                        <textarea
                          :id="'field-custom.' + id + '.label'"
                          aria-label="信息名称"
                          placeholder="信息名称"
                          maxlength="200"
                          rows="2"
                          :value="customEntry(id)?.label"
                          @focus="begin"
                          @blur="end"
                          @input="updateCustom(id, 'label', $event)"
                        ></textarea>
                        <textarea
                          :id="'field-custom.' + id + '.value'"
                          aria-label="信息内容"
                          placeholder="信息内容（纯文本）"
                          maxlength="30000"
                          rows="2"
                          :value="customEntry(id)?.value"
                          @focus="begin"
                          @blur="end"
                          @input="updateCustom(id, 'value', $event)"
                        ></textarea>
                      </div>
                      <div class="quick-row-actions">
                        <label>
                          <input
                            type="checkbox"
                            aria-label="显示此信息"
                            :checked="customEntry(id)?.visible"
                            @change="toggleEntryVisibility(id, $event)"
                          />
                          显示
                        </label>
                        <span class="quick-sort">
                          <button
                            type="button"
                            aria-label="上移"
                            :disabled="
                              customFields(group + '.custom').indexOf(id) <= 0
                            "
                            @click="
                              move(
                                group + '.custom',
                                id,
                                customFields(group + '.custom').indexOf(id) - 1,
                              )
                            "
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label="下移"
                            :disabled="
                              customFields(group + '.custom').indexOf(id) ===
                              customFields(group + '.custom').length - 1
                            "
                            @click="
                              move(
                                group + '.custom',
                                id,
                                customFields(group + '.custom').indexOf(id) + 1,
                              )
                            "
                          >
                            ↓
                          </button>
                        </span>
                        <button @click="command({ type: 'remove', id })">
                          删除
                        </button>
                      </div>
                      <p
                        v-for="(notice, index) in entryDiagnostics(id)"
                        :key="index"
                        role="alert"
                      >
                        {{ notice.message }}
                      </p>
                    </div>
                  </template>
                </template>
              </div>
            </section>
          </fieldset>
          <p class="quick-tip">
            布局和样式由模板固定。内容仅保存在当前浏览器；生成图片不能证明真实交易。
          </p>
        </section>

        <section class="quick-preview">
          <div class="quick-preview-head">
            <strong>实时预览 · {{ definition?.name }}</strong>
            <PreviewZoom
              :zoom="zoom"
              @out="zoomOut"
              @in="zoomIn"
              @fit="fitView"
            />
          </div>
          <div
            v-if="scene.diagnostics.length > 0"
            class="quick-overflow"
            role="alert"
          >
            <p v-for="(notice, index) in scene.diagnostics" :key="index">
              {{ notice.message }}
            </p>
          </div>
          <div :ref="setPreview" class="quick-preview-scroll">
            <div
              class="quick-scaled"
              :style="{
                '--hint-width': 1.6 / zoom + 'px',
                width: scene.width * zoom + 'px',
                height: scene.height * zoom + 'px',
              }"
              @click="onPreviewClick"
            >
              <div
                :style="{
                  transform: 'scale(' + zoom + ')',
                  transformOrigin: 'top left',
                }"
              >
                <QuickSceneRenderer
                  :scene="scene"
                  :assets="{ ...builtinURLs, ...localURLs }"
                />
              </div>
            </div>
          </div>
          <footer>
            {{ scene.width }} × {{ scene.height }} px · {{ scale }}x 导出 ·
            {{ definition?.size.dynamicHeight ? "内容自动撑高" : "固定尺寸" }}
          </footer>
        </section>
      </div>
    </main>

    <div v-if="degradation" class="quick-modal">
      <section role="dialog" aria-modal="true" aria-label="资源降级确认">
        <h2>部分资源无法加载</h2>
        <p v-for="(item, index) in degradation.items" :key="index">
          <strong>{{ item.name }}</strong>：{{ item.reason }}<br />{{
            item.impact
          }}
        </p>
        <button @click="cancelDegradation">取消导出</button>
        <button class="quick-primary" @click="confirmDegradation">
          确认降级并继续
        </button>
      </section>
    </div>
    <div v-if="reload" class="quick-modal">
      <section role="dialog" aria-modal="true" aria-label="冲突重新加载">
        <h2>重新加载草稿？</h2>
        <p>先复制需要保留的文本。重新加载会放弃本标签页尚未保存的修改。</p>
        <button @click="reload = false">取消</button>
        <button @click="confirmReload">确认重新加载</button>
      </section>
    </div>
  </div>
</template>
