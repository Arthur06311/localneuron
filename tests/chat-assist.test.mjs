import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { attachmentRejection, createChatAssist } from '../public/chat-assist.js';
import { useLocale } from '../public/i18n.js';
import ptBR from '../public/i18n/pt-BR.js';
import en from '../public/i18n/en.js';

function source(citation = '1') {
  return { citation, name: 'notas.txt', location: 'Linha 1', text: 'oi' };
}

function attachment(pages, truncated = false, name = 'notas.txt') {
  return { name, pages, truncated };
}

function summary(html) {
  return html.match(/<summary>([^<]*)<\/summary>/)[1];
}

function titleOf(html) {
  return html.match(/title="([^"]*)"/)[1];
}

const oneSource = { sources: [source()] };
const manySources = { sources: [source('1'), source('2'), source('3')] };
const oneChunk = { attachments: [attachment([{}])] };
const manyChunks = { attachments: [attachment([{}, {}, {}], true, 'longo.pdf')] };

async function withAssist(run, options = {}) {
  const toasts = [];
  const calls = [];
  const listeners = [];
  const stubs = {
    'chat-prompt-list': { innerHTML: '' },
    'chat-prompt-search': { value: '', oninput: null },
    'chat-prompt-name': { value: '' },
    'chat-prompt-text': { value: '' },
    'chat-prompt-use': { onclick: null },
    'chat-prompt-save': { onclick: null },
    'chat-prompt-status': { textContent: '' },
    'chat-memory-text': { value: 'prefere listas' },
    'chat-message-search': { value: '', oninput: null, focus() {} },
    'chat-search-count': { textContent: '' },
    'chat-message-results': { innerHTML: '' },
  };
  const form = { onsubmit: null };
  const primary = { disabled: false };
  let dialog = null;
  const doc = {
    body: { append() {} },
    createElement(tag) {
      const el = {
        id: '',
        className: '',
        hidden: true,
        innerHTML: '',
        children: [],
        listeners: [],
        setAttribute() {},
        append(child) {
          this.children.push(child);
        },
        addEventListener(type, fn) {
          this.listeners.push({ type, fn });
        },
        querySelector(sel) {
          if (sel === '[data-assist-close]') return { onclick: null };
          if (sel === 'form') return form;
          if (sel === '.primary') return primary;
          if (sel === '.assist-error') return { textContent: '' };
          return null;
        },
        close() {},
        showModal() {},
      };
      if (tag === 'dialog') dialog = el;
      return el;
    },
    createDocumentFragment() {
      return { append() {} };
    },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    querySelector(sel) {
      if (sel === 'dialog[open]') return null;
      if (typeof sel === 'string' && sel.startsWith('#')) return stubs[sel.slice(1)] || null;
      return null;
    },
  };
  class FakeFileReader {
    readAsDataURL() {
      if (options.failRead) {
        this.onerror();
        return;
      }
      this.result = 'data:application/octet-stream;base64,YQ==';
      this.onload();
    }
  }
  const previous = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    FileReader: Object.getOwnPropertyDescriptor(globalThis, 'FileReader'),
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'FileReader', { configurable: true, writable: true, value: FakeFileReader });
  const restore = (name, descriptor) => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  };
  try {
    const assist = createChatAssist({
      api: async (url, opts) => {
        calls.push({ url, body: opts?.body });
        if (String(url).endsWith('/fork')) return { id: 'fork-1', attachments: [] };
        return { id: 'a-1', name: opts?.body?.name, pages: [{}], truncated: false };
      },
      E: (value) => String(value ?? ''),
      toast(message) {
        toasts.push(message);
      },
      isVisible: () => true,
      current: () => 'chat-1',
      getChat: () => options.chat ?? { messages: [] },
      isBusy: () => false,
      ensureChat: async () => ({ id: 'chat-1', memory: '' }),
      insert() {},
      onFork: async () => {},
      onProject() {},
      getAccess: () => ({ enabled: false, web: false, computer: false, files: false, terminal: false, readOnly: true }),
      setAccess() {},
      getFolder: () => '',
    });
    const fire = async (type, event) => {
      const pending = [];
      for (const item of listeners) if (item.type === type) pending.push(item.fn(event));
      await Promise.all(pending);
    };
    const click = (dataset) => fire('click', {
      target: {
        closest() {
          return {
            dataset,
            disabled: false,
            isConnected: true,
            matches(sel) {
              return sel === '[data-assist],[data-remove-attachment],[data-assist-fork],[data-assist-project]';
            },
          };
        },
      },
    });
    await run({ assist, toasts, calls, fire, click, stubs, form, dialog: () => dialog });
  } finally {
    restore('document', previous.document);
    restore('FileReader', previous.FileReader);
    useLocale('pt-BR');
  }
}

