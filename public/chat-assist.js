import { format, t } from "./i18n.js";
import { createChatDrop } from "./chat-drop.js";
function presets() {
  return [
    [t("assist.preset.summarize.name"), t("assist.preset.summarize.text")],
    [t("assist.preset.review.name"), t("assist.preset.review.text")],
    [t("assist.preset.explain.name"), t("assist.preset.explain.text")],
    [t("assist.preset.bug.name"), t("assist.preset.bug.text")],
    [t("assist.preset.plan.name"), t("assist.preset.plan.text")],
    [t("assist.preset.research.name"), t("assist.preset.research.text")],
    [t("assist.preset.compare.name"), t("assist.preset.compare.text")],
    [t("assist.preset.table.name"), t("assist.preset.table.text")],
    [t("assist.preset.email.name"), t("assist.preset.email.text")],
    [t("assist.preset.learn.name"), t("assist.preset.learn.text")],
    [t("assist.preset.idea.name"), t("assist.preset.idea.text")],
    [t("assist.preset.slides.name"), t("assist.preset.slides.text")],
  ];
}
function localChunkLabel(count) {
  if (count === 1) return format("assist.localChunks.one", { count });
  return format("assist.localChunks.many", { count });
}
function sourcesLabel(count) {
  if (count === 1) return format("assist.sources.one", { count });
  return format("assist.sources.many", { count });
}
function searchFoundLabel(count) {
  if (count === 1) return format("assist.searchFound.one", { count });
  return format("assist.searchFound.many", { count });
}
const profiles = {
  chat: {
    enabled: false,
    web: false,
    computer: false,
    files: false,
    terminal: false,
    readOnly: true,
  },
  local: {
    enabled: true,
    web: false,
    computer: true,
    files: true,
    terminal: false,
    readOnly: true,
  },
  research: {
    enabled: true,
    web: true,
    computer: true,
    files: false,
    terminal: false,
    readOnly: true,
  },
};
export const ATTACH_ACCEPT =
  ".pdf,.docx,.xlsx,.csv,.txt,.md,.json,.js,.ts,.tsx,.py,.html,.css,.yaml,.yml,.rs,.go,.java,.c,.cpp";
