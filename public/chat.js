import { format, setText, t, textLocale } from "./i18n.js";
import {
  newConversationShortcutTitle,
  runNewConversationShortcut,
} from "./chat-shortcut.js";
import { writeChatOfflineLine } from "./chat-offline-line.js";
import { createWindowTitle } from "./chat-title.js";
import {
  GUEST_START_KEY,
  guestStartHtml,
  guestStartNext,
  guestStartPrompt,
  guestStartState,
  modelForGuestStart,
  showGuestStart,
} from "./guest-start.js";
import { writeChatModelLabel } from "./chat-model-label.js";
import { conversationGroups } from "./chat-list.js";
import { noModelLoaded, noModelLoadedHtml } from "./chat-no-model.js";
import {
  readStoredSends,
  recordSentMessage,
  syncChatInputHint,
} from "./chat-input-hint.js";
import { isAtBottom, onJumpClick, syncJumpButton } from "./chat-jump.js";
import { mascotHTML } from "./mascot.js";
import { replySpeedText } from "./reply-speed.js";
import { createChatAssist } from "./chat-assist.js";
import { icon } from "./icons.js";
import {
  beginMessageEdit,
  editButton,
  messageEditDraft,
  messageEditOnInput,
} from "./chat-edit.js";
import { createVoice } from "./voice.js";
import { marked } from "./vendor/marked.js";
import DOMPurify from "./vendor/purify.js";
marked.setOptions({ gfm: true, breaks: true });
function markdown(text) {
  // A standalone numeric answer is text, not an empty Markdown list item.
  if (/^\s*\d+[.)]\s*$/.test(text)) return `<p>${text.trim()}</p>`;
  return DOMPurify.sanitize(marked.parse(text), {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "em",
      "del",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "ul",
      "ol",
      "li",
      "blockquote",
      "pre",
      "code",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "hr",
      "a",
    ],
    ALLOWED_ATTR: ["href", "title", "start"],
    ALLOW_DATA_ATTR: false,
  });
}
export function createChatUI({
  api,
  escape,
  toast,
  showLibrary,
  isVisible,
  openProject,
}) {
  const $ = (selector) => document.querySelector(selector),
    drafts = new Map();
  const voice = createVoice({
    api,
    toast,
    escape,
    isVisible,
    captureTarget: () => current || "new",
    insert: (text, target) => {
      const input = $("#chat-input");
      if (input && isVisible() && target === (current || "new")) {
        input.value += (input.value ? "\n" : "") + text;
        drafts.set(target, input.value);
        input.focus();
      } else {
        const draft = drafts.get(target) || "";
        drafts.set(target, draft + (draft ? "\n" : "") + text);
      }
    },
  });
  const defaults = {
    context: 16384,
    max_tokens: 8192,
    temperature: 0.7,
    top_p: 0.95,
    reasoning: "auto",
    system:
      "Você é um assistente prestativo. Responda em português, salvo pedido em outro idioma. Desenvolva sua resposta conforme a pergunta. Reconheça incertezas. Use Markdown quando ajudar a leitura.",
  };
  let optimization = localStorage.getItem('localneuron-optimization') || 'manual';
  let options = { ...defaults };
  try {
    options = {
      ...defaults,
      ...JSON.parse(localStorage.getItem("colmeia-generation") || "{}"),
    };
  } catch {}
  let access = {
    enabled: true,
    web: false,
    computer: true,
    files: false,
    terminal: false,
    readOnly: false,
    format: "native",
  };
  try {
    access = {
      ...access,
      ...JSON.parse(localStorage.getItem("colmeia-access") || "{}"),
    };
  } catch {}
  let assistant = { folder: null, approvals: [] };
  let chats = [],
    current = null,
    models = null,
    preferred = localStorage.getItem("colmeia-model") || "",
    focusWhenReady = false,
    preparing = false,
    refreshBusy = false,
    panelOpen = false,
    lastHTML = "",
    editing = null;
  function renameDialog(title, label = t("chat.renameTitle"), max = 100) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.innerHTML = `<form method="dialog"><h2>${escape(label)}</h2><label>${escape(label)}<input name="title" maxlength="${max}" required value="${escape(title)}"></label><div class="actions"><button class="primary" value="save">${t("chat.save")}</button><button class="secondary" value="cancel" formnovalidate>${t("chat.cancel")}</button></div></form>`;
      document.body.append(dialog);
      dialog.addEventListener(
        "close",
        () => {
          const value =
            dialog.returnValue === "save"
              ? dialog.querySelector("input").value
              : null;
          dialog.remove();
          resolve(value);
        },
        { once: true },
      );
      dialog.showModal();
      dialog.querySelector("input").select();
    });
  }
  const efforts = [
    ["off", t("chat.level.off")],
    ["auto", t("chat.level.auto")],
    ["low", t("chat.level.low")],
    ["medium", t("chat.level.medium")],
    ["high", t("chat.level.high")],
  ];
  const selected = () => chats.find((c) => c.id === current),
    pending = () =>
      chats.some((c) => c.messages.some((m) => m.status === "pending"));
  function cancelMessageEdit(restore) {
    if (!editing) return;
    const id = current || "new";
    const draft = messageEditDraft(editing);
    editing = null;
    if (restore) {
      drafts.set(id, draft);
      const input = $("#chat-input");
      if (input) input.value = draft;
    }
    if ($("#chat-messages")) draw();
  }
  const windowTitle = createWindowTitle();
  let windowBlurred = document.hasFocus() === false;
  function windowIsFocused() {
    if (windowBlurred || document.visibilityState === "hidden") return false;
    return document.hasFocus() !== false;
  }
  function showAppTitle() {
    const chat = selected();
    const next = windowTitle.update({
      chats,
      conversation: chat ? { id: chat.id, title: chat.title } : null,
      focused: windowIsFocused(),
      visible: false,
    });
    if (document.title !== next.title) document.title = next.title;
  }
  function paintWindowTitle() {
    if (!isVisible()) {
      showAppTitle();
      return;
    }
    const chat = selected();
    const next = windowTitle.update({
      chats,
      conversation: chat ? { id: chat.id, title: chat.title } : null,
      focused: windowIsFocused(),
      visible: true,
    });
    if (document.title !== next.title) document.title = next.title;
  }
  function restoreWindowTitle() {
    if (!isVisible()) {
      showAppTitle();
      return;
    }
    const next = windowTitle.clearReady();
    if (document.title !== next.title) document.title = next.title;
  }
  window.addEventListener("blur", () => {
    windowBlurred = true;
  });
  window.addEventListener("focus", () => {
    windowBlurred = false;
    restoreWindowTitle();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      windowBlurred = true;
      return;
    }
    windowBlurred = document.hasFocus() === false;
    restoreWindowTitle();
  });
  paintWindowTitle();
  const assist = createChatAssist({
    api,
    E: escape,
    toast,
    isVisible,
    current: () => current,
    getChat: selected,
    isBusy: () => preparing || pending() || voice.busy(),
    getFolder: () => assistant.folder,
    getAccess: () => access,
    setAccess: (value) => {
      access = value;
      localStorage.setItem("colmeia-access", JSON.stringify(access));
      syncQuick();
    },
    ensureChat: async () => {
      if (!current) {
        const previous = "new";
        current = (await api("/chats", { method: "POST", body: {} })).id;
        assist.move(previous, current);
        if (drafts.has(previous)) {
          drafts.set(current, drafts.get(previous));
          drafts.delete(previous);
        }
      }
      chats = await api("/chats");
      draw();
      return selected();
    },
    insert: (text) => {
      const input = $("#chat-input");
      input.value += (input.value ? "\n\n" : "") + text;
      drafts.set(current || "new", input.value);
      input.focus();
    },
    onFork: async (result) => {
      await voice.stop();
      cancelMessageEdit(true);
      current = result.id;
      chats = await api("/chats");
      drafts.set(current, result.draft);
      $("#chat-input").value = result.draft;
      lastHTML = "";
      draw();
      $("#chat-input").focus();
    },
    onProject: (id) => openProject(id),
  });
  const accessHTML = () =>
    `<details class="assistant-access"><summary>${t("chat.tools")} · ${access.enabled ? t("chat.access.on") : t("chat.access.off")} <span class="muted">${t("chat.access.adjust")}</span></summary><label class="mode-label"><input type="checkbox" data-access="enabled" ${access.enabled ? "checked" : ""}> ${t("chat.access.tools")}</label><button type="button" class="quiet" data-agent-offline>${t("chat.access.offline")}</button><div class="capability-row">${[
      ["computer", t("chat.access.computer")],
      ["web", t("chat.access.web")],
      ["files", t("chat.access.files")],
      ["terminal", t("chat.access.terminal")],
      ["readOnly", t("chat.access.readOnly")],
    ]
      .map(
        ([key, label]) =>
          `<label><input type="checkbox" data-access="${key}" ${access[key] ? "checked" : ""}> ${label}</label>`,
      )
      .join(
        "",
      )}<button class="quiet" type="button" data-agent-folder>${t("chat.access.folder")}</button></div><p id="agent-folder"></p><details><summary>${t("chat.access.compat")}</summary><label>${t("chat.access.format")}<select data-access="format"><option value="native" ${access.format === "native" ? "selected" : ""}>${t("chat.access.native")}</option><option value="json" ${access.format === "json" ? "selected" : ""}>${t("chat.access.json")}</option></select></label></details><p class="muted">${t("chat.access.note")}</p></details>`;
  const optionsHTML = () =>
    `<details class="generation-settings" ${panelOpen ? "open" : ""}><summary>${t("chat.options.summaryLabel")} <span id="settings-summary"></span></summary><div class="generation-grid"><label>${t("chat.options.context")}<select data-option="context">${[2048, 4096, 8192, 16384, 32768, 65536, 131072].map((n) => `<option value="${n}" ${options.context === n ? "selected" : ""}></option>`).join("")}</select></label><label>${t("chat.options.max")}<select data-option="max_tokens">${[512, 2048, 4096, 8192, 16384, 32768].map((n) => `<option value="${n}" ${options.max_tokens === n ? "selected" : ""}>${n.toLocaleString(textLocale())} ${t("chat.tokens")}</option>`).join("")}</select></label><label>${t("chat.options.creativity")}<input type="number" min="0" max="2" step="0.1" data-option="temperature"></label><label>${t("chat.options.reasoning")}<select data-option="reasoning">${[
      ["auto", t("chat.options.modelDefault")],
      ["off", t("chat.options.reasoningOff")],
      ["low", t("chat.level.low")],
      ["medium", t("chat.level.medium")],
      ["high", t("chat.level.high")],
    ]
      .map(
        ([v, l]) =>
          `<option value="${v}" ${options.reasoning === v ? "selected" : ""}>${l}</option>`,
      )
      .join(
        "",
      )}</select></label><label class="system-instructions">${t("chat.options.system")}<textarea rows="3" maxlength="16000" data-option="system"></textarea></label></div><p>${t("chat.options.help")}</p><button type="button" class="quiet" data-chat-reset>${t("chat.options.reset")}</button></details>`;
  function fillChatFields() {
    const summary = $("#settings-summary");
    if (summary)
      setText(summary, "chat.options.summary", {
        context: (Number(options.context) / 1024).toFixed(0),
        tokens: Math.min(Number(options.max_tokens), Number(options.context) / 2),
      });
    document.querySelectorAll('[data-option="context"] option').forEach((option) => {
      setText(option, "chat.options.contextValue", { count: Number(option.value) / 1024 });
    });
    const temperature = document.querySelector('[data-option="temperature"]');
    if (temperature) temperature.value = String(options.temperature ?? "");
    const system = document.querySelector('[data-option="system"]');
    if (system) system.value = String(options.system ?? "");
    const folder = $("#agent-folder");
    if (!folder) return;
    if (assistant.folder) setText(folder, "chat.access.folderValue", { path: assistant.folder });
    else setText(folder, "chat.access.folderEmpty");
  }
  function paintText(node, key, vars) {
    const next = format(key, vars);
    if (node.textContent !== next) setText(node, key, vars);
  }
  function fillRenderedMessages(root, rendered) {
    root.querySelectorAll("[data-chat-offline]").forEach((node) => {
      writeChatOfflineLine(node);
    });
    root.querySelectorAll("[data-i18n-steps]").forEach((node) => {
      const message = rendered[Number(node.dataset.i18nSteps)];
      paintText(node, "chat.steps", { count: (message?.activities || []).filter((item) => item.tool !== "mcp_unsupported").length });
    });
    root.querySelectorAll("[data-i18n-download]").forEach((node) => {
      const message = rendered[Number(node.dataset.i18nDownload)];
      const step = message?.activities?.[Number(node.dataset.i18nStep)];
      paintText(node, "chat.downloadFile", { name: step?.filename || t("chat.file") });
    });
    root.querySelectorAll("[data-i18n-stats]").forEach((node) => {
      const stats = rendered[Number(node.dataset.i18nStats)]?.stats;
      if (!stats || typeof node.replaceChildren !== "function") return;
      const chunks = [format("chat.stats.ran", { seconds: (stats.elapsed_ms / 1000).toFixed(1) })];
      if (stats.review_ms)
        chunks.push(format("chat.stats.review", { seconds: (stats.review_ms / 1000).toFixed(1) }));
      if (stats.completion_tokens) chunks.push(`${stats.completion_tokens} ${t("chat.tokens")}`);
      if (stats.omitted_messages)
        chunks.push(format("chat.stats.omitted", { count: stats.omitted_messages }));
      if (stats.finish_reason === "length") chunks.push(t("chat.stats.length"));
      const text = chunks.join(" · ");
      if (node.textContent === text) return;
      const doc = node.ownerDocument;
      node.replaceChildren(
        ...chunks.flatMap((chunk, index) => {
          const nodes = [];
          if (index) nodes.push(doc.createTextNode(" · "));
          nodes.push(doc.createTextNode(chunk));
          return nodes;
        }),
      );
    });
    root.querySelectorAll("[data-i18n-previous]").forEach((node) => {
      const message = rendered[Number(node.dataset.i18nPrevious)];
      paintText(node, "chat.previous", { count: message?.versions?.length || 0 });
    });
    root.querySelectorAll("[data-chat-model]").forEach((node) => {
      const message = rendered[Number(node.dataset.chatModel)];
      const installed = models?.installed?.find(
        (item) => item.key === message?.model || item.loaded_instances?.some((loaded) => loaded.id === message?.model),
      );
      writeChatModelLabel(node, installed?.display_name || message?.model || t("chat.localAi"));
    });
  }
  async function render(model, options = {}) {
    const focusAfter = Boolean(options.focusComposer);
    focusWhenReady = focusAfter;
    if (model) preferred = model;
    $("#content").innerHTML = `<div class="loading">${t("shell.loading")}</div>`;
    try {
      [chats, models, assistant] = await Promise.all([
        api("/chats"),
        api("/model-library"),
        api("/assistant"),
      ]);
      if (!isVisible()) {
        focusWhenReady = false;
        paintWindowTitle();
        return;
      }
      if (
        !models.available &&
        !models.integrated_available &&
        models.lms_available
      ) {
        try {
          await api("/model-library/engine", { method: "POST", body: {} });
          models = await api("/model-library");
        } catch {}
      }
      if (model)
        preferred =
          models.installed.find(
            (m) =>
              m.key === model ||
              m.loaded_instances?.some((i) => i.id === model),
          )?.key || model;
      const available = models.installed.length
        ? models.installed.map((m) => ({
            id: m.key,
            name: m.display_name || m.key,
          }))
        : models.models.map((id) => ({ id, name: id }));
      if (!available.some((m) => m.id === preferred)) {
        if (options.pinModel && preferred)
          available.push({ id: preferred, name: options.modelName || preferred });
        else
          preferred =
            models.installed.find(
              (m) => m.key.startsWith("gguf:") && m.size_bytes >= 1500000000,
            )?.key ||
            models.installed.find(
              (m) => m.loaded_instances?.length && m.size_bytes >= 1500000000,
            )?.key ||
            models.installed.find((m) => m.loaded_instances?.length)?.key ||
            available[0]?.id ||
            "";
      }
      $("#content").innerHTML =
        `<div class="chat-layout"><aside class="chat-history" id="chat-history" aria-label="${t('chat.history.label')}" hidden><div class="chat-history-head"><strong>${t('chat.history.title')}</strong><button class="quiet" data-chat-history aria-label="${t('chat.history.close')}">×</button></div><button class="secondary" data-chat-new title="${newConversationShortcutTitle()}">${t('chat.history.new')}</button><input id="chat-search" class="history-search" placeholder="${t('chat.history.search')}" aria-label="${t('chat.history.search')}"><div id="chat-list"></div><div id="chat-manage"></div></aside><section class="chat-main" aria-label="${t('chat.main')}"><div class="chat-model-bar"><button class="secondary" data-chat-history aria-controls="chat-history" aria-expanded="false" title="${t('chat.history.label')}">${icon("history")}<span>${t('chat.history.title')}</span></button><label for="chat-model"><span class="sr-only">${t('chat.model.label')}</span><select id="chat-model">${available.map((m) => `<option value="${escape(m.id)}" ${preferred === m.id ? "selected" : ""}></option>`).join("") || `<option value="">${t('chat.model.empty')}</option>`}</select></label><button class="secondary" data-chat-new title="${newConversationShortcutTitle()}" aria-label="${t('chat.new')}">${icon("plus")}</button><button class="secondary" data-chat-settings title="${t('chat.settingsTitle')}">${icon("settings")}<span>${t('chat.settings')}</span></button></div>${!models.available ? `<div class="notice warn">${t("chat.needModel")} <button class="quiet" data-chat-library>${t("chat.openModels")}</button></div>` : ""}<div id="chat-approvals"></div><div class="chat-thread"><div id="chat-messages" class="chat-messages" role="log" aria-label="${t('chat.messages')}" aria-live="off" tabindex="0"></div><button type="button" class="chat-jump" id="chat-jump" data-chat-jump hidden data-i18n="chat.jump" data-i18n-aria="chat.jump" aria-controls="chat-messages" aria-label="${t('chat.jump')}">${t('chat.jump')}</button></div><form id="chat-form" class="chat-composer">${noModelLoadedHtml(escape, { hidden: true })}${assist.toolbar()}<div class="quick-controls"><button type="button" class="quick-internet" data-chat-web aria-pressed="false" title="${t('chat.web.titleOff')}">${t('chat.web.quickOff')}</button><label class="effort-control" for="chat-effort"><span>${t('chat.effort')} <output id="effort-label"></output></span><input type="range" id="chat-effort" min="0" max="4" step="1" aria-describedby="effort-help"><span id="effort-help" class="sr-only">${t('chat.effortHelp')}</span></label></div><div class="voice-panel" data-voice-panel hidden><div class="voice-recording-line"><div class="voice-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><strong data-voice-time role="status"></strong><button class="quiet" type="button" data-voice-retry hidden>${t('chat.voice.retry')}</button><button class="quiet" type="button" data-voice-discard aria-label="${t('chat.voice.discardLabel')}">${t('chat.voice.discard')}</button></div><small data-voice-hint></small></div><label class="sr-only" for="chat-input">${t('chat.input.label')}</label><textarea id="chat-input" rows="2" maxlength="131072" placeholder="${t('chat.input.placeholder')}" required></textarea><p id="chat-input-hint" class="chat-input-hint" data-i18n="chat.input.hint" hidden></p><div class="composer-bottom"><div class="composer-tools"><button type="button" class="quiet" data-chat-settings title="${t('chat.tools.title')}">${t('chat.tools')}</button><button type="button" class="quiet" data-chat-bottom title="${t('chat.bottom.title')}">${t('chat.bottom')}</button><button type="button" class="quiet" data-chat-font aria-pressed="false" title="${t('chat.font')}">A＋</button></div><span id="chat-status" role="status"></span><button type="button" class="secondary" data-chat-stop hidden>${t('chat.stop')}</button><button type="button" class="voice-button" data-chat-voice aria-label="${t('chat.voice.record')}" title="${t('chat.voice.record')}"></button><button type="submit" class="primary" id="chat-send">${t('chat.send')} ${icon("arrow")}</button></div></form><p class="chat-footnote" id="chat-connection-note"></p></section></div><dialog class="chat-settings-dialog" id="chat-settings"><div class="dialog-head"><h2>${t('chat.dialog.title')}</h2><button class="icon-button" data-chat-settings-close aria-label="${t('chat.dialog.close')}">×</button></div><div class="actions"><button class="secondary" data-chat-library>${t('chat.dialog.download')}</button>${models.mlx_available ? `<button class="secondary" data-import-mlx>${t("chat.dialog.mlx")}</button>` : ""}</div><button class="quiet" data-voice-settings>${t('chat.dialog.voice')}</button><div id="model-guidance" class="model-guidance"></div>${optionsHTML()}<div class="optimization-control"><span class="plan-tag">PRO</span><label>${t("chat.optimize.label")}<select id="chat-optimization">${[['manual',t('chat.optimize.manual')],['economy',t('chat.optimize.economy')],['balanced',t('chat.optimize.balanced')],['extended',t('chat.optimize.extended')]].map(([k,l])=>`<option value="${k}" ${optimization===k?"selected":""}>${l}</option>`).join("")}</select></label><p>${t('chat.optimize.help')}</p></div>${accessHTML()}</dialog>`;
      document.querySelectorAll("#chat-model option").forEach((option) => {
        const model = available.find((item) => item.id === option.value);
        if (model) writeChatModelLabel(option, model.name);
      });
      fillChatFields();
      $("#chat-input").value = drafts.get(current || "new") || "";
      lastHTML = "";
      draw();
      guidance();
      $(".generation-settings").open = true;
      $(".assistant-access").open = true;
      $(".chat-main").classList.toggle(
        "large-text",
        localStorage.getItem("colmeia-large-text") === "true",
      );
      $("[data-chat-font]").setAttribute(
        "aria-pressed",
        String($(".chat-main").classList.contains("large-text")),
      );
      if (focusWhenReady) {
        focusWhenReady = false;
        $("#chat-input")?.focus();
      }
    } catch (error) {
      focusWhenReady = false;
      if (isVisible())
        $("#content").innerHTML =
          `<div class="notice warn">${escape(error.message)}</div><button class="secondary" data-chat-library>${t("chat.openModelsPlain")}</button>`;
    }
  }
  function guidance() {
    const key = $("#chat-model")?.value,
      m = models?.installed.find((m) => m.key === key);
    if (!$("#model-guidance")) return;
    const tiny = m?.size_bytes && m.size_bytes < 1500000000;
    const effective = m?.loaded_instances?.[0]?.config?.context_length;
    $("#model-guidance").textContent = key?.startsWith("exo:") ? t("chat.guidance.exo") : tiny
      ? t("chat.guidance.tiny")
      : m
        ? effective > options.context
          ? format("chat.guidance.context", { context: Math.round(effective / 1024), limit: options.context / 1024 })
          : t("chat.guidance.ready")
        : "";
  }
  function syncQuick() {
    if (!$("#chat-effort")) return;
    const index = Math.max(
      0,
      efforts.findIndex(([key]) => key === options.reasoning),
    );
    $("#chat-effort").value = index;
    $("#chat-effort").setAttribute("aria-valuetext", efforts[index][1]);
    $("#effort-label").textContent = efforts[index][1];
    const online = access.enabled && access.web;
    const button = $("[data-chat-web]");
    button.setAttribute("aria-pressed", String(online));
    button.innerHTML =
      icon("globe") +
      "<span>" +
      (online ? t("chat.internet.on") : t("chat.internet.off")) +
      "</span>";
    button.title = online
      ? t("chat.internet.disable")
      : t("chat.internet.enable");
    $("#chat-connection-note").textContent = $("#chat-model")?.value.startsWith("exo:") ? t("chat.note.exo")+(online?t("chat.note.exoOn"):t("chat.note.exoOff")) : online
      ? t("chat.note.localOn")
      : t("chat.note.localOff");
    document.querySelectorAll("[data-access]").forEach((e) => {
      if (e.type === "checkbox") e.checked = Boolean(access[e.dataset.access]);
    });
    const reasoning = $("[data-option=reasoning]");
    if (reasoning) reasoning.value = options.reasoning;
  }
  function readGuestStart() {
    try {
      return guestStartState(localStorage.getItem(GUEST_START_KEY));
    } catch {
      return "";
    }
  }
  function writeGuestStart(state) {
    try {
      localStorage.setItem(GUEST_START_KEY, state);
    } catch {}
  }
  function rememberGuestStart() {
    const state = readGuestStart();
    const next = guestStartNext(state, { chats });
    if (next && next !== state) writeGuestStart(next);
    return next || state;
  }
  function dismissGuestStart() {
    writeGuestStart("dismissed");
    lastHTML = "";
    draw();
    $("#chat-input")?.focus();
  }
  function draw() {
    paintWindowTitle();
    if (!isVisible() || !$("#chat-messages")) return;
    const groups = conversationGroups(chats, $("#chat-search").value, t("chat.noModel"));
    const listHTML =
      groups
        .map((group, index) => {
          const summary = group.pinned
            ? `<summary class="chat-pin-summary">${icon("pin")}<span>${t("chat.pinned")}</span> · ${group.items.length}</summary>`
            : `<summary><span data-chat-group="${index}"></span> · ${group.items.length}</summary>`;
          const items = group.items
            .map(
              (c) =>
                `<button data-chat-id="${c.id}" class="${c.id === current ? "selected" : ""}${c.pinned ? " pinned" : ""}">${c.pinned ? icon("pin") : ""}${escape(c.title)}${c.bot_id ? " · Bot" : ""}${c.messages.some((m) => m.status === "pending") ? " · …" : ""}</button>`,
            )
            .join("");
          return `<details open class="chat-model-group${group.pinned ? " chat-pin-group" : ""}">${summary}${items}</details>`;
        })
        .join("") || `<p class="muted">${t("chat.none")}</p>`;
    const list = $("#chat-list");
    if (list.dataset.skeleton !== listHTML) {
      list.dataset.skeleton = listHTML;
      list.innerHTML = listHTML;
    }
    list.querySelectorAll("[data-chat-group]").forEach((node) => {
      const group = groups[Number(node.dataset.chatGroup)];
      if (!group || group.pinned) return;
      const installed = models?.installed?.find((item) => item.key === group.id);
      writeChatModelLabel(node, installed?.display_name || group.id || "");
    });
    const pinnedNow = Boolean(selected()?.pinned);
    const manageHTML = current
      ? `<button class="quiet" data-chat-pin aria-pressed="${pinnedNow ? "true" : "false"}">${icon("pin")}${pinnedNow ? t("chat.unpin") : t("chat.pin")}</button><button class="quiet" data-chat-rename>${t('chat.rename')}</button><button class="quiet" data-chat-export>${t('chat.export')}</button><button class="quiet" data-chat-delete>${t('chat.delete')}</button>`
      : "";
    if ($("#chat-manage").innerHTML !== manageHTML)
      $("#chat-manage").innerHTML = manageHTML;
    const messages = selected()?.messages || [],
      target = $("#chat-messages"),
      atBottom = isAtBottom(target);
    const approvals = assistant.approvals.filter((a) => a.chat_id === current);
    const approvalHTML = approvals
      .map(
        (a) =>
          `<section class="approval-card"><span class="eyebrow">${t('chat.review.eyebrow')}</span><h3>${escape(a.label)}</h3><pre>${escape(a.preview)}</pre><div class="actions"><button class="primary" data-agent-approve="${a.id}" data-allow="true">${t('chat.review.allow')}</button><button class="secondary" data-agent-approve="${a.id}" data-allow="false">${t('chat.review.deny')}</button></div><p>${t('chat.review.expire')}</p></section>`,
      )
      .join("");
    if ($("#chat-approvals").innerHTML !== approvalHTML)
      $("#chat-approvals").innerHTML = approvalHTML;
    const guestState = rememberGuestStart();
    const lastUserId = [...messages].reverse().find((item) => item.role === "user")?.id;
    const editingLocked = preparing || messages.some((item) => item.status === "pending");
    const html = messages.length
      ? messages
          .map((m, index) => {
            const stats = m.stats;
            const steps = (m.activities || []).flatMap((activity, step) => activity.tool === "mcp_unsupported" ? [] : [{ ...activity, step }]);
            const unsupported = (m.activities || []).some((activity) => activity.tool === "mcp_unsupported");
            return `<article class="chat-message ${m.role}" data-message-id="${m.id}">${m.role === "assistant" && index === messages.length - 1 ? mascotHTML(m.error || m.status === "error" || m.status === "stopped" ? "attention" : m.status === "pending" ? "thinking" : "success", "reply") : ""}<strong>${m.role === "user" ? t("chat.you") : `<span data-chat-model="${index}"></span>`}</strong><div class="message-text">${m.role === "assistant" ? markdown(m.content || "") : escape(m.content)}</div>${m.status === "pending" && !m.content ? `<p class="thinking-label">${m.phase === "thinking" ? t("chat.thinking") : t("chat.preparingReply")}</p>` : ""}${m.error ? `<p class="message-error">${escape(m.error)}</p>` : ""}${unsupported ? `<p class="notice" role="status">${t("chat.mcp.unsupported")}</p>` : ""}${steps.length ? `<details class="tool-activity" ${m.status === "pending" ? "open" : ""}><summary><span data-i18n-steps="${index}"></span></summary>${steps.map((a) => `<div class="tool-step"><span>${a.status === "complete" ? "✓" : a.status === "error" || a.status === "denied" ? "!" : "◌"}</span><div><strong>${escape(a.label)}</strong><small>${escape(a.detail || { running: t("chat.step.running"), approval: t("chat.step.approval"), complete: t("chat.step.complete"), denied: t("chat.step.denied"), error: t("chat.step.error") }[a.status] || a.status)}</small>${a.artifact ? `<a class="quiet" href="/v1/assistant/artifacts/${escape(a.artifact)}" download><span data-i18n-download="${index}" data-i18n-step="${a.step}"></span></a>${a.previous_artifact ? ` <a class="quiet" href="/v1/assistant/artifacts/${escape(a.previous_artifact)}" download>${t("chat.previousFile")}</a>` : ""}` : ""}</div></div>`).join("")}</details>` : ""}${stats ? `<div class="answer-stats"><span data-i18n-stats="${index}"></span></div>` : ""}${replySpeedText(m.stats)}${assist.extras(m)}<div class="answer-actions">${assist.actions(m)}${m.content ? `<button class="quiet" data-chat-copy="${m.id}">${t("chat.copy")}</button>` : ""}${editButton({ message: m, lastUserId, busy: editingLocked, pressed: editing?.id === m.id, label: t("chat.edit"), icon: icon("pencil") })}${m.role === "assistant" && index === messages.length - 1 && m.status !== "pending" ? `<button class="quiet" data-chat-retry>${t("chat.retry")}</button>${stats?.finish_reason === "length" ? `<button class="quiet" data-chat-continue>${t("chat.continue")}</button>` : ""}` : ""}${m.versions?.length ? `<details><summary><span data-i18n-previous="${index}"></span></summary>${m.versions.map((v) => `<div class="previous-answer">${v.question ? `<p class="muted">${t("chat.previousQuestion")}</p><p>${escape(v.question)}</p>` : ""}${markdown(v.content || v.error || t("chat.interrupted"))}</div>`).join("")}</details>` : ""}</div></article>`;
          })
          .join("")
      : `<div class="chat-welcome">${showGuestStart({ state: guestState, messages, chats }) ? guestStartHtml(escape) : ""}${mascotHTML("welcome", "chat")}<span class="eyebrow">${t("chat.welcome.eyebrow")}</span><h2>${t("chat.welcome.title")}</h2><p>${t("chat.welcome.body")}</p><p class="chat-offline-line" data-chat-offline></p><div class="chat-suggestions"><button data-chat-example="${t("chat.suggest.explain.prompt")}">${t("chat.suggest.explain.label")}</button><button data-chat-example="${t("chat.suggest.edit.prompt")}">${t("chat.suggest.edit.label")}</button><button data-chat-example="${t("chat.suggest.idea.prompt")}">${t("chat.suggest.idea.label")}</button></div>${!preferred ? `<button class="primary" data-chat-library>${t("chat.firstModel")}</button>` : ""}</div>`;
    if (html !== lastHTML) {
      target.innerHTML = html;
      lastHTML = html;
      target.querySelectorAll("a:not([download])").forEach((a) => {
        a.target = "_blank";
        a.rel = "noreferrer noopener";
      });
      target.querySelectorAll("pre").forEach((pre) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "copy-code";
        button.textContent = t("chat.copyCode");
        button.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(
              pre.querySelector("code")?.textContent || "",
            );
            toast(t("chat.copiedCode"));
          } catch (error) {
            toast(error.message);
          }
        });
        pre.append(button);
      });
      if (target.querySelector(".guest-start")) target.scrollTop = 0;
      else if (atBottom) target.scrollTop = target.scrollHeight;
    }
    fillRenderedMessages(target, messages);
    voice.paint();
    assist.paint();
    syncQuick();
    const active = pending();
    $("#chat-send").disabled =
      preparing || active || voice.busy() || assist.busy();
    if (!voice.busy() && $("[data-chat-voice]"))
      $("[data-chat-voice]").disabled = preparing || active;
    $("#chat-model").disabled = preparing || active;
    $("[data-chat-stop]").hidden = !active;
    $("[data-chat-stop]").disabled = preparing;
    document
      .querySelectorAll(
        "[data-option],[data-access],[data-agent-folder],[data-import-mlx],[data-agent-offline],[data-chat-web],#chat-effort",
      )
      .forEach((el) => (el.disabled = preparing || active));
    $("#chat-status").textContent = preparing
      ? t("chat.status.preparing")
      : active
        ? assistant.approvals.length
          ? t("chat.status.review")
          : chats.some((c) =>
                c.messages.some(
                  (m) => m.status === "pending" && m.phase === "thinking",
                ),
              )
            ? t("chat.status.thinking")
            : t("chat.status.answering")
        : assist.busy()
          ? t("chat.status.reading")
          : "";
    syncChatInputHint($("#chat-input"), $("#chat-input-hint"), {
      welcome: messages.length === 0,
      sent: readStoredSends(localStorage),
    });
    const composer = $("#chat-input");
    if (composer)
      composer.placeholder = editing
        ? t("chat.edit.placeholder")
        : t("chat.input.placeholder");
    syncJumpButton($("#chat-jump"), target);
  }
  async function send(retry = false) {
    if (preparing || pending() || voice.busy() || assist.busy()) return;
    const input = $("#chat-input"),
      draftId = current || "new",
      content = retry ? "" : input.value.trim(),
      key = $("#chat-model").value,
      editId = retry || !editing?.id ? "" : editing.id;
    if (!retry && !content) {
      if (editId) {
        editing = null;
        drafts.set(draftId, "");
        if ($("#chat-messages")) draw();
      }
      return;
    }
    if (noModelLoaded(key)) {
      const note = $("#chat-no-model");
      if (note) note.hidden = false;
      if (input) drafts.set(draftId, input.value);
      return;
    }
    preparing = true;
    draw();
    try {
      let instance = key, effectiveOptions = {...options};
      if (optimization !== 'manual' && !key.startsWith('exo:')) {
        const subscription = await api('/subscription');
        if (!subscription.active) {
          optimization = 'manual'; localStorage.setItem('localneuron-optimization',optimization);
          if ($('#chat-optimization')) $('#chat-optimization').value = 'manual';
          toast(t("chat.toast.pro"));
        } else {
          const tuning = await api('/pro/optimize',{method:'POST',body:{key,mode:optimization,options}});
          effectiveOptions = tuning.options; toast(tuning.explanation);
        }
      }
      if (/^(gguf|mlx|exo):/.test(key) || models.api === "lmstudio") {
        const result = await api("/model-library/load", {
          method: "POST",
          body: { key, context: effectiveOptions.context },
        });
        instance = result.instance_id;
        const entry = models.installed.find((m) => m.key === key);
        if (entry)
          entry.loaded_instances = [
            { id: instance, config: result.load_config },
          ];
        guidance();
        if (
          result.load_config?.context_length &&
          result.load_config.context_length < effectiveOptions.context
        )
          toast(
            format("chat.toast.context", { count: result.load_config.context_length }),
          );
      }
      if (!current) {
        current = (await api("/chats", { method: "POST", body: {} })).id;
        assist.move(draftId, current);
        drafts.set(current, input.value);
        drafts.delete(draftId);
      }
      if (editId && editing?.id !== editId) return;
      await api(`/chats/${current}/send`, {
        method: "POST",
        body: {
          model: instance,
          model_key: key,
          content: retry ? t("chat.retryPrompt") : content,
          options: effectiveOptions,
          retry,
          ...(editId ? { edit: editId } : {}),
          access,
          attachments: retry || editId ? [] : assist.attachments(current),
        },
      });
      if (!retry) {
        recordSentMessage(localStorage);
        if (!editId) assist.clear(current);
        editing = null;
        if (input.value.trim() === content) {
          input.value = "";
          drafts.delete(draftId);
          drafts.delete(current);
        } else {
          drafts.delete(draftId);
          drafts.set(current, input.value);
        }
      }
      chats = await api("/chats");
      draw();
      $("#chat-messages")?.scrollTo({ top: $("#chat-messages").scrollHeight });
      syncJumpButton($("#chat-jump"), $("#chat-messages"));
    } catch (error) {
      toast(error.message);
    } finally {
      preparing = false;
      draw();
    }
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "chat-effort") {
      options.reasoning = efforts[Number(e.target.value)]?.[0] || "auto";
      localStorage.setItem("colmeia-generation", JSON.stringify(options));
      syncQuick();
    }
    if (e.target.id === "chat-input") {
      if (editing && !messageEditOnInput(editing, e.target.value)) {
        editing = null;
        drafts.set(current || "new", "");
        if ($("#chat-messages")) draw();
        return;
      }
      drafts.set(current || "new", e.target.value);
    }
    if (e.target.id === "chat-search") draw();
  });
  document.addEventListener('change', async e=>{
    if(e.target.id!=='chat-optimization')return;
    const selected=e.target.value;
    if(selected!=='manual') { try { const plan=await api('/subscription');if(!plan.active){e.target.value='manual';document.dispatchEvent(new CustomEvent('localneuron:pro-required',{detail:{feature:'performance'}}));return;} }catch(error){toast(error.message);e.target.value=optimization;return;} }
    optimization=selected;localStorage.setItem('localneuron-optimization',selected);
  });
  document.addEventListener("change", (e) => {
    if (e.target.dataset.access) {
      access[e.target.dataset.access] =
        e.target.dataset.access === "format"
          ? e.target.value
          : e.target.checked;
      localStorage.setItem("colmeia-access", JSON.stringify(access));
    }
    if (e.target.id === "chat-model") {
      preferred = e.target.value;
      localStorage.setItem("colmeia-model", preferred);
      if (preferred) {
        const note = $("#chat-no-model");
        if (note) note.hidden = true;
      }
      guidance();
    }
    if (e.target.dataset.option) {
      const key = e.target.dataset.option;
      options[key] = ["system", "reasoning"].includes(key)
        ? e.target.value
        : Number(e.target.value);
      localStorage.setItem("colmeia-generation", JSON.stringify(options));
      setText($("#settings-summary"), "chat.options.summary", {
        context: options.context / 1024,
        tokens: Math.min(options.max_tokens, options.context / 2),
      });
      guidance();
    }
    syncQuick();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && e.isComposing) return;
    if (e.key === "Escape" && e.target.closest?.(".guest-start")) {
      e.preventDefault();
      dismissGuestStart();
      return;
    }
    if (runNewConversationShortcut(e)) return;
    if (e.key === "Escape" && editing && e.target?.id === "chat-input") {
      e.preventDefault();
      cancelMessageEdit(true);
      $("#chat-input")?.focus();
      return;
    }
    if (e.key === "Escape" && $("#chat-history") && !$("#chat-history").hidden) {
      toggleHistory(false);
      return;
    }
    if (
      e.key === "Escape" &&
      editing &&
      isVisible() &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      cancelMessageEdit(true);
      $("#chat-input")?.focus();
      return;
    }
    if (
      e.key === "Escape" &&
      isVisible() &&
      !document.querySelector("dialog[open]")
    ) {
      const stopButton = $("[data-chat-stop]");
      if (stopButton && !stopButton.hidden && !stopButton.disabled) {
        e.preventDefault();
        stopButton.click();
        return;
      }
    }
    if (
      e.target.id === "chat-input" &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing
    ) {
      e.preventDefault();
      send();
    }
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id === "chat-form") {
      e.preventDefault();
      send();
    }
  });
  function toggleHistory(open) {
    const history = $("#chat-history");
    if (!history) return;
    history.hidden = open === undefined ? !history.hidden : !open;
    document
      .querySelectorAll("[data-chat-history]")
      .forEach((b) => b.setAttribute("aria-expanded", String(!history.hidden)));
    if (!history.hidden) $("#chat-search").focus();
    else $(".chat-model-bar [data-chat-history]")?.focus();
  }
  document.addEventListener(
    "scroll",
    (event) => {
      const scroller = event.target;
      if (!scroller || scroller.id !== "chat-messages") return;
      syncJumpButton($("#chat-jump"), scroller);
    },
    true,
  );
  document.addEventListener("click", async (e) => {
    if (onJumpClick(e, $("#chat-messages"))) return;
    const b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.hasAttribute("data-chat-web")) {
        access.web = !(access.enabled && access.web);
        if (access.web) access.enabled = true;
        localStorage.setItem("colmeia-access", JSON.stringify(access));
        syncQuick();
      } else if (b.hasAttribute("data-chat-history")) toggleHistory();
      else if (b.hasAttribute("data-chat-settings"))
        $("#chat-settings").showModal();
      else if (b.hasAttribute("data-chat-settings-close"))
        $("#chat-settings").close();
      else if (b.hasAttribute("data-chat-bottom"))
        $("#chat-messages").scrollTo({
          top: $("#chat-messages").scrollHeight,
          behavior: "smooth",
        });
      else if (b.hasAttribute("data-chat-font")) {
        const large = $(".chat-main").classList.toggle("large-text");
        localStorage.setItem("colmeia-large-text", String(large));
        b.setAttribute("aria-pressed", String(large));
      } else if (b.hasAttribute("data-import-mlx")) {
        const folder = window.colmeiaDesktop
          ? await window.colmeiaDesktop.chooseFolder()
          : await renameDialog(
              "",
              t("chat.mlx.path"),
              2048,
            );
        if (folder) {
          b.disabled = true;
          preparing = true;
          toast(t("chat.mlx.copying"));
          try {
            const model = await api("/model-library/import-mlx", {
              method: "POST",
              body: { folder },
            });
            preferred = model.key;
            localStorage.setItem("colmeia-model", preferred);
            await render(model.key);
            toast(t("chat.mlx.done"));
          } finally {
            preparing = false;
            draw();
          }
        }
      } else if (b.hasAttribute("data-agent-offline")) {
        access.web = false;
        access.terminal = false;
        localStorage.setItem("colmeia-access", JSON.stringify(access));
        document
          .querySelectorAll('[data-access="web"],[data-access="terminal"]')
          .forEach((el) => (el.checked = false));
        syncQuick();
        toast(
          t("chat.toast.offline"),
        );
      } else if (b.hasAttribute("data-agent-folder")) {
        let folder;
        if (window.colmeiaDesktop)
          folder = await window.colmeiaDesktop.chooseFolder();
        else
          folder = await renameDialog(
            assistant.folder || "",
            t("chat.folder.path"),
            2048,
          );
        if (folder) {
          assistant = await api("/assistant/folder", {
            method: "POST",
            body: { folder },
          });
          setText($("#agent-folder"), "chat.access.folderValue", { path: assistant.folder });
        }
      } else if (b.dataset.agentApprove) {
        b.disabled = true;
        await api("/assistant/approve", {
          method: "POST",
          body: {
            id: b.dataset.agentApprove,
            allow: b.dataset.allow === "true",
          },
        });
        assistant = await api("/assistant");
        draw();
      } else if (b.hasAttribute("data-chat-choose-model")) {
        cancelMessageEdit(true);
        const input = $("#chat-input");
        if (input) drafts.set(current || "new", input.value);
        showLibrary({ smallLocalFirst: true });
      } else if (b.hasAttribute("data-chat-library")) {
        $("#chat-settings")?.close();
        showLibrary();
      } else if (b.hasAttribute("data-chat-new")) {
        if (preparing) return;
        await voice.stop();
        cancelMessageEdit(true);
        current = null;
        toggleHistory(false);
        $("#chat-input").value = drafts.get("new") || "";
        lastHTML = "";
        draw();
        $("#chat-input").focus();
      } else if (b.dataset.chatId) {
        if (preparing) return;
        await voice.stop();
        cancelMessageEdit(true);
        current = b.dataset.chatId;
        const savedModel=selected()?.preferred_model;if(savedModel&&models.installed.some(m=>m.key===savedModel)){$("#chat-model").value=savedModel;preferred=savedModel;guidance();}
        toggleHistory(false);
        $("#chat-input").value = drafts.get(current) || "";
        lastHTML = "";
        draw();
        $("#chat-messages").scrollTop = $("#chat-messages").scrollHeight;
        syncJumpButton($("#chat-jump"), $("#chat-messages"));
      } else if (b.dataset.guestStart) {
        if (!isVisible() || !$("#chat-input") || preparing || pending() || voice.busy() || assist.busy()) return;
        const prompt = guestStartPrompt(b.dataset.guestStart);
        if (!prompt) return;
        cancelMessageEdit(false);
        const input = $("#chat-input");
        const key = modelForGuestStart({
          installed: models?.installed || [],
          catalog: models?.catalog || [],
        });
        input.value = prompt;
        drafts.set(current || "new", prompt);
        input.focus();
        const select = $("#chat-model");
        if (!key || !select) {
          toast(t("chat.needModel"));
          showLibrary();
          return;
        }
        select.value = key;
        if (select.value !== key) {
          toast(t("chat.needModel"));
          showLibrary();
          return;
        }
        preferred = key;
        localStorage.setItem("colmeia-model", preferred);
        guidance();
        b.disabled = true;
        await send();
      } else if (b.hasAttribute("data-guest-start-close")) {
        dismissGuestStart();
      } else if (b.dataset.chatExample) {
        cancelMessageEdit(false);
        $("#chat-input").value = b.dataset.chatExample;
        drafts.set(current || "new", b.dataset.chatExample);
        $("#chat-input").focus();
      } else if (b.dataset.chatCopy) {
        const m = selected()?.messages.find((m) => m.id === b.dataset.chatCopy);
        if (m) {
          await navigator.clipboard.writeText(m.content);
          toast(t("chat.copied"));
        }
      } else if (b.dataset.chatEdit) {
        if (preparing || pending() || b.disabled) return;
        const messages = selected()?.messages || [];
        const message = messages.find((m) => m.id === b.dataset.chatEdit);
        const lastUserId = [...messages].reverse().find((m) => m.role === "user")?.id;
        if (!message || message.role !== "user" || message.id !== lastUserId || !message.content)
          return;
        const input = $("#chat-input");
        if (!input) return;
        if (editing?.id === message.id) {
          input.focus();
          return;
        }
        editing = beginMessageEdit(input.value, message);
        input.value = message.content;
        drafts.set(current || "new", input.value);
        draw();
        input.focus();
        const end = input.value.length;
        if (typeof input.setSelectionRange === "function")
          input.setSelectionRange(end, end);
      } else if (b.hasAttribute("data-chat-stop")) {
        for (const c of chats.filter((c) =>
          c.messages.some((m) => m.status === "pending"),
        ))
          await api(`/chats/${c.id}/stop`, { method: "POST", body: {} });
        chats = await api("/chats");
        draw();
      } else if (b.hasAttribute("data-chat-retry")) await send(true);
      else if (b.hasAttribute("data-chat-continue")) {
        cancelMessageEdit(false);
        $("#chat-input").value =
          t("chat.continuePrompt");
        await send();
      } else if (b.hasAttribute("data-chat-reset")) {
        options = { ...defaults };
        localStorage.setItem("colmeia-generation", JSON.stringify(options));
        await render();
      } else if (b.hasAttribute("data-chat-pin")) {
        const chat = selected();
        if (!chat || !current) return;
        await api(`/chats/${current}/pin`, {
          method: "POST",
          body: { pinned: !chat.pinned },
        });
        chats = await api("/chats");
        draw();
      } else if (b.hasAttribute("data-chat-rename")) {
        const title = await renameDialog(selected()?.title || "");
        if (title?.trim()) {
          await api(`/chats/${current}/rename`, {
            method: "POST",
            body: { title: title.trim() },
          });
          chats = await api("/chats");
          draw();
        }
      } else if (b.hasAttribute("data-chat-delete")) {
        if (
          confirm(
            t("chat.deleteConfirm"),
          )
        ) {
          await api(`/chats/${current}`, { method: "DELETE" });
          drafts.delete(current);
          current = null;
          chats = await api("/chats");
          lastHTML = "";
          draw();
        }
      } else if (b.hasAttribute("data-chat-export")) {
        const c = selected();
        if (c) {
          const text =
              "# " +
              c.title +
              (c.memory ? "\n\n## " + t("chat.export.memory") + "\n\n" + c.memory : "") +
              "\n\n" +
              c.messages
                .map(
                  (m) =>
                    "## " +
                    (m.role === "user" ? t("chat.you") : m.model || t("chat.export.ai")) +
                    "\n\n" +
                    m.content +
                    (m.attachments?.length
                      ? "\n\n" + t("chat.export.attachments") +
                        m.attachments
                          .map(
                            (a) =>
                              a.name +
                              (a.truncated ? t("chat.export.partial") : ""),
                          )
                          .join(", ")
                      : "") +
                    (m.sources?.length
                      ? "\n\n" + t("chat.export.sources") + "\n" +
                        m.sources
                          .map(
                            (s) =>
                              "- [" +
                              s.citation +
                              "] " +
                              s.name +
                              " — " +
                              s.location,
                          )
                          .join("\n")
                      : "") +
                    (m.status !== "complete"
                      ? "\n\n" + format("chat.export.status", { status: m.status })
                      : ""),
                )
                .join("\n\n"),
            url = URL.createObjectURL(
              new Blob([text], { type: "text/markdown" }),
            ),
            a = document.createElement("a");
          a.href = url;
          a.download = t("chat.export.file");
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      }
    } catch (error) {
      toast(error.message);
    }
  });
  setInterval(async () => {
    if (!isVisible()) {
      showAppTitle();
      return;
    }
    if (refreshBusy || preparing) return;
    refreshBusy = true;
    try {
      [chats, assistant] = await Promise.all([
        api("/chats"),
        api("/assistant"),
      ]);
      draw();
    } catch {
    } finally {
      refreshBusy = false;
    }
  }, 700);
  return {
    render,
    openConversation: (id) => {
      current = id;
      if (selected()) paintWindowTitle();
    },
    showAppTitle,
    selectModel(id, name) {
      if (!id) return;
      preferred = id;
      localStorage.setItem("colmeia-model", id);
      const select = $("#chat-model");
      if (!select) return;
      let option = [...select.options].find((item) => item.value === id);
      if (!option) {
        option = document.createElement("option");
        option.value = id;
        select.append(option);
        writeChatModelLabel(option, name || id);
      }
      select.value = id;
      if (models?.installed && !models.installed.some((item) => item.key === id))
        models.installed.push({ key: id, display_name: name || id, loaded_instances: [] });
      if (models?.installed) guidance();
      draw();
    },
    focusComposer() {
      const input = $("#chat-input");
      if (!input) {
        focusWhenReady = true;
        return;
      }
      focusWhenReady = false;
      input.focus();
    },
    stopVoice: () => {
      assist.close();
      return voice.stop();
    },
  };
}