test('trechos, ramificação e ações do Chat mudam com o idioma e o número', async () => {
  await withAssist(async (h) => {
    useLocale('pt-BR');
    assert.equal(summary(h.assist.extras(oneSource)), '1 trecho consultado');
    assert.equal(summary(h.assist.extras(manySources)), '3 trechos consultados');
    assert.doesNotMatch(summary(h.assist.extras(oneSource)), /trechos/);
    assert.equal(titleOf(h.assist.extras(oneChunk)), '1 trecho local');
    assert.equal(titleOf(h.assist.extras(manyChunks)), '3 trechos locais · leitura parcial');
    assert.match(h.assist.extras(manyChunks), /longo\.pdf · parcial/);
    assert.match(h.assist.actions({ id: 'u', role: 'user', status: 'complete' }), />Editar em nova conversa</);
    assert.match(h.assist.actions({ id: 'a', role: 'assistant', status: 'complete' }), />Ramificar daqui</);
    assert.match(h.assist.actions({ id: 'a', role: 'assistant', status: 'complete' }), />Salvar em Projetos · Pro</);
    assert.equal(h.assist.actions({ id: 'a', role: 'assistant', status: 'pending' }), '');

    useLocale('en');
    assert.equal(summary(h.assist.extras(oneSource)), '1 excerpt consulted');
    assert.equal(summary(h.assist.extras(manySources)), '3 excerpts consulted');
    assert.doesNotMatch(summary(h.assist.extras(oneSource)), /excerpts/);
    assert.equal(titleOf(h.assist.extras(oneChunk)), '1 local chunk');
    assert.equal(titleOf(h.assist.extras(manyChunks)), '3 local chunks · partial read');
    assert.match(h.assist.extras(manyChunks), /longo\.pdf · partial/);
    assert.match(h.assist.actions({ id: 'u', role: 'user', status: 'complete' }), />Edit in a new conversation</);
    assert.doesNotMatch(h.assist.actions({ id: 'u', role: 'user', status: 'complete' }), /Ramificar|Editar/);
    assert.match(h.assist.actions({ id: 'a', role: 'assistant', status: 'complete' }), />Branch from here</);
    assert.match(h.assist.actions({ id: 'a', role: 'assistant', status: 'complete' }), />Save to Projects · Pro</);
    assert.equal(h.assist.actions({ id: 'a', role: 'assistant', status: 'pending' }), '');
  });
});

test('toasts de memória, conversa vazia e ramificação saem nos dois idiomas', async () => {
  await withAssist(async (h) => {
    useLocale('pt-BR');
    await h.click({ assist: 'search' });
    assert.deepEqual(h.toasts, ['Esta conversa ainda não tem mensagens.']);
    h.toasts.length = 0;
    await h.click({ assistFork: 'm1', edit: 'false' });
    assert.deepEqual(h.toasts, ['Nova conversa criada; a original foi preservada.']);
    assert.equal(h.calls.at(-1).url, '/chats/chat-1/fork');
    h.toasts.length = 0;
    await h.click({ assist: 'memory' });
    assert.match(h.dialog().innerHTML, /Memória desta conversa/);
    assert.match(h.dialog().innerHTML, /aria-label="Fechar painel"/);
    assert.match(h.dialog().innerHTML, /Salvar memória/);
    await h.form.onsubmit({ preventDefault() {} });
    assert.deepEqual(h.toasts, ['Memória salva para as próximas respostas.']);

    useLocale('en');
    h.toasts.length = 0;
    await h.click({ assist: 'search' });
    assert.deepEqual(h.toasts, ['This conversation has no messages yet.']);
    h.toasts.length = 0;
    await h.click({ assistFork: 'm1', edit: 'true' });
    assert.deepEqual(h.toasts, ['New conversation created; the original was preserved.']);
    h.toasts.length = 0;
    await h.click({ assist: 'memory' });
    assert.match(h.dialog().innerHTML, /Memory for this conversation/);
    assert.match(h.dialog().innerHTML, /aria-label="Close panel"/);
    assert.match(h.dialog().innerHTML, /Save memory/);
    await h.form.onsubmit({ preventDefault() {} });
    assert.deepEqual(h.toasts, ['Memory saved for the next replies.']);
  });
});