const ATTACH_EXTENSIONS = new Set(ATTACH_ACCEPT.split(","));
const ATTACH_LIMIT = 4;
const ATTACH_BYTES = 12 * 1024 ** 2;
export function attachmentRejection(file, count) {
  if (count >= ATTACH_LIMIT) return t("assist.reject.limit");
  if (Number(file?.size) > ATTACH_BYTES) return format("assist.reject.size", { name: file.name });
  const name = String(file?.name || "");
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if (!ATTACH_EXTENSIONS.has(ext)) return t("assist.reject.type");
  return "";
}
export function createChatAssist({
  api,
  E,
  toast,
  isVisible,
  current,
  getChat,
  isBusy,
  ensureChat,
  insert,
  onFork,
  onProject,
  getAccess,
  setAccess,
  getFolder,
}) {
  const $ = (s) => document.querySelector(s),
    files = new Map();
  let uploading = false;
  const key = () => current() || "new";
  const attachments = (id = key()) => files.get(id) || [];
  function dialog(title, body) {
    $("#chat-assist-dialog")?.remove();
    const d = document.createElement("dialog");
    d.id = "chat-assist-dialog";
    d.className = "chat-assist-dialog";
    d.innerHTML = `<div class="dialog-head"><h2>${E(title)}</h2><button class="icon-button" data-assist-close aria-label="${E(t("assist.close"))}">×</button></div>${body}`;
    document.body.append(d);
    d.querySelector("[data-assist-close]").onclick = () => d.close();
    d.showModal();
    return d;
  }
  function toolbar() {
    return `<div class="chat-assist-bar"><button type="button" class="quiet" data-assist="attach" title="${t("assist.attach.title")}">${t("assist.attach")}</button><button type="button" class="quiet" data-assist="prompts">${t("assist.prompts")}</button><button type="button" class="quiet" data-assist="memory">${t("assist.memory")}</button><button type="button" class="quiet" data-assist="search">${t("assist.search")}</button><label class="chat-profile"><span class="sr-only">${t("assist.profile.label")}</span><select id="chat-tool-profile" aria-label="${t("assist.profile.label")}"><option value="custom">${t("assist.profile.custom")}</option><option value="chat">${t("assist.profile.chat")}</option><option value="local">${t("assist.profile.local")}</option><option value="research">${t("assist.profile.research")}</option></select></label><input id="chat-attachment-files" type="file" accept="${ATTACH_ACCEPT}" multiple hidden></div><div id="chat-attachment-drafts" class="chat-attachment-drafts" hidden></div><p id="chat-tool-hint" class="chat-tool-hint"></p>`;
  }
  function paint() {
    if (!isVisible() || !$("#chat-attachment-drafts")) return;
    const list = attachments();
    const el = $("#chat-attachment-drafts");
    el.hidden = !list.length && !uploading;
    const signature = JSON.stringify([
      uploading,
      list.map((a) => [a.id, a.name, a.truncated, a.pages.length]),
    ]);
    if (el.dataset.signature !== signature) {
      el.dataset.signature = signature;
      const frag = document.createDocumentFragment();
      for (const a of list) {
        const chip = document.createElement("span");
        chip.className = "chat-attachment-chip";
        chip.title = a.truncated
          ? t("assist.partialTitle")
          : format("assist.chunksTitle", { count: a.pages.length });
        chip.append(document.createTextNode(a.name + (a.truncated ? t("assist.partial") : "")));
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.removeAttachment = a.id;
        button.setAttribute("aria-label", format("assist.remove", { name: a.name }));
        button.textContent = "×";
        chip.append(button);
        frag.append(chip);
      }
      if (uploading) {
        const status = document.createElement("span");
        status.setAttribute("role", "status");
        status.textContent = t("assist.reading");
        frag.append(status);
      }
      el.replaceChildren(frag);
    }
    const access = getAccess();
    const matching = Object.entries(profiles).find(([, v]) =>
      Object.entries(v).every(([k, value]) => access[k] === value),
    );
    $("#chat-tool-profile").value = matching?.[0] || "custom";
    $("#chat-tool-hint").textContent = !access.enabled
      ? t("assist.hint.off")
      : access.readOnly
        ? `${t("assist.hint.readOnly")}${access.files && !getFolder() ? t("assist.hint.needFolder") : ""}`
        : t("assist.hint.write");
    document
      .querySelectorAll(
        "[data-assist],#chat-tool-profile,[data-remove-attachment],[data-assist-fork],[data-assist-project]",
      )
      .forEach((b) => (b.disabled = isBusy() || uploading));
  }
  function attachmentTitle(a) {
    const label = localChunkLabel(a.pages.length);
    return label + (a.truncated ? t("assist.partialRead") : "");
  }
  function extras(m) {
    return (
      (m.attachments?.length
        ? `<div class="message-attachments">${m.attachments.map((a) => `<span title="${E(attachmentTitle(a))}">${E(a.name)}${a.truncated ? t("assist.partial") : ""}</span>`).join("")}</div>`
        : "") +
      (m.sources?.length
        ? `<details class="chat-sources"><summary>${E(sourcesLabel(m.sources.length))}</summary>${m.sources.map((s) => `<div><strong>[${E(s.citation)}] ${E(s.name)}</strong><small>${E(s.location)}</small><blockquote>${E(s.text)}</blockquote></div>`).join("")}</details>`
        : "")
    );
  }
  function actions(m) {
    return m.status !== "pending"
      ? `<button class="quiet" data-assist-fork="${m.id}" data-edit="${m.role === "user"}">${m.role === "user" ? t("assist.editFork") : t("assist.fork")}</button>${m.role === "assistant" && m.status === "complete" ? `<button class="quiet" data-assist-project="${m.id}">${t("assist.saveProject")}</button>` : ""}`
      : "";
  }
  async function memory() {
    const chat = await ensureChat();
    const d = dialog(
      t("assist.memoryTitle"),
      `<p>${t("assist.memoryBody")}</p><form id="chat-memory-form"><textarea id="chat-memory-text" rows="8" maxlength="6000" placeholder="${E(t("assist.memoryPlaceholder"))}">${E(chat.memory || "")}</textarea><p class="muted">${t("assist.memoryNote")}</p><button class="primary">${t("assist.memorySave")}</button><p role="status" class="assist-error"></p></form>`,
    );
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const b = d.querySelector(".primary");
      b.disabled = true;
      try {
        await api(`/chats/${chat.id}/memory`, {
          method: "POST",
          body: { memory: $("#chat-memory-text").value },
        });
        d.close();
        toast(t("assist.memorySaved"));
      } catch (e) {
        d.querySelector(".assist-error").textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
  }
  function prompts() {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem("localneuron-prompts") || "[]")
        .filter(
          (p) =>
            typeof p.name === "string" &&
            p.name.length <= 80 &&
            typeof p.text === "string" &&
            p.text.length <= 6000,
        )
        .slice(0, 100);
    } catch {}
    const all = [...presets().map(([name, text]) => ({ name, text })), ...saved];
    const d = dialog(
      t("assist.promptsTitle"),
      `<p>${t("assist.promptsBody")}</p><div class="prompt-workspace"><aside><input id="chat-prompt-search" placeholder="${E(t("assist.promptsSearch"))}" aria-label="${E(t("assist.promptsSearch"))}"><div id="chat-prompt-list"></div></aside><section><label>${t("assist.promptsName")}<input id="chat-prompt-name" maxlength="80" placeholder="${E(t("assist.promptsNamePlaceholder"))}"></label><label>${t("assist.promptsInstruction")}<textarea id="chat-prompt-text" rows="8" maxlength="6000"></textarea></label><div class="actions"><button class="primary" id="chat-prompt-use">${t("assist.promptsUse")}</button><button class="secondary" id="chat-prompt-save">${t("assist.promptsSave")}</button></div><p id="chat-prompt-status" role="status"></p></section></div>`,
    );
    const list = () => {
      $("#chat-prompt-list").innerHTML = all
        .map((p, i) => ({ p, i }))
        .filter(({ p }) =>
          p.name
            .toLocaleLowerCase()
            .includes($("#chat-prompt-search").value.toLocaleLowerCase()),
        )
        .map(
          ({ p, i }) =>
            `<button class="quiet" data-prompt-index="${i}">${E(p.name)}</button>`,
        )
        .join("");
    };
    list();
    $("#chat-prompt-search").oninput = list;
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-prompt-index]");
      if (b) {
        const p = all[Number(b.dataset.promptIndex)];
        $("#chat-prompt-name").value = p.name;
        $("#chat-prompt-text").value = p.text;
      }
    });
    $("#chat-prompt-use").onclick = () => {
      const text = $("#chat-prompt-text").value.trim();
      if (text) {
        insert(text);
        d.close();
      }
    };
    $("#chat-prompt-save").onclick = () => {
      const name = $("#chat-prompt-name").value.trim(),
        text = $("#chat-prompt-text").value.trim();
      if (!name || !text) {
        $("#chat-prompt-status").textContent = t("assist.promptsNeedBoth");
        return;
      }
      if (saved.length >= 100) {
        $("#chat-prompt-status").textContent = t("assist.promptsLimit");
        return;
      }
      try {
        saved.push({ name, text });
        localStorage.setItem("localneuron-prompts", JSON.stringify(saved));
        all.push({ name, text });
        list();
        $("#chat-prompt-status").textContent = t("assist.promptsSaved");
      } catch (e) {
        $("#chat-prompt-status").textContent = t("assist.promptsSaveFailed");
      }
    };
  }
  function search() {
    const chat = getChat();
    if (!chat?.messages.length) {
      toast(t("assist.searchEmpty"));
      return;
    }
    const d = dialog(
      t("assist.searchTitle"),
      `<input id="chat-message-search" type="search" placeholder="${E(t("assist.searchPlaceholder"))}" aria-label="${E(t("assist.searchLabel"))}"><p id="chat-search-count" role="status"></p><div id="chat-message-results"></div>`,
    );
    $("#chat-message-search").oninput = () => {
      const q = $("#chat-message-search").value.toLocaleLowerCase().trim();
      const matches = q
        ? chat.messages.filter((m) =>
            (
              m.content +
              " " +
              (m.attachments || []).map((a) => a.name).join(" ")
            )
              .toLocaleLowerCase()
              .includes(q),
          )
        : [];
      $("#chat-search-count").textContent =
        searchFoundLabel(matches.length) +
        (matches.length > 100 ? t("assist.searchFound.more") : "");
      $("#chat-message-results").innerHTML = matches
        .slice(0, 100)
        .map(
          (m) =>
            `<button class="chat-search-result" data-jump-message="${m.id}"><strong>${m.role === "user" ? t("assist.searchYou") : t("assist.searchAi")}</strong><span>${E(m.content.slice(Math.max(0, m.content.toLocaleLowerCase().indexOf(q) - 50), Math.max(0, m.content.toLocaleLowerCase().indexOf(q) - 50) + 220))}</span></button>`,
        )
        .join("");
    };
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-jump-message]");
      if (b) {
        d.close();
        const target = document.querySelector(
          `[data-message-id="${b.dataset.jumpMessage}"]`,
        );
        target?.scrollIntoView({ block: "center", behavior: "smooth" });
        target?.classList.add("search-target");
        setTimeout(() => target?.classList.remove("search-target"), 2500);
      }
    });
    $("#chat-message-search").focus();
  }
  function readAttachment(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(Error(t("assist.readFailed")));
      reader.readAsDataURL(file);
    });
  }
  const blocked = () =>
    uploading || isBusy() || Boolean(document.querySelector("dialog[open]"));
  async function attachSelected(selected) {
    if (!isVisible() || blocked()) return;
    const target = key();
    uploading = true;
    paint();
    try {
      for (const file of selected) {
        const reason = attachmentRejection(file, attachments(target).length);
        if (reason) throw Error(reason);
        const data = await readAttachment(file);
        const a = await api("/chats/attachments", {
          method: "POST",
          body: { name: file.name, data },
        });
        files.set(target, [...attachments(target), a]);
      }
    } catch (e) {
      if (isVisible()) toast(e.message);
    } finally {
      uploading = false;
      paint();
    }
  }
  document.addEventListener("change", async (e) => {
    if (!isVisible()) return;
    if (e.target.id === "chat-tool-profile") {
      const profile = profiles[e.target.value];
      if (profile && !isBusy()) {
        setAccess({ ...getAccess(), ...profile });
        paint();
      }
      return;
    }
    if (e.target.id !== "chat-attachment-files" || blocked()) return;
    const selected = [...e.target.files];
    e.target.value = "";
    await attachSelected(selected);
  });
  document.addEventListener("click", async (e) => {
    if (!isVisible()) return;
    const b = e.target.closest("button");
    if (
      !b ||
      !b.matches(
        "[data-assist],[data-remove-attachment],[data-assist-fork],[data-assist-project]",
      )
    )
      return;
    try {
      if (b.dataset.removeAttachment && !isBusy()) {
        files.set(
          key(),
          attachments().filter((a) => a.id !== b.dataset.removeAttachment),
        );
        paint();
      }
      if (b.dataset.assist && !isBusy() && !uploading) {
        if (b.dataset.assist === "attach") $("#chat-attachment-files").click();
        if (b.dataset.assist === "prompts") prompts();
        if (b.dataset.assist === "memory") await memory();
        if (b.dataset.assist === "search") search();
      }
      if (b.dataset.assistFork && !isBusy()) {
        b.disabled = true;
        const result = await api(`/chats/${current()}/fork`, {
          method: "POST",
          body: {
            message: b.dataset.assistFork,
            edit: b.dataset.edit === "true",
          },
        });
        files.set(result.id, result.attachments);
        await onFork(result);
        toast(t("assist.forked"));
      }
      if (b.dataset.assistProject && !isBusy()) {
        b.disabled = true;
        const p = await api(`/chats/${current()}/to-pro`, {
          method: "POST",
          body: { message: b.dataset.assistProject },
        });
        onProject(p.id);
      }
    } catch (e) {
      toast(e.message);
    } finally {
      if (b.isConnected) b.disabled = isBusy() || uploading;
    }
  });
  createChatDrop({
    isActive: isVisible,
    isBlocked: blocked,
    onFiles: attachSelected,
  });
  return {
    toolbar,
    paint,
    extras,
    actions,
    attachments,
    busy: () => uploading,
    clear: (id) => files.delete(id),
    move: (from, to) => {
      if (files.has(from)) {
        files.set(to, files.get(from));
        files.delete(from);
      }
    },
    close: () => $("#chat-assist-dialog")?.close(),
  };
}
