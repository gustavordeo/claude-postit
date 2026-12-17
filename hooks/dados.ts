import type { EngineInterface } from 'claude-code'

import type { Cor, Lembrete } from '../types'

// ---------- o que fica no store (um arquivo que todas as sessões leem) ----------
export const CHAVE = 'postit'
export type Quadro = { itens: Lembrete[]; cor: Cor }
export const VAZIO: Quadro = { itens: [], cor: 'amarelo' }

const CORES: Cor[] = ['amarelo', 'rosa', 'azul', 'verde', 'lilas', 'laranja']
export const ehCor = (x: unknown): x is Cor => typeof x === 'string' && (CORES as string[]).includes(x)

const limpar = (v: unknown): Quadro => {
  if (!v || typeof v !== 'object') return VAZIO
  const q = v as Partial<Quadro>
  return {
    itens: Array.isArray(q.itens) ? q.itens.filter(i => i && typeof i.id === 'string' && typeof i.texto === 'string') : [],
    cor: ehCor(q.cor) ? q.cor : 'amarelo',
  }
}

export async function ler($: EngineInterface): Promise<Quadro> {
  return limpar(await $.store.get(CHAVE))
}

/**
 * Lê a versão mais nova, aplica a mudança e grava só se ninguém gravou no meio;
 * se outra sessão gravou, lê de novo e reaplica. Assim nenhuma mudança se perde.
 */
export async function mudar($: EngineInterface, fn: (q: Quadro) => Quadro): Promise<Quadro> {
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    const atual = await $.store.get(CHAVE, { isVersioned: true })
    const novo = fn(limpar(atual.value))
    const r = await $.store.set(CHAVE, novo, { ifVersion: atual.version })
    if (r.isSet) return novo
  }
  throw new Error('a lista está sendo alterada por outra sessão; tente de novo')
}

// ---------- texto livre: "#tag" e "@horário" ----------
export const novoId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

const normalizarTag = (t: string) =>
  t
    .trim()
    .replace(/^#/, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]/gu, '')

export const tagsLimpa = (tags: readonly string[]) => [...new Set(tags.map(normalizarTag).filter(Boolean))]

const QUANDO =
  /@(?:(hoje|amanh[ãa]|\d{1,2}\/\d{1,2})(?:\s+(\d{1,2})(?:[:h](\d{2}))?h?)?|(\d{1,2})(?:[:h](\d{2}))?h?)(?=\s|$)/i

/**
 * "@15:00", "@15h", "@amanhã", "@amanhã 10h", "@25/12", "@25/12 18:30".
 * Só a hora: hoje, ou amanhã se já passou. Só o dia: 9h.
 */
export const lerQuando = (texto: string, agora = new Date()): { quando?: number; resto: string } => {
  const m = QUANDO.exec(texto)
  if (!m) return { resto: texto }
  const [inteiro, dia, h1, m1, h2, m2] = m
  const hora = Number(h1 ?? h2 ?? 9)
  const min = Number(m1 ?? m2 ?? 0)
  if (hora > 23 || min > 59) return { resto: texto }
  const d = new Date(agora)
  d.setSeconds(0, 0)
  d.setHours(hora, min)
  if (dia) {
    const dl = dia.toLowerCase()
    if (dl.startsWith('amanh')) d.setDate(d.getDate() + 1)
    else if (dl !== 'hoje') {
      const [dd, mm] = dl.split('/').map(Number)
      if (!dd || !mm || dd > 31 || mm > 12) return { resto: texto }
      d.setMonth(mm - 1, dd)
      if (d.getTime() < agora.getTime() - 86_400_000) d.setFullYear(d.getFullYear() + 1)
    }
  } else if (d.getTime() <= agora.getTime()) d.setDate(d.getDate() + 1)
  return { quando: d.getTime(), resto: texto.replace(inteiro, ' ') }
}

export const lerTexto = (entrada: string, agora = new Date()) => {
  const { quando, resto } = lerQuando(entrada, agora)
  const tags = tagsLimpa(resto.match(/#[\p{L}\p{N}_-]+/gu) ?? [])
  const texto = resto
    .replace(/#[\p{L}\p{N}_-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { texto, tags, quando }
}

// ---------- datas para mostrar ----------
const dois = (n: number) => String(n).padStart(2, '0')
const hhmm = (d: Date) => `${dois(d.getHours())}:${dois(d.getMinutes())}`
const mesmoDia = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export const quandoCurto = (ms: number, agora = new Date()) => {
  const d = new Date(ms)
  if (mesmoDia(d, agora)) return hhmm(d)
  const amanha = new Date(agora)
  amanha.setDate(amanha.getDate() + 1)
  if (mesmoDia(d, amanha)) return `amanhã ${hhmm(d)}`
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${hhmm(d)}`
}

export const atrasado = (l: Lembrete, agora = Date.now()) => !l.feito && l.quando !== undefined && l.quando <= agora

/** pendentes primeiro: atrasados, depois por horário, depois os sem horário (mais novos antes) */
export const ordenar = (itens: readonly Lembrete[]) =>
  [...itens].sort((a, b) => {
    if (a.feito !== b.feito) return a.feito ? 1 : -1
    if (a.feito) return b.criado - a.criado
    const qa = a.quando ?? Infinity
    const qb = b.quando ?? Infinity
    return qa !== qb ? qa - qb : b.criado - a.criado
  })

export const proximo = (itens: readonly Lembrete[], agora = Date.now()) =>
  itens
    .filter(l => !l.feito && l.quando !== undefined && l.quando > agora)
    .sort((a, b) => (a.quando ?? 0) - (b.quando ?? 0))[0]

export const descrever = (l: Lembrete) =>
  [
    `[${l.id}] ${l.feito ? '(feito) ' : ''}${l.texto}`,
    l.tags.length ? l.tags.map(t => `#${t}`).join(' ') : '',
    l.quando !== undefined ? `@ ${new Date(l.quando).toLocaleString('pt-BR')}${atrasado(l) ? ' (atrasado)' : ''}` : '',
  ]
    .filter(Boolean)
    .join('  ')

// ---------- tamanho do post-it ----------
/** quantas linhas o texto ocupa quebrando por palavra numa largura */
export const linhas = (texto: string, largura: number) => {
  let n = 0
  for (const par of texto.split('\n')) {
    let atual = 0
    n++
    for (const palavra of par.split(/\s+/).filter(Boolean)) {
      const t = [...palavra].length
      if (atual === 0) {
        atual = t
        while (atual > largura) {
          n++
          atual -= largura
        }
      } else if (atual + 1 + t <= largura) atual += 1 + t
      else {
        n++
        atual = t
        while (atual > largura) {
          n++
          atual -= largura
        }
      }
    }
  }
  return n
}

/**
 * Menor quadrado (em células, que são duas vezes mais altas que largas) onde
 * cabem o texto, as tags e a linha de baixo, com uma célula de folga nas bordas.
 */
export const tamanhoDoPostit = (texto: string, tags: string, rodape: number) => {
  const BORDA = 4 // borda + folga, dos dois lados
  const minimo = Math.max(10, rodape)
  for (let w = minimo; w <= 44; w++) {
    const altura = linhas(texto, w) + (tags ? linhas(tags, w) : 0) + 1 + 2 // + rodapé + bordas
    const largura = w + BORDA
    if (altura * 2 <= largura) return { largura, altura: Math.ceil(largura / 2) }
  }
  const largura = 44 + BORDA
  return { largura, altura: linhas(texto, 44) + (tags ? linhas(tags, 44) : 0) + 3 }
}
