// A lista repete a busca a cada tecla e a cada atualização. O texto dobrado fica no objeto
// e, se a mesma conversa voltar com o mesmo texto, também no id.
const byObject = new WeakMap();
const byId = new Map();

function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function contentsOf(chat) {
  const messages = Array.isArray(chat?.messages) ? chat.messages : [];
  const contents = [];
  for (const message of messages) contents.push(message?.content);
  return contents;
}

function unchanged(hit, title, contents) {
  if (!hit || hit.title !== title || hit.contents.length !== contents.length) return false;
  for (let index = 0; index < contents.length; index++) {
    if (hit.contents[index] !== contents[index]) return false;
  }
  return true;
}

function stampOf(title, contents) {
  let primary = 0x811c9dc5;
  let secondary = 5381;
  let chars = 0;
  const mix = (text) => {
    chars += text.length;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      primary = Math.imul(primary ^ code, 0x01000193);
      secondary = Math.imul(secondary, 33) ^ code;
    }
    primary = Math.imul(primary ^ 0xff, 0x01000193);
    secondary = Math.imul(secondary, 33) ^ 0xff;
  };
  mix(String(title ?? ''));
  for (const content of contents) mix(String(content ?? ''));
  return `${chars}:${contents.length}:${primary >>> 0}:${secondary >>> 0}`;
}

function foldParts(title, contents) {
  const parts = [fold(title)];
  for (const content of contents) parts.push(fold(content));
  return parts;
}

function searchable(chat) {
  const title = chat?.title;
  const contents = contentsOf(chat);
  const hit = byObject.get(chat);
  if (unchanged(hit, title, contents)) return hit.parts;
  const id = chat?.id;
  let parts;
  if (id !== undefined && id !== null && id !== '') {
    const stamp = stampOf(title, contents);
    const known = byId.get(id);
    parts = known && known.stamp === stamp ? known.parts : foldParts(title, contents);
    byId.set(id, { stamp, parts });
  } else parts = foldParts(title, contents);
  byObject.set(chat, { title, contents, parts });
  return parts;
}

function matches(chat, needle) {
  if (!chat || typeof chat !== 'object') return false;
  const parts = searchable(chat);
  for (const part of parts) if (part.includes(needle)) return true;
  return false;
}

function prune(chats) {
  if (byId.size === 0) return;
  const live = new Set();
  for (const chat of chats) {
    const id = chat?.id;
    if (id !== undefined && id !== null && id !== '') live.add(id);
  }
  for (const id of byId.keys()) if (!live.has(id)) byId.delete(id);
}

export function conversationGroups(chats, query = '', noModel = '') {
  const source = Array.isArray(chats) ? chats : [];
  prune(source);
  const needle = fold(query).trim();
  const filtered = needle ? source.filter((chat) => matches(chat, needle)) : source;
  const byRecent = (a, b) => (b.at || 0) - (a.at || 0);
  const groups = [];
  const pinned = filtered.filter((chat) => chat.pinned).sort(byRecent);
  if (pinned.length) groups.push({ id: 'pinned', pinned: true, items: pinned });
  const models = new Map();
  for (const chat of filtered.filter((item) => !item.pinned).sort(byRecent)) {
    const key =
      chat.preferred_model ||
      chat.messages?.findLast?.((message) => message.model)?.model ||
      noModel;
    if (!models.has(key)) models.set(key, []);
    models.get(key).push(chat);
  }
  for (const [id, items] of models) groups.push({ id, pinned: false, items });
  return groups;
}
