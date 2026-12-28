import { restorePanel } from "../features/quick-editor/fieldActions";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type {
  AssetRef,
  FieldValue,
  QuickContent,
  QuickDraft,
  TemplateId,
  GroupId,
  CustomEntry,
} from "../features/quick-editor/model";
import {
  fieldError,
  switchWechatStyle,
  type WechatStyle,
} from "../features/quick-editor/model";
import {
  getDefinition,
  type FieldDefinition,
} from "../features/quick-editor/definitions";
import {
  applyQuickCommand,
  QuickHistory,
  type QuickCommand,
} from "../features/quick-editor/commands";
import { QuickSession } from "../features/quick-editor/session";
import {
  compileQuickScene,
  type LayoutDiagnostic,
  type ResolvedQuickScene,
} from "../features/quick-editor/scene";
import { storageMessage } from "../services/storage-health";
import { builtinAssets } from "../services/builtin-assets";
import { decodeImage } from "../services/assets";
import { createPreviewMeasure } from "../features/editor/layout";
import type { ResourceDiagnostic } from "../features/export/quick-export";

/** UI state and orchestration for the Quick editor. Business rules stay in the framework-free modules. */
export function useQuickEditor() {
  type Panel = GroupId | "statusbar";
  const groups: Record<Panel, string> = {
    statusbar: "状态栏",
    basic: "基本信息",
    transaction: "交易信息",
    other: "其他条目",
  };
  const panels: Panel[] = ["statusbar", "basic", "transaction", "other"];
  const serviceIds = getDefinition("wechat-details", "legacy").defaults
    .listOrder["services.items"];
  const serviceChoices = serviceIds.map((id, i) => ({
    id,
    label: "样式" + (i + 1),
  }));

  const compact = ref(false);
  const dark = ref(readInitialTheme());
  const message = ref("");
  const collapsed = ref<Partial<Record<Panel, boolean>>>({});
  const invalid = ref<Record<string, string>>({});
  const zoom = ref(0.25);
  const fit = ref(true);
  const scale = ref<1 | 2 | 3>(1);
  const busy = ref(false);
  const fontsReady = ref(false);
  const degradation = ref<{
    items: ResourceDiagnostic[];
    resolve: (ok: boolean) => void;
  }>();
  const reload = ref(false);
  const inputEpoch = ref(0);
  const previewEl = ref<HTMLElement>();

  // The business objects are intentionally plain (shallow), not deep Vue Proxies.
  // Every session notification and local history change bumps this revision token.
  const tick = ref(0);
  const notify = () => {
    tick.value++;
  };
  const session = new QuickSession(undefined, notify);
  let history: QuickHistory | undefined;
  let focusBefore: QuickContent | undefined;

  let drag: { list: string; id: string } | undefined;
  let observer: ResizeObserver | undefined;

  const d = computed<QuickDraft | undefined>(() => {
    tick.value;
    return session.draft;
  });
  const saveState = computed(() => {
    tick.value;
    return session.saveState;
  });
  const saveError = computed(() => {
    tick.value;
    return session.saveError;
  });
  const transitioning = computed(() => {
    tick.value;
    return session.transitioning;
  });
  const conflict = computed(() => {
    tick.value;
    return session.conflict;
  });
  const definition = computed(() => {
    const draft = d.value;
    return draft
      ? getDefinition(draft.templateId, draft.content.style)
      : undefined;
  });
  const hasInvalid = computed(() => Object.keys(invalid.value).length > 0);
  const saveStatus = computed(() =>
    hasInvalid.value ? "invalid" : saveState.value,
  );
  const saveLabel = computed(() => {
    switch (saveStatus.value) {
      case "invalid":
        return "存在未保存的无效输入";
      case "dirty":
        return "未保存";
      case "saving":
        return "保存中";
      case "saved":
        return "已保存";
      default:
        return "保存失败";
    }
  });
  const canUndo = computed(() => {
    tick.value;
    return !!history?.past.length;
  });
  const canRedo = computed(() => {
    tick.value;
    return !!history?.future.length;
  });

  const localURLs = ref<Record<string, string>>({});
  watch(
    () =>
      JSON.stringify(
        Object.values(d.value?.content.assets ?? {}).filter(
          (a) => a.source === "local",
        ),
      ),
    async (_, __, cleanup) => {
      const assets = d.value?.content.assets;
      const urls: Record<string, string> = {};
      let disposed = false;
      cleanup(() => {
        disposed = true;
        Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
      });
      localURLs.value = {};
      for (const asset of Object.values(assets ?? {})) {
        if (asset.source !== "local" || urls[asset.id]) continue;
        try {
          const blob = await session.loadAsset(asset);
          if (disposed) return;
          urls[asset.id] = URL.createObjectURL(blob);
          localURLs.value = { ...urls };
        } catch (error) {
          if (!disposed) fail(error);
        }
      }
    },
  );
  async function upload(event: Event, id: string) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = "";
    if (!file || !valid() || busy.value) return;
    busy.value = true;
    try {
      await session.stageImage(file, id);
      history?.commit(session.draft!.content);
      tick.value++;
    } catch (error) {
      fail(error);
    } finally {
      busy.value = false;
    }
  }
  const previewMeasure = createPreviewMeasure();
  const fontRevision = ref(0);
  function refreshFonts() {
    previewMeasure.clear();
    fontRevision.value++;
    fontsReady.value = true;
  }
  const scene = computed<ResolvedQuickScene | undefined>(() => {
    const draft = d.value;
    // Re-measure when the display fonts become ready.
    fontRevision.value;
    return draft ? compileQuickScene(draft, previewMeasure.measure) : undefined;
  });

  const checking = ref(false),
    health = ref("");
  watch(d, (next, previous) => {
    health.value = "";
    if (
      next?.templateId !== previous?.templateId ||
      next?.content.style !== previous?.content.style
    )
      previewMeasure.clear();
  });
  async function checkHealth() {
    if (checking.value) return;
    checking.value = true;
    health.value = "";
    const draft = session.draft,
      current = scene.value;
    try {
      await session.checkStorage();
      if (current) {
        const { visibleSceneAssets } =
          await import("../features/export/quick-export");
        for (const id of visibleSceneAssets(current.document)) {
          if (!builtinAssets[id]) continue;
          try {
            await decodeImage(
              await session.loadAsset({ source: "builtin", id }),
            );
          } catch {
            throw new Error(
              "静态资源加载失败：" +
                builtinAssets[id].name +
                "，请检查本地服务和资源文件。",
            );
          }
        }
      }
      health.value = current
        ? "本地草稿与图片引用可读，可见内置图片加载正常。"
        : "本地草稿与图片引用可读。";
    } catch (error) {
      health.value = storageMessage(error);
    } finally {
      if (draft !== session.draft)
        health.value = "检查期间内容已变化，请重新检查。";
      checking.value = false;
    }
  }
  function fail(error: unknown) {
    message.value = storageMessage(error);
  }

  // ----- editing and history -------------------------------------------------
  function begin() {
    if (session.draft) focusBefore ??= structuredClone(session.draft.content);
  }
  function end() {
    if (focusBefore && session.draft) {
      history ??= new QuickHistory(focusBefore);
      history.commit(session.draft.content);
      focusBefore = undefined;
      tick.value++;
    }
  }
  function change(content: QuickContent) {
    session.change(content);
  }
  function command(cmd: QuickCommand) {
    end();
    if (!session.draft) return;
    try {
      const next = applyQuickCommand(
        session.draft.content,
        cmd,
        session.draft.templateId,
      );
      history ??= new QuickHistory(session.draft.content);
      history.commit(next);
      change(next);
    } catch (error) {
      fail(error);
    }
  }
  function cancel() {
    if (focusBefore) change(focusBefore);
    focusBefore = undefined;
  }
  function valid(): boolean {
    end();
    const first = Object.keys(invalid.value)[0];
    if (first) {
      message.value = "存在未保存的无效输入，请先修正";
      const field = definition.value?.fields.find((f) => f.id === first);
      if (field) {
        const group: Panel =
          field.nodeId === "statusbar" ? "statusbar" : field.groupId;
        collapsed.value = { ...collapsed.value, [group]: false };
        requestAnimationFrame(() =>
          document.getElementById("field-" + first)?.focus(),
        );
      }
      tick.value++;
      return false;
    }
    return true;
  }
  function undo(redo = false) {
    if (!valid() || !history) return;
    change(redo ? history.redo() : history.undo());
    invalid.value = {};
  }
  async function action(fn: () => unknown | Promise<unknown>) {
    if (!valid()) return;
    message.value = "";
    try {
      await fn();
    } catch (error) {
      fail(error);
    }
  }
  function move(list: string, id: string, index: number) {
    command({ type: "move", listId: list, id, index });
  }
  function dragStart(list: string, id: string, event: DragEvent) {
    drag = { list, id };
    event.dataTransfer?.setData("text/plain", id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }
  function dragOver(list: string, event: DragEvent) {
    if (drag?.list === list) event.preventDefault();
  }
  function drop(list: string, id: string, event: DragEvent) {
    event.preventDefault();
    const current = drag;
    drag = undefined;
    if (!current || current.list !== list) return;
    const index = d.value?.content.listOrder[list]?.indexOf(id);
    if (index === undefined || index < 0) return;
    move(list, current.id, index);
  }
  function dragEnd() {
    drag = undefined;
  }

  function chooseImage(fieldId: string, assetId: string) {
    if (!d.value || busy.value || transitioning.value || !valid()) return;
    if (d.value.content.assets[fieldId]?.id === assetId) return;
    const next = structuredClone(d.value.content);
    next.assets[fieldId] = { source: "builtin", id: assetId };
    history?.commit(next);
    change(next);
  }
  function cycleMerchantAvatar() {
    if (busy.value || transitioning.value || !definition.value || !d.value)
      return;
    const field = definition.value.fields.find(
      (f) => f.nodeId === "merchant-icon" && f.control === "image",
    );
    if (!field) return;
    const node = definition.value.document.components.find(
      (n) => n.id === "merchant-icon",
    );
    const choices = (node?.props.alternatives ?? []) as {
      name: string;
      assetId: string;
    }[];
    if (!choices.length) return;
    const current = d.value.content.assets[field.id]?.id;
    const index = choices.findIndex((c) => c.assetId === current);
    chooseImage(field.id, choices[(index + 1) % choices.length].assetId);
  }

  // ----- form helpers --------------------------------------------------------
  function fieldValue(id: string): FieldValue {
    return d.value?.content.fields[id] ?? "";
  }
  function visibilityOf(key?: string): boolean {
    return key ? !!d.value?.content.visibility[key] : false;
  }
  function hasVisibilityKey(key: string): boolean {
    return !!d.value && Object.hasOwn(d.value.content.visibility, key);
  }
  function toggleVisibility(key: string, event: Event) {
    command({
      type: "visibility",
      id: key,
      value: (event.target as HTMLInputElement).checked,
    });
  }
  function toggleStatusbarVisibility(event: Event) {
    if (!valid()) return;
    command({
      type: "visibility",
      id: "statusbar",
      value: (event.target as HTMLInputElement).checked,
    });
  }
  function toggleEntryVisibility(id: string, event: Event) {
    command({
      type: "entry",
      id,
      patch: { visible: (event.target as HTMLInputElement).checked },
    });
  }
  function setFieldValue(id: string, value: FieldValue): string | undefined {
    const draft = d.value;
    if (!draft) return "草稿尚未就绪";
    const error = fieldError(draft.templateId, id, value, draft.content.style);
    if (!error) {
      try {
        const content = structuredClone(draft.content);
        content.fields[id] = value;
        change(content);
      } catch (caught) {
        fail(caught);
        return caught instanceof Error ? caught.message : String(caught);
      }
    }
    return error;
  }
  function setInvalid(id: string, error?: string) {
    const next = { ...invalid.value };
    if (error) next[id] = error;
    else delete next[id];
    invalid.value = next;
  }
  function toggleGroup(group: Panel) {
    collapsed.value = { ...collapsed.value, [group]: !collapsed.value[group] };
  }
  function presetFields(group: Panel): FieldDefinition[] {
    const draft = d.value,
      def = definition.value;
    if (!draft || !def) return [];
    return def.fields.filter(
      (f) =>
        (f.nodeId === "statusbar" ? "statusbar" : f.groupId) === group &&
        !f.listId &&
        (f.nodeId !== "statusbar" || !!draft.content.visibility.statusbar),
    );
  }
  function listsForGroup(group: Panel): string[] {
    const def = definition.value;
    if (!def) return [];
    return [
      ...new Set(
        def.fields
          .filter(
            (f) => f.groupId === group && f.listId && f.nodeId !== "statusbar",
          )
          .map((f) => f.listId!),
      ),
    ];
  }
  function rowFields(list: string, id: string): FieldDefinition[] {
    return (
      definition.value?.fields.filter(
        (f) => f.listId === list && f.itemId === id,
      ) ?? []
    );
  }
  function alternativesFor(
    field: FieldDefinition,
  ): { name: string; assetId: string }[] {
    const node = definition.value?.document.components.find(
      (n) => n.id === field.nodeId,
    );
    const choices = node?.props.alternatives;
    return Array.isArray(choices)
      ? (choices as { name: string; assetId: string }[])
      : [];
  }
  function imageRefId(fieldId: string): string | undefined {
    return d.value?.content.assets[fieldId]?.id;
  }
  function customCount(group: GroupId): number {
    return d.value?.content.listOrder[group + ".custom"]?.length ?? 0;
  }
  function customEntry(id: string): CustomEntry | undefined {
    return d.value?.content.customEntries.find((e) => e.id === id);
  }
  function entryDiagnostics(id: string): LayoutDiagnostic[] {
    return (
      scene.value?.diagnostics.filter((x) => x.entryIds.includes(id)) ?? []
    );
  }
  function customFields(list: string): string[] {
    return d.value?.content.listOrder[list] ?? [];
  }
  function addCustom(group: GroupId) {
    if (customCount(group) >= 100) return;
    command({ type: "add", groupId: group });
    collapsed.value = { ...collapsed.value, [group]: false };
    void nextTick(() =>
      requestAnimationFrame(() => {
        (
          document.querySelector(
            '[data-group="' + group + '"] .quick-entry:last-child textarea',
          ) as HTMLElement | null
        )?.focus();
      }),
    );
  }
  function updateCustom(id: string, key: "label" | "value", event: Event) {
    const draft = d.value;
    if (!draft) return;
    const content = structuredClone(draft.content);
    const entry = content.customEntries.find((e) => e.id === id);
    if (!entry) return;
    entry[key] = (event.target as HTMLTextAreaElement).value;
    try {
      change(content);
    } catch (error) {
      fail(error);
    }
  }

  // ----- theme, zoom, export -------------------------------------------------
  function setTheme(theme: "light" | "dark") {
    dark.value = theme === "dark";
    try {
      localStorage.setItem("pms.quick.theme", theme);
    } catch {
      /* storage can be disabled */
    }
  }
  function onScaleChange(event: Event) {
    const v = Number((event.target as HTMLSelectElement).value);
    scale.value = v === 2 ? 2 : v === 3 ? 3 : 1;
  }
  function zoomOut() {
    fit.value = false;
    zoom.value = Math.max(0.05, zoom.value - 0.05);
  }
  function zoomIn() {
    fit.value = false;
    zoom.value = Math.min(2, zoom.value + 0.05);
  }
  function fitView() {
    fit.value = true;
  }
  function resetPanel(panel: Panel) {
    if (!valid() || !d.value || !definition.value) return;
    try {
      const next = restorePanel(d.value.content, definition.value, panel);
      change(next);
      history?.commit(next);
      notify();
    } catch (error) {
      fail(error);
    }
  }
  function highlight(event: FocusEvent) {
    const el = event.target as HTMLElement;
    const id =
      event.type === "focusin"
        ? (el.closest<HTMLElement>('[id^="field-"]')?.id.slice(6) ??
          el.closest<HTMLElement>("[data-input]")?.dataset.input)
        : undefined;
    previewEl.value
      ?.querySelectorAll<HTMLElement>("[data-field]")
      .forEach((node) =>
        node.classList.toggle(
          "field-active",
          !!id && node.dataset.field === id,
        ),
      );
  }
  async function onPreviewClick(event: MouseEvent) {
    if (
      (event.target as HTMLElement | null)?.closest(
        '[data-node-id="merchant-icon"]',
      )
    )
      return cycleMerchantAvatar();
    const id = (event.target as Element).closest<HTMLElement>("[data-field]")
      ?.dataset.field;
    if (!id || busy.value || transitioning.value) return;
    const el = document.getElementById("field-" + id);
    const panel = el?.closest<HTMLElement>("[data-group]")?.dataset.group as
      Panel | undefined;
    if (!el || !panel) return;
    collapsed.value = { ...collapsed.value, [panel]: false };
    await nextTick();
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center", inline: "nearest" });
  }
  function onRootKeydown(event: KeyboardEvent) {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z") {
      event.preventDefault();
      undo(event.shiftKey);
    } else if (key === "y") {
      event.preventDefault();
      undo(true);
    }
  }
  function stamp() {
    const dt = new Date(),
      pad = (n: number) => String(n).padStart(2, "0");
    return (
      String(dt.getFullYear()) +
      pad(dt.getMonth() + 1) +
      pad(dt.getDate()) +
      "-" +
      pad(dt.getHours()) +
      pad(dt.getMinutes()) +
      pad(dt.getSeconds())
    );
  }
  async function exportImage() {
    if (!valid() || !d.value || busy.value) return;
    busy.value = true;
    message.value = "";
    const snapshot = structuredClone(d.value);
    try {
      const [exporter, png] = await Promise.all([
        import("../features/export/quick-export"),
        import("../features/export/png"),
      ]);
      const blob = await exporter.exportQuickPNG({
        snapshot,
        scale: scale.value,
        loadAsset: (ref: AssetRef) => session.loadAsset(ref),
        confirmDegradation: (items: ResourceDiagnostic[]) =>
          new Promise<boolean>((resolve) => {
            degradation.value = { items, resolve };
          }),
        onStatus: (status: string) => {
          message.value = status;
        },
      });
      if (blob)
        png.download(
          blob,
          (definition.value?.name ?? "mockup") + "-" + stamp() + ".png",
        );
    } catch (error) {
      fail(error);
    } finally {
      busy.value = false;
    }
  }
  function cancelDegradation() {
    const current = degradation.value;
    degradation.value = undefined;
    current?.resolve(false);
  }
  function confirmDegradation() {
    const current = degradation.value;
    degradation.value = undefined;
    current?.resolve(true);
  }
  function retrySave() {
    void action(() => (d.value ? session.retry() : session.start()));
  }
  function continueRecent() {
    void action(() => session.continueRecent());
  }
  function switchTemplate(id: TemplateId) {
    void action(() => session.switchTemplate(id));
  }
  function selectStyle(style: WechatStyle) {
    void action(async () => {
      if (session.draft?.templateId !== "wechat-details") {
        await session.switchTemplate("wechat-details");
        await nextTick();
      }
      const draft = session.draft;
      if (
        draft?.templateId !== "wechat-details" ||
        draft.content.style === style
      )
        return;
      const next = switchWechatStyle(draft.content, style);
      change(next);
      history?.commit(next);
      tick.value++;
      fit.value = true;
    });
  }
  function selectService(id: string) {
    void action(() => {
      const draft = session.draft;
      if (draft?.content.style !== "legacy") return;
      let next = draft.content;
      for (const item of serviceIds) {
        const key = "services." + item,
          shouldShow = item === id;
        if (next.visibility[key] !== shouldShow)
          next = applyQuickCommand(
            next,
            { type: "visibility", id: key, value: shouldShow },
            draft.templateId,
          );
      }
      if (next !== draft.content) {
        history ??= new QuickHistory(draft.content);
        history.commit(next);
        change(next);
      }
    });
  }
  async function confirmReload() {
    reload.value = false;
    try {
      await session.reloadConflict();
      history = new QuickHistory(structuredClone(session.draft!.content));
      invalid.value = {};
      inputEpoch.value++;
      message.value = "";
      tick.value++;
    } catch (error) {
      fail(error);
    }
  }

  // ----- lifecycle and sizing -------------------------------------------------
  watch(
    () => d.value?.templateId,
    async (id) => {
      if (!id || !d.value) return;
      history = new QuickHistory(structuredClone(d.value.content));
      focusBefore = undefined;
      invalid.value = {};
      collapsed.value = {};
      fit.value = true;
      tick.value++;
      await nextTick();
      document
        .querySelector('[data-template="' + id + '"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  );

  function fitPreview() {
    const el = previewEl.value,
      current = scene.value;
    if (!el || !current) return;
    const rect = el.getBoundingClientRect();
    zoom.value = Math.max(
      0.05,
      Math.min(
        (rect.width - 70) / current.width,
        (rect.height - 70) / current.height,
        1,
      ),
    );
  }
  watch(
    [
      previewEl,
      fit,
      () => scene.value?.width,
      () => scene.value?.height,
      () => d.value?.templateId,
    ],
    ([el, shouldFit]) => {
      observer?.disconnect();
      observer = undefined;
      if (!el || !shouldFit) return;
      if (typeof ResizeObserver === "undefined") {
        fitPreview();
        return;
      }
      observer = new ResizeObserver(fitPreview);
      observer.observe(el);
      fitPreview();
    },
    { flush: "post" },
  );
  function beforeUnload(event: BeforeUnloadEvent) {
    const draft = d.value;
    if (
      draft &&
      (session.persistedRevision !== draft.revision ||
        Object.keys(invalid.value).length)
    ) {
      event.preventDefault();
      event.returnValue = "";
    }
  }
  onMounted(() => {
    window.addEventListener("beforeunload", beforeUnload);
    void session.start().catch(fail);
    document.fonts?.addEventListener("loadingdone", refreshFonts);
    document.fonts?.addEventListener("loadingerror", refreshFonts);
    if (document.fonts?.ready)
      void document.fonts.ready.then(refreshFonts, refreshFonts);
    else refreshFonts();
  });
  onBeforeUnmount(() => {
    document.fonts?.removeEventListener("loadingdone", refreshFonts);
    document.fonts?.removeEventListener("loadingerror", refreshFonts);
    window.removeEventListener("beforeunload", beforeUnload);
    observer?.disconnect();
    session.dispose();
  });

  return {
    groups,
    panels,
    serviceChoices,
    serviceIds,
    compact,
    dark,
    message,
    collapsed,
    invalid,
    zoom,
    fit,
    scale,
    busy,
    fontsReady,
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
    hasInvalid,
    saveStatus,
    saveLabel,
    checking,
    health,
    checkHealth,
    canUndo,
    canRedo,
    begin,
    end,
    change,
    command,
    cancel,
    valid,
    undo,
    action,
    move,
    dragStart,
    dragOver,
    drop,
    dragEnd,
    chooseImage,
    cycleMerchantAvatar,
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
  };
}

function readInitialTheme(): boolean {
  try {
    return localStorage.getItem("pms.quick.theme") === "dark";
  } catch {
    return false;
  }
}
