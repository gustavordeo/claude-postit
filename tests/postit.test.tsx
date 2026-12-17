import { expect, test } from 'claude-code/testing'

import { lerTexto, linhas, ordenar, tamanhoDoPostit } from '../hooks/dados'

const PANE = {
  plugin: 'postit',
  component: 'Pane',
  requestId: 'postit',
  props: {
    title: 'Postit',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const agora = Date.now()
const ITENS = [
  { id: 'a', texto: 'Ligar para o contador', tags: ['trabalho'], quando: agora - 3_600_000, feito: false, criado: agora },
  { id: 'b', texto: 'Revisar o PR do login', tags: ['trabalho', 'código'], quando: agora + 7_200_000, feito: false, criado: agora },
  { id: 'c', texto: 'Comprar café', tags: ['casa'], feito: false, criado: agora },
  { id: 'd', texto: 'Atualizar a Gaveta', tags: [], feito: true, criado: agora },
]

const estado = (filtroTag = '') => (_: unknown, e: { key: string }) =>
  e.key === 'lista'
    ? { value: { value: { shape: 'lista-1', value: ITENS }, version: 1 } }
    : e.key === 'filtro'
      ? { value: { value: filtroTag, version: 1 } }
      : { value: { value: 0, version: 1 } }

test('o painel mostra os lembretes, as tags e os atrasados, em toda superfície', async ($, on) => {
  on('state.get', estado())
  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const texto of [/^3 pendentes$/, /^Ligar para o contador$/, /^Comprar café$/, /atrasado/, /#código/]) {
      expect(await ui.find({ type: 'Text', text: texto })).toBeTruthy()
    }
    expect(await ui.find({ type: 'Button', text: '#casa' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', text: /Limpar 1 concluído/ })).toBeTruthy()
    expect(await ui.find({ type: 'Input' })).toBeTruthy()
    expect(await ui.find({ type: 'Select' })).toBeFalsy()
    expect(await ui.find({ type: 'Button', text: '↻' })).toBeTruthy()
    await ui.unmount()
  }
})

test('o filtro por tag esconde as outras', async ($, on) => {
  on('state.get', estado('casa'))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^Comprar café$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Ligar para o contador$/ })).toBeFalsy()
  await ui.unmount()
})

test('a faixa acima da caixa conta os pendentes e o atrasado', async ($, on) => {
  on('state.get', estado())
  const ui = await $.ui.mount({
    plugin: 'postit',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, columns: 80 },
  } as never)
  expect(await ui.find({ type: 'Button', text: /Postit: 3 lembretes · 1 atrasado · próximo/ })).toBeTruthy()
  await ui.unmount()
})

test('lê #tags e @horário do texto', () => {
  const base = new Date(2026, 11, 17, 12, 0)
  const a = lerTexto('Pagar o boleto #casa #Contas @amanhã 10h', base)
  expect(a.texto).toBe('Pagar o boleto')
  expect(a.tags).toEqual(['casa', 'contas'])
  expect(new Date(a.quando ?? 0)).toEqual(new Date(2026, 11, 18, 10, 0))

  // hora que já passou hoje vai para amanhã
  expect(new Date(lerTexto('café @9:30', base).quando ?? 0)).toEqual(new Date(2026, 11, 18, 9, 30))
  expect(new Date(lerTexto('reunião @15:00', base).quando ?? 0)).toEqual(new Date(2026, 11, 17, 15, 0))
  expect(new Date(lerTexto('natal @25/12', base).quando ?? 0)).toEqual(new Date(2026, 11, 25, 9, 0))
  expect(lerTexto('email para joao@empresa.com', base).quando).toBe(undefined)
})

test('ordena atrasados e próximos primeiro, concluídos no fim', () => {
  expect(ordenar(ITENS).map(l => l.id)).toEqual(['a', 'b', 'c', 'd'])
})

test('o post-it cresce com o texto e continua quadrado', () => {
  const curto = tamanhoDoPostit('Comprar café', '#casa', 10)
  const longo = tamanhoDoPostit(
    'Revisar o PR do login, conferir os testes de integração e responder os comentários do time antes da reunião',
    '#trabalho #código',
    10,
  )
  for (const t of [curto, longo]) {
    expect(t.altura).toBe(Math.ceil(t.largura / 2))
    expect(t.altura - 3).toBeGreaterThanOrEqual(linhas('x', t.largura - 4))
  }
  expect(longo.largura).toBeGreaterThan(curto.largura)
  expect(linhas('Revisar o PR do login', 10)).toBe(3)
})
