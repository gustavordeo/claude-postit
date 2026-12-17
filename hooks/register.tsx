import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Lembrete } from '../types'
import {
  atrasado,
  descrever,
  ler,
  lerQuando,
  lerTexto,
  mudar,
  novoId,
  ordenar,
  proximo,
  quandoCurto,
  tagsLimpa,
  tamanhoDoPostit,
  type Quadro,
} from './dados'

const PANE = 'postit'
const TITLE = 'Postit'
const HORA = 3_600_000

const lista = atom({ plugin: 'postit', key: 'lista' } as const, [], { shape: 'lista-1' })
const filtro = atom({ plugin: 'postit', key: 'filtro' } as const, '')
const sincronizado = atom({ plugin: 'postit', key: 'sincronizado' } as const, 0)
const rascunho = atom({ plugin: 'postit', key: 'rascunho' } as const, 0)

// ---------- estado desta sessão ----------
let aviso: Timer | undefined
/** lembretes cujo aviso esta sessão já mostrou */
const mostrados = new Set<string>()

const aplicar = async ($: EngineInterface, q: Quadro) => {
  await update($, lista, () => q.itens)
  await update($, sincronizado, () => Date.now())
  agendar($, q.itens)
}

/** lê a lista compartilhada: ao abrir a sessão, de hora em hora e no botão Atualizar */
const sincronizar = async ($: EngineInterface) => {
  const q = await ler($)
  await aplicar($, q)
  await avisar($, q.itens)
}

/** toda mudança feita aqui grava na hora, em cima da versão mais nova */
const alterar = async ($: EngineInterface, fn: (q: Quadro) => Quadro) => {
  const q = await mudar($, fn)
  await aplicar($, q)
  return q
}

const mudarItens = ($: EngineInterface, fn: (itens: Lembrete[]) => Lembrete[]) =>
  alterar($, q => ({ ...q, itens: fn(q.itens) }))

// ---------- avisos na hora marcada ----------
const agendar = ($: EngineInterface, itens: readonly Lembrete[]) => {
  aviso?.cancel()
  aviso = undefined
  const p = proximo(itens)
  if (!p?.quando) return
  // setTimeout não passa de ~24 dias; reagenda depois disso
  const espera = Math.min(Math.max(p.quando - Date.now(), 0) + 500, 2_000_000_000)
  aviso = $.clock.after(espera, () => void sincronizar($).catch(() => undefined))
}

const avisar = async ($: EngineInterface, itens: readonly Lembrete[]) => {
  const vencidos = itens.filter(l => atrasado(l) && !mostrados.has(l.id))
  if (vencidos.length === 0) return
  for (const l of vencidos) {
    mostrados.add(l.id)
    // avisado por outra sessão antes desta abrir: não repete
    if (l.avisado) continue
    $.ui.toast(`Lembrete: ${l.texto}`, { timeoutMs: 15_000 })
  }
  // a notificação do sistema sai uma vez só, pela sessão que marcar primeiro
  const ids = new Set(vencidos.filter(l => !l.avisado).map(l => l.id))
  if (ids.size === 0) return
  let ganhos: Lembrete[] = []
  await mudarItens($, xs => {
    ganhos = xs.filter(x => ids.has(x.id) && !x.avisado && !x.feito)
    return xs.map(x => (ids.has(x.id) ? { ...x, avisado: true } : x))
  }).catch(() => undefined)
  for (const l of ganhos) await $.ui.notify(l.texto, { title: 'Postit' }).catch(() => undefined)
}

// ---------- ações ----------
const adicionar = async (
  $: EngineInterface,
  entrada: { texto: string; tags?: readonly string[]; quando?: number },
) => {
  const lido = lerTexto(entrada.texto)
  const novo: Lembrete = {
    id: novoId(),
    texto: lido.texto || entrada.texto.trim(),
    tags: tagsLimpa([...lido.tags, ...(entrada.tags ?? [])]),
    quando: entrada.quando ?? lido.quando,
    feito: false,
    criado: Date.now(),
  }
  await mudarItens($, xs => [novo, ...xs])
  return novo
}

