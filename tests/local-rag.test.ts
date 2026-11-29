import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolve } from 'node:path';
import { Store } from '../src/store.js';
import { Chats } from '../src/chat.js';
import { Core } from '../src/core.js';
import { chatContext, type ChatAttachment } from '../src/chat-context.js';
import { optionsSchema } from '../src/inference.js';
import { NO_EMBEDDING_MODEL, chunkPages, hasEmbeddingModel, hashEmbed, indexLocalAttachments, isIndexableAttachment } from '../src/local-rag.js';

function attachment(name: string, pages: { location: string; text: string }[]): ChatAttachment {
  return { id: crypto.randomUUID(), name, bytes: 32, pages, truncated: false };
}

test('Trechos de texto e PDF ficam no PGlite e a busca local não chama a rede', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rag-'));
  const store = new Store(dir);
  try {
    await store.init();
    const notes = attachment('notas.txt', [{ location: 'linhas 1–4', text: 'A feijoada do domingo leva feijão preto e laranja.' }]);
    const paper = attachment('artigo.pdf', [{ location: 'página 2', text: 'O telescópio apontou para a nebulosa de Órion.' }]);
    const image = attachment('foto.png', [{ location: 'imagem', text: 'isto não entra no índice' }]);
    assert.equal(isIndexableAttachment(image.name), false);
    assert.equal(hasEmbeddingModel([{ key: 'gguf:qwen' }]), false);
    assert.equal(hasEmbeddingModel([{ repo: 'org/nomic-embed-text' }]), true);
    const without = await indexLocalAttachments(store, 'chat-1', [notes, paper, image], [], 'feijoada');
    assert.equal(without.warning, NO_EMBEDDING_MODEL);
    assert.deepEqual(without.chunks, []);
    const stored = await store.db.query<{ name: string; embedding: unknown }>('SELECT name, embedding FROM attachment_chunks ORDER BY name');
    assert.deepEqual(stored.rows.map(row => row.name), ['artigo.pdf', 'notas.txt']);
    assert.equal(stored.rows.every(row => row.embedding === null), true);
    const withModel = await indexLocalAttachments(store, 'chat-1', [notes, paper], [{ display_name: 'embedding local' }], 'Conte a feijoada');
    assert.equal(withModel.warning, null);
    assert.equal(withModel.chunks[0].name, 'notas.txt');
    assert.match(withModel.chunks[0].text, /feijoada/);
    const options = optionsSchema.parse({});
    const message = { id: 'm', role: 'user' as const, content: 'Conte a feijoada', at: 0, status: 'complete' as const, attachments: [notes] };
    const context = chatContext([message], '', options, withModel);
    assert.match(context.messages[0].content, /\[fonte: notas\.txt — linhas 1–4\]/);
    assert.match(context.messages[0].content, /feijoada/);
    const unchanged = chatContext([{ ...message, content: 'Conte a feijoada' }], '', options);
    assert.equal(unchanged.messages[0].content.includes('TRECHOS LOCAIS'), false);
    assert.equal(/fetch\s*\(/.test(readFileSync('src/local-rag.ts', 'utf8')), false);
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = ((...args: Parameters<typeof fetch>) => { calls += 1; return original(...args); }) as typeof fetch;
    try { hashEmbed('feijoada e telescópio'); } finally { globalThis.fetch = original; }
    assert.equal(calls, 0);
    assert.equal(hashEmbed('feijoada').length, 32);
    assert.ok(chunkPages([{ location: 'p', text: 'a'.repeat(1000) }]).length > 1);
  } finally {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('excluir a conversa apaga os trechos do anexo e mantém os da outra', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rag-delete-'));
  const core = new Core(dir, resolve('.'));
  await core.init();
  await core.setup('senha-teste-apagar-trechos');
  let release = () => {};
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const chats = new Chats(core, async () => {
    await gate;
    return 'ok';
  });
  try {
    const kept = await chats.create('chat-keep-0001');
    const removed = await chats.create('chat-drop-0001');
    const secret = attachment('segredo.txt', [{ location: 'linhas 1–1', text: 'senha do cofre antigo fica só nesta conversa' }]);
    const other = attachment('outra.txt', [{ location: 'linhas 1–1', text: 'texto que precisa continuar' }]);
    await indexLocalAttachments(core.store, removed.id, [secret], [], 'senha');
    await indexLocalAttachments(core.store, kept.id, [other], [], 'texto');
    await chats.send(removed.id, 'local', 'oi', 'chat-busy-0001');
    await assert.rejects(chats.remove(removed.id), /Pare a resposta/);
    release();
    await chats.jobs.get(removed.id)!.promise;
    const during = await core.store.db.query<{ text: string }>('SELECT text FROM attachment_chunks WHERE chat_id = $1', [removed.id]);
    assert.match(during.rows.map((row) => row.text).join('\n'), /senha do cofre antigo/);
    assert.deepEqual(await chats.remove(removed.id), { ok: true });
    const gone = await core.store.db.query('SELECT text FROM attachment_chunks WHERE chat_id = $1', [removed.id]);
    assert.equal(gone.rows.length, 0);
    const left = await core.store.db.query<{ text: string }>('SELECT text FROM attachment_chunks WHERE chat_id = $1', [kept.id]);
    assert.match(left.rows[0].text, /precisa continuar/);
    const listed = await chats.list();
    assert.equal(listed.some((chat) => chat.id === removed.id), false);
    assert.equal(listed.some((chat) => chat.id === kept.id), true);
    const whole = await core.store.db.query<{ text: string }>('SELECT text FROM attachment_chunks');
    assert.equal(whole.rows.some((row) => row.text.includes('senha do cofre antigo')), false);
  } finally {
    release();
    await chats.close();
    await core.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('uma consulta que falha desfaz a exclusão da conversa e conserva o trecho', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rag-rollback-'));
  const core = new Core(dir, resolve('.'));
  await core.init();
  await core.setup('senha-teste-desfaz-trechos');
  const chats = new Chats(core, async () => 'ok');
  try {
    const created = await chats.create('chat-roll-0001');
    const secret = attachment('segredo.txt', [{ location: 'linhas 1–1', text: 'texto que a falha não pode apagar' }]);
    await indexLocalAttachments(core.store, created.id, [secret], [], 'texto');
    await assert.rejects(core.store.tx((state, _entries, side) => {
      state!.chats = (state!.chats || []).filter((chat) => chat.id !== created.id);
      side.query('DELETE FROM attachment_chunks WHERE missing_column = $1', [created.id]);
      return { ok: true };
    }));
    const listed = await chats.list();
    assert.equal(listed.some((chat) => chat.id === created.id), true);
    const rows = await core.store.db.query<{ text: string }>('SELECT text FROM attachment_chunks WHERE chat_id = $1', [created.id]);
    assert.match(rows.rows.map((row) => row.text).join('\n'), /não pode apagar/);
  } finally {
    await chats.close();
    await core.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