test('a busca na conversa usa singular, plural e o aviso de corte', async () => {
  const few = [
    { id: '1', role: 'user', content: 'alfa único', attachments: [] },
    { id: '2', role: 'assistant', content: 'beta', attachments: [] },
    { id: '3', role: 'user', content: 'alfa de novo', attachments: [] },
  ];
  await withAssist(async (h) => {
    useLocale('pt-BR');
    await h.click({ assist: 'search' });
    h.stubs['chat-message-search'].value = 'beta';
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '1 mensagem encontrada');
    assert.match(h.stubs['chat-message-results'].innerHTML, />IA</);
    h.stubs['chat-message-search'].value = 'alfa';
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '2 mensagens encontradas');
    assert.match(h.stubs['chat-message-results'].innerHTML, />Você</);
    useLocale('en');
    h.stubs['chat-message-search'].value = 'beta';
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '1 message found');
    assert.match(h.stubs['chat-message-results'].innerHTML, />AI</);
    h.stubs['chat-message-search'].value = 'alfa';
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '2 messages found');
  }, { chat: { messages: few } });

  const many = Array.from({ length: 101 }, (_, index) => ({
    id: String(index),
    role: 'user',
    content: 'item',
    attachments: [],
  }));
  await withAssist(async (h) => {
    await h.click({ assist: 'search' });
    h.stubs['chat-message-search'].value = 'item';
    useLocale('pt-BR');
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '101 mensagens encontradas · mostrando as primeiras 100');
    useLocale('en');
    h.stubs['chat-message-search'].oninput();
    assert.equal(h.stubs['chat-search-count'].textContent, '101 messages found · showing the first 100');
  }, { chat: { messages: many } });
});