const concluir = ($: EngineInterface, id: string, feito?: boolean) =>
  mudarItens($, xs => xs.map(x => (x.id === id ? { ...x, feito: feito ?? !x.feito } : x)))

const apagar = ($: EngineInterface, id: string) => mudarItens($, xs => xs.filter(x => x.id !== id))

const abrir = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

// ---------- formatação ----------
const haQuanto = (ms: number) => {
  if (!ms) return '–'
  const min = Math.round((Date.now() - ms) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `${min} min`
  return `${Math.round(min / 60)} h`
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

const quandoDoTexto = (s: unknown): number | undefined => {
  if (typeof s !== 'string' || !s.trim()) return undefined
  const t = s.trim()
  const iso = Date.parse(t)
  if (!Number.isNaN(iso) && /\d{4}-\d{2}-\d{2}/.test(t)) return iso
  return lerQuando(t.startsWith('@') ? t : `@${t}`).quando
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'postit', description: 'Abre o Postit: os lembretes de todas as sessões' })

    await $.tool.register({
      name: 'adicionar',
      title: 'Postit: adicionar',
      description:
        'Adiciona um lembrete ao Postit, a lista de lembretes do usuário compartilhada entre todas as sessões do Claude. ' +
        'Use quando o usuário pedir para lembrar, anotar ou guardar algo para depois. ' +
        '`quando` é a data e hora locais em ISO 8601 sem fuso (2026-12-18T10:00); o usuário recebe um aviso nessa hora. ' +
        '`tags` são palavras curtas sem #.',
      inputSchema: {
        type: 'object',
        properties: {
          texto: { type: 'string', description: 'O lembrete, curto' },
          tags: { type: 'array', items: { type: 'string' } },
          quando: { type: 'string', description: 'Data e hora locais, ISO 8601 (opcional)' },
        },
        required: ['texto'],
      },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'listar',
      title: 'Postit: listar',
      description:
        'Lista os lembretes do Postit (compartilhados entre todas as sessões), com id, tags e horário. ' +
        'Use quando o usuário perguntar o que está pendente ou pelos lembretes.',
      inputSchema: {
        type: 'object',
        properties: {
          tag: { type: 'string', description: 'Só os lembretes com esta tag (opcional)' },
          incluirConcluidos: { type: 'boolean' },
        },
      },
      isReadOnly: true,
      isDeferred: false,
    })
    await $.tool.register({
      name: 'concluir',
      title: 'Postit: concluir',
      description: 'Marca um lembrete do Postit como feito, pelo id que `listar` mostra.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'apagar',
      title: 'Postit: apagar',
      description: 'Apaga um lembrete do Postit, pelo id que `listar` mostra. Só quando o usuário pedir para apagar.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      isDestructive: true,
      isDeferred: false,
    })

    mostrados.clear()
    await sincronizar($).catch(() => undefined)
    $.clock.every(HORA, () => void sincronizar($).catch(() => undefined))
    // só redesenha (o "há N min" e os atrasados); não lê o arquivo
    $.clock.every(60_000, () => $.ui.invalidate('ui.render'))
    return next(e)
  })

  on('command.run', { command: 'postit' }, async $ => {
    await sincronizar($).catch(() => undefined)
    await abrir($)
    return { text: 'Postit aberto.' }
  })

  // ---------- ferramentas do Claude ----------
  const args = (e: unknown) => e as Record<string, unknown>

  on('tool.run', { tool: 'mcp__postit__adicionar' }, async ($, e) => {
    const a = args(e)
    const texto = typeof a.texto === 'string' ? a.texto : ''
    if (!texto.trim()) return { deny: 'Faltou o texto do lembrete.' }
    const tags = Array.isArray(a.tags) ? a.tags.filter((t): t is string => typeof t === 'string') : []
    const quando = quandoDoTexto(a.quando)
    if (a.quando !== undefined && quando === undefined) return { deny: `Não entendi o horário "${String(a.quando)}".` }
    const l = await adicionar($, { texto, tags, quando })
    return { result: `Anotado no Postit: ${descrever(l)}` }
  })

  on('tool.run', { tool: 'mcp__postit__listar' }, async ($, e) => {
    const a = args(e)
    const q = await ler($)
    await aplicar($, q)
    const tag = typeof a.tag === 'string' ? tagsLimpa([a.tag])[0] : undefined
    const itens = ordenar(q.itens).filter(l => (a.incluirConcluidos === true || !l.feito) && (!tag || l.tags.includes(tag)))
    const agora = new Date().toLocaleString('pt-BR')
    if (itens.length === 0) return { result: `Nenhum lembrete${tag ? ` com #${tag}` : ''}. (agora: ${agora})` }
    return { result: `Agora: ${agora}\n${itens.map(descrever).join('\n')}` }
  })

  on('tool.run', { tool: 'mcp__postit__concluir' }, async ($, e) => {
    const id = String(args(e).id ?? '')
    const q = await concluir($, id, true)
    const l = q.itens.find(x => x.id === id)
    return l ? { result: `Feito: ${l.texto}` } : { deny: `Não há lembrete com id ${id}.` }
  })

  on('tool.run', { tool: 'mcp__postit__apagar' }, async ($, e) => {
    const id = String(args(e).id ?? '')
    const antes = (await ler($)).itens.find(x => x.id === id)
    if (!antes) return { deny: `Não há lembrete com id ${id}.` }
    await apagar($, id)
    return { result: `Apagado: ${antes.texto}` }
  })

  // ---------- faixa acima da caixa de mensagem ----------
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const itens = await read($, lista)
    const pendentes = itens.filter(l => !l.feito)
    if (pendentes.length === 0) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const p = proximo(itens)
    const atrasados = pendentes.filter(l => atrasado(l)).length
    const partes = [
      plural(pendentes.length, 'lembrete', 'lembretes'),
      atrasados ? plural(atrasados, 'atrasado', 'atrasados') : '',
      p?.quando ? `próximo ${quandoCurto(p.quando)}` : '',
    ].filter(Boolean)
    return (
      <Box key="postit-faixa" flexDirection="row" gap={1}>
        <Button key="postit-abrir" plain dimColor label={`Postit: ${partes.join(' · ')}`} onPress={() => void abrir($)} />
        {atrasados ? <Text key="postit-alerta" color="warning">●</Text> : null}
      </Box>
    )
  })

  // ---------- o painel ----------
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const itens = ordenar(await read($, lista))
    const tag = await read($, filtro)
    const n = await read($, rascunho)
    const quando = await read($, sincronizado)
    const agora = new Date()

    const todasTags = [...new Set(itens.filter(l => !l.feito).flatMap(l => l.tags))].sort()
    const visiveis = itens.filter(l => !tag || l.tags.includes(tag))
    const pendentes = itens.filter(l => !l.feito).length
    const feitos = itens.filter(l => l.feito).length

    // um post-it: quadrado do tamanho do texto, texto em cima e ações embaixo
    // Enter no campo ou o botão +
    const enviar = (value: string) => {
      if (!value.trim()) return
      void adicionar($, { texto: value, tags: tag ? [tag] : [] })
        .then(() => update($, rascunho, x => x + 1))
        .catch(err => $.ui.toast(String(err)))
    }

    const postit = (l: Lembrete) => {
      const late = atrasado(l, agora.getTime())
      const hora = l.quando !== undefined && !l.feito ? `${late ? 'atrasado · ' : ''}${quandoCurto(l.quando, agora)}` : ''
      const tagsTexto = l.tags.map(t => `#${t}`).join(' ')
      const rodape = [...(hora || 'feito')].length + 5 // + " ○ ✕"
      const { largura, altura } = tamanhoDoPostit(l.texto, tagsTexto, rodape)
      return (
        <Box
          key={`l-${l.id}`}
          flexDirection="column"
          justifyContent="space-between"
          width={largura}
          height={altura}
          borderStyle="round"
          borderColor={late ? 'warning' : undefined}
          borderDimColor={l.feito || undefined}
          paddingX={1}
          overflow="hidden"
        >
          <Box key={`c-${l.id}`} flexDirection="column" gap={0}>
            <Text key={`t-${l.id}`} dimColor={l.feito} strikethrough={l.feito} wrap="wrap">
              {l.texto}
            </Text>
            {l.tags.length ? (
              <Text key={`g-${l.id}`} size="caption" dimColor wrap="wrap">
                {tagsTexto}
              </Text>
            ) : null}
          </Box>
          <Box key={`r-${l.id}`} flexDirection="row" alignItems="center" gap={1}>
            <Box key={`h-${l.id}`} flexGrow={1}>
              <Text key={`q-${l.id}`} size="caption" color={late ? 'warning' : undefined} dimColor={!late} bold={late} wrap="truncate-end">
                {hora || (l.feito ? 'feito' : ' ')}
              </Text>
            </Box>
            <Button
              key={`ok-${l.id}`}
              plain
              dimColor={l.feito}
              label={l.feito ? '✓' : '○'}
              onPress={() => void concluir($, l.id).catch(err => $.ui.toast(String(err)))}
            />
            <Button
              key={`x-${l.id}`}
              plain
              dimColor
              label="✕"
              onPress={() => void apagar($, l.id).catch(err => $.ui.toast(String(err)))}
            />
          </Box>
        </Box>
      )
    }

    return (
      <Box key="postit" width="100%" flexDirection="column" alignItems="stretch" gap={1} padding={1}>
        <Box key="topo" flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap={1}>
          <Box key="esq" flexDirection="row" flexWrap="wrap" alignItems="center" gap={1} flexShrink={1}>
            <Text key="conta" bold>
              {pendentes ? plural(pendentes, 'pendente', 'pendentes') : 'Nada pendente'}
            </Text>
            {todasTags.length ? (
              <Box key="tags" flexDirection="row" flexWrap="wrap" gap={1}>
                <Button key="tag-todas" plain dimColor={tag !== ''} label="todas" onPress={() => void update($, filtro, () => '')} />
                {todasTags.map(t => (
                  <Button
                    key={`tag-${t}`}
                    plain
                    dimColor={tag !== t}
                    label={`#${t}`}
                    onPress={() => void update($, filtro, x => (x === t ? '' : t))}
                  />
                ))}
              </Box>
            ) : null}
          </Box>
          <Box key="dir" flexDirection="row" alignItems="center" gap={2}>
            {feitos ? (
              <Button
                key="limpar"
                plain
                dimColor
                label={`Limpar ${plural(feitos, 'concluído', 'concluídos')}`}
                onPress={() => void mudarItens($, xs => xs.filter(x => !x.feito)).catch(err => $.ui.toast(String(err)))}
              />
            ) : null}
            <Text key="sync" dimColor size="caption">
              {haQuanto(quando)}
            </Text>
            <Button
              key="atualizar"
              plain
              dimColor
              label="↻"
              onPress={() => void sincronizar($).catch(err => $.ui.toast(String(err)))}
            />
          </Box>
        </Box>

        <Box key="entrada" width="100%" flexDirection="column" alignItems="stretch">
          <Input
            key={`novo-${n}`}
            placeholder="Novo lembrete: use #tag e @15:00 ou @amanhã 10h"
            submitLabel="+"
            rows={2}
            autoFocus
            onSubmit={value => enviar(value)}
          />
        </Box>

        {visiveis.length ? (
          <Box key="quadro" flexDirection="row" flexWrap="wrap" alignItems="flex-start" gap={1}>
            {visiveis.map(postit)}
          </Box>
        ) : (
          <Text key="vazio" dimColor>
            {tag ? `Nenhum lembrete com #${tag}.` : 'Escreva acima, ou peça ao Claude: "me lembra de…"'}
          </Text>
        )}
      </Box>
    )
  })
}
