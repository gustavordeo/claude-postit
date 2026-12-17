export type Lembrete = {
  id: string
  texto: string
  tags: string[]
  /** horário do aviso (ms desde 1970), se tiver */
  quando?: number
  feito: boolean
  criado: number
  /** alguma sessão já mandou a notificação do sistema */
  avisado?: boolean
}

export type Cor = 'amarelo' | 'rosa' | 'azul' | 'verde' | 'lilas' | 'laranja'

declare module 'claude-code' {
  /** as ferramentas que o Postit registra para o Claude */
  interface McpToolInputs {
    mcp__postit__adicionar: { texto: string; tags?: string[]; quando?: string }
    mcp__postit__listar: { tag?: string; incluirConcluidos?: boolean }
    mcp__postit__concluir: { id: string }
    mcp__postit__apagar: { id: string }
  }

  interface PluginState {
    postit: {
      lista: Shaped<Lembrete[]>
      /** tag escolhida no filtro; '' mostra todas */
      filtro: string
      /** quando esta sessão leu a lista compartilhada pela última vez */
      sincronizado: number
      /** muda para limpar a caixa de texto depois de adicionar */
      rascunho: number
    }
  }
}