test('comandos reutilizáveis e a rejeição de anexo seguem o idioma ativo', async () => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
    },
  });
  try {
    await withAssist(async (h) => {
      useLocale('en');
      await h.click({ assist: 'prompts' });
      assert.deepEqual(h.toasts, []);
      assert.match(h.dialog().innerHTML, /Reusable commands/);
      assert.match(h.dialog().innerHTML, /Use in the draft/);
      assert.match(h.stubs['chat-prompt-list'].innerHTML, /Summarize a document/);
      assert.match(h.stubs['chat-prompt-list'].innerHTML, /Find a bug/);
      h.dialog().listeners.find((item) => item.type === 'click').fn({
        target: { closest: () => ({ dataset: { promptIndex: '0' } }) },
      });
      assert.equal(h.stubs['chat-prompt-name'].value, 'Summarize a document');
      assert.match(h.stubs['chat-prompt-text'].value, /Summarize the attachments/);
      h.stubs['chat-prompt-name'].value = ' ';
      h.stubs['chat-prompt-text'].value = '';
      h.stubs['chat-prompt-save'].onclick();
      assert.equal(h.stubs['chat-prompt-status'].textContent, 'Fill in the name and the instruction.');
      h.stubs['chat-prompt-name'].value = 'Ship';
      h.stubs['chat-prompt-text'].value = 'Write the notes.';
      h.stubs['chat-prompt-save'].onclick();
      assert.equal(h.stubs['chat-prompt-status'].textContent, 'Command saved on this device.');

      useLocale('pt-BR');
      await h.click({ assist: 'prompts' });
      assert.match(h.dialog().innerHTML, /Comandos reutilizáveis/);
      assert.match(h.stubs['chat-prompt-list'].innerHTML, /Resumir documento/);
      assert.match(h.stubs['chat-prompt-list'].innerHTML, /Ship/);
      h.stubs['chat-prompt-name'].value = '';
      h.stubs['chat-prompt-text'].value = 'texto';
      h.stubs['chat-prompt-save'].onclick();
      assert.equal(h.stubs['chat-prompt-status'].textContent, 'Preencha nome e instrução.');
    });
    store.set('localneuron-prompts', JSON.stringify(Array.from({ length: 100 }, (_, index) => ({
      name: `n${index}`,
      text: 't',
    }))));
    await withAssist(async (h) => {
      useLocale('pt-BR');
      await h.click({ assist: 'prompts' });
      h.stubs['chat-prompt-name'].value = 'extra';
      h.stubs['chat-prompt-text'].value = 'mais um';
      h.stubs['chat-prompt-save'].onclick();
      assert.equal(h.stubs['chat-prompt-status'].textContent, 'Limite de 100 comandos pessoais.');
      useLocale('en');
      h.stubs['chat-prompt-save'].onclick();
      assert.equal(h.stubs['chat-prompt-status'].textContent, 'Limit of 100 personal commands.');
    });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
    useLocale('pt-BR');
  }

  const big = { name: 'grande.pdf', size: 12 * 1024 ** 2 + 1 };
  useLocale('en');
  try {
    assert.equal(attachmentRejection({ name: 'a.txt', size: 1 }, 4), 'Use up to four attachments per message.');
    assert.equal(attachmentRejection(big, 0), 'grande.pdf: 12 MiB limit.');
    assert.equal(attachmentRejection({ name: 'foto.png', size: 10 }, 0), 'Use PDF, DOCX, XLSX, CSV, text, or code files.');
  } finally {
    useLocale('pt-BR');
  }
  assert.equal(attachmentRejection({ name: 'a.txt', size: 1 }, 4), 'Use até quatro anexos por mensagem.');
  assert.equal(attachmentRejection(big, 0), 'grande.pdf: limite de 12 MiB.');
  assert.equal(attachmentRejection({ name: 'foto.png', size: 10 }, 0), 'Use PDF, DOCX, XLSX, CSV, texto ou arquivos de código.');
});

test('falha ao ler o arquivo e os literais em português saem de chat-assist.js', async () => {
  await withAssist(async (h) => {
    const input = { id: 'chat-attachment-files', files: [{ name: 'nota.txt', size: 4 }], value: 'z' };
    useLocale('en');
    await h.fire('change', { target: input });
    assert.deepEqual(h.toasts, ['Could not read the file.']);
    h.toasts.length = 0;
    useLocale('pt-BR');
    await h.fire('change', { target: input });
    assert.deepEqual(h.toasts, ['Não foi possível ler o arquivo.']);
  }, { failRead: true });

  const assist = readFileSync(resolve('public/chat-assist.js'), 'utf8');
  for (const literal of [
    'Ramificar daqui',
    'Editar em nova conversa',
    'trechos consultados',
    'trechos locais',
    'Memória salva',
    'Esta conversa ainda não tem mensagens.',
    'Nova conversa criada',
    'Resumir documento',
    'Fechar painel',
    'Salvar em Projetos',
    'mensagens encontradas',
    'Não foi possível ler o arquivo.',
  ]) {
    assert.equal(assist.includes(literal), false, literal);
  }
  assert.equal(ptBR['assist.sources.one'], '{count} trecho consultado');
  assert.equal(en['assist.sources.one'], '{count} excerpt consulted');
  assert.equal(ptBR['assist.sources.many'], '{count} trechos consultados');
  assert.equal(en['assist.sources.many'], '{count} excerpts consulted');
  assert.equal(ptBR['assist.forked'], 'Nova conversa criada; a original foi preservada.');
  assert.equal(en['assist.forked'], 'New conversation created; the original was preserved.');
  assert.equal(ptBR['assist.searchEmpty'], 'Esta conversa ainda não tem mensagens.');
  assert.equal(en['assist.memorySaved'], 'Memory saved for the next replies.');
});
