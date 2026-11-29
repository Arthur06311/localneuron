import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationGroups } from '../public/chat-list.js';

function chat(id, title, at, extra = {}) {
  return { id, title, at, messages: extra.messages || [], ...extra };
}

function ids(groups) {
  return groups.flatMap((group) => group.items.map((item) => item.id));
}

test('a busca casa com o texto de qualquer mensagem e mantém os grupos', () => {
  const chats = [
    chat('hit', 'Compras', 15, {
      pinned: true,
      preferred_model: 'modelo-a',
      messages: [{ content: 'bom dia' }, { content: 'preciso de fermento' }],
    }),
    chat('title', 'Fermento natural', 40, {
      preferred_model: 'modelo-b',
      messages: [{ content: 'outra coisa', model: 'modelo-b' }],
    }),
    chat('legacy', 'Diario', 25, {
      messages: [{ content: 'falta fermento seco', model: 'modelo-c' }],
    }),
    chat('split', 'Pedaços', 50, {
      messages: [{ content: 'fer' }, { content: 'mento' }],
    }),
    chat('miss', 'Receita', 45, {
      messages: [{ content: 'farinha e sal' }],
    }),
  ];
  const groups = conversationGroups(chats, 'fermento', 'Sem modelo');
  assert.equal(groups[0].pinned, true);
  assert.equal(groups[0].id, 'pinned');
  assert.deepEqual(
    groups[0].items.map((item) => item.id),
    ['hit'],
  );
  assert.deepEqual(
    groups.slice(1).map((group) => group.id),
    ['modelo-b', 'modelo-c'],
  );
  assert.deepEqual(
    groups[1].items.map((item) => item.id),
    ['title'],
  );
  assert.deepEqual(
    groups[2].items.map((item) => item.id),
    ['legacy'],
  );
  assert.equal(ids(groups).includes('split'), false);
  assert.equal(ids(groups).includes('miss'), false);
  assert.equal(
    groups.slice(1).some((group) => group.items.some((item) => item.pinned)),
    false,
  );
});

test('acao encontra ação no título e no texto', () => {
  const chats = [
    chat('title', 'ação urgente', 10, {
      preferred_model: 'modelo-a',
      messages: [{ content: 'sem o termo' }],
    }),
    chat('body', 'Notas', 30, {
      preferred_model: 'modelo-b',
      messages: [{ content: 'A próxima ação é revisar' }, { content: 'outro assunto' }],
    }),
    chat('plain', 'acao direta', 5, {
      messages: [{ content: 'já sem acento' }],
    }),
    chat('cafe', 'Café', 20, {
      messages: [{ content: 'só um café' }],
    }),
  ];
  const groups = conversationGroups(chats, 'acao', 'Sem modelo');
  assert.deepEqual(ids(groups), ['body', 'title', 'plain']);
  assert.deepEqual(
    groups.map((group) => group.id),
    ['modelo-b', 'modelo-a', 'Sem modelo'],
  );
  assert.equal(ids(groups).includes('cafe'), false);
  assert.deepEqual(ids(conversationGroups(chats, 'AÇÃO', 'Sem modelo')), ['body', 'title', 'plain']);
  assert.deepEqual(ids(conversationGroups(chats, 'ação', 'Sem modelo')), ['body', 'title', 'plain']);
});

test('espaços nas pontas da busca não escondem a conversa', () => {
  const chats = [
    chat('exact', 'Fermento', 10, { preferred_model: 'modelo-a', messages: [{ content: 'lista' }] }),
    chat('body', 'Notas', 20, { messages: [{ content: 'preciso de fermento' }] }),
    chat('accent', 'Ação', 25, { messages: [{ content: 'revisar' }] }),
    chat('miss', 'Outra', 30, { messages: [{ content: 'farinha' }] }),
  ];
  assert.deepEqual(ids(conversationGroups(chats, '  fermento  ', 'Sem modelo')), ['body', 'exact']);
  assert.deepEqual(ids(conversationGroups(chats, 'fermento ', 'Sem modelo')), ['body', 'exact']);
  assert.deepEqual(ids(conversationGroups(chats, '   ', 'Sem modelo')), ['miss', 'accent', 'body', 'exact']);
  assert.deepEqual(ids(conversationGroups(chats, '\nação\n', 'Sem modelo')), ['accent']);
});

test('a busca ignora maiúsculas no título e nas mensagens', () => {
  const chats = [
    chat('title', 'Relatorio mensal', 10, {
      preferred_model: 'modelo-a',
      messages: [{ content: 'nada aqui' }],
    }),
    chat('body', 'Notas', 20, {
      messages: [{ content: 'o relatorio ficou pronto' }],
    }),
    chat('upper', 'Outra', 30, {
      pinned: true,
      messages: [{ content: 'SEGUE O RELATORIO' }],
    }),
    chat('miss', 'Agenda', 40, {
      messages: [{ content: 'sem esse termo' }],
    }),
  ];
  const groups = conversationGroups(chats, 'RELATORIO', 'Sem modelo');
  assert.equal(groups[0].pinned, true);
  assert.deepEqual(
    groups[0].items.map((item) => item.id),
    ['upper'],
  );
  assert.deepEqual(ids(groups), ['upper', 'body', 'title']);
  assert.equal(ids(groups).includes('miss'), false);
  assert.deepEqual(ids(conversationGroups(chats, 'relatorio', 'Sem modelo')), ['upper', 'body', 'title']);
});

test('query vazia mostra todas as conversas na ordem atual', () => {
  const chats = [
    chat('old', 'Antiga', 10, { pinned: true, preferred_model: 'modelo-a' }),
    chat('new', 'Recente', 30, {
      preferred_model: 'modelo-b',
      messages: [{ model: 'modelo-b', content: 'oi' }],
    }),
    chat('mid', 'Meio', 20, { pinned: true, preferred_model: 'modelo-b' }),
    chat('plain', 'Solta', 5, { messages: [{ content: 'ação' }] }),
  ];
  const expectGroups = (groups) => {
    assert.equal(groups[0].pinned, true);
    assert.equal(groups[0].id, 'pinned');
    assert.deepEqual(
      groups[0].items.map((item) => item.id),
      ['mid', 'old'],
    );
    assert.deepEqual(
      groups.slice(1).map((group) => group.id),
      ['modelo-b', 'Sem modelo'],
    );
    assert.deepEqual(
      groups[1].items.map((item) => item.id),
      ['new'],
    );
    assert.deepEqual(
      groups[2].items.map((item) => item.id),
      ['plain'],
    );
  };
  expectGroups(conversationGroups(chats, '', 'Sem modelo'));
  expectGroups(conversationGroups(chats, undefined, 'Sem modelo'));
  expectGroups(conversationGroups(chats, null, 'Sem modelo'));
  assert.deepEqual(ids(conversationGroups(chats)), ['mid', 'old', 'new', 'plain']);
  assert.equal(conversationGroups(null, '', 'Sem modelo').length, 0);
  assert.equal(conversationGroups([], 'acao', 'Sem modelo').length, 0);
});

test('a busca acompanha o texto novo da mesma conversa', () => {
  const item = chat('same', 'Notas', 10, { messages: [{ content: 'rascunho inicial' }] });
  assert.deepEqual(ids(conversationGroups([item], 'rascunho', 'Sem modelo')), ['same']);
  assert.deepEqual(ids(conversationGroups([item], 'rascunho', 'Sem modelo')), ['same']);
  item.messages[0].content = 'texto final';
  assert.equal(conversationGroups([item], 'rascunho', 'Sem modelo').length, 0);
  assert.deepEqual(ids(conversationGroups([item], 'final', 'Sem modelo')), ['same']);

  const replaced = chat('same', 'Notas', 12, { messages: [{ content: 'versao publicada' }] });
  assert.equal(conversationGroups([replaced], 'final', 'Sem modelo').length, 0);
  assert.deepEqual(ids(conversationGroups([replaced], 'versao', 'Sem modelo')), ['same']);
  assert.deepEqual(ids(conversationGroups([replaced], 'VERSÃO', 'Sem modelo')), ['same']);

  const split = chat('edge', 'Notas', 1, {
    messages: [{ content: 'acao' }, { content: 'urgente' }],
  });
  assert.equal(conversationGroups([split], 'acaourgente', 'Sem modelo').length, 0);
  const joined = chat('edge', 'Notas', 1, {
    messages: [{ content: 'acaourgente' }, { content: '' }],
  });
  assert.deepEqual(ids(conversationGroups([joined], 'acaourgente', 'Sem modelo')), ['edge']);
});
