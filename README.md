# Postit

Lembretes do Claude Code que valem para todas as sessões do computador: o que você anota numa sessão aparece nas outras. Funciona no macOS, no Windows e no Linux.

## Instalar

No app do Claude (aba Code): **+** → Plugins → Add marketplace → `gustavordeo/claude-postit` → adicione o plugin **postit**.

No terminal:

```
claude plugin install postit --marketplace gustavordeo/claude-postit
```

## Usar

- **Painel** (`/postit`, ou clique na faixa "Postit: N lembretes" acima da caixa de mensagem): cada lembrete é um post-it quadrado, do tamanho do texto. Conclua com ○, apague com ✕.
- Escreva `#tag` para marcar e `@15:00`, `@15h`, `@amanhã 10h` ou `@25/12 18:30` para receber um aviso na hora. Só a hora: hoje, ou amanhã se já passou. Só o dia: 9h.
- Clique numa tag no topo para filtrar; com um filtro ativo, os lembretes novos já ganham aquela tag.
- **Pela conversa**: "me lembra de pagar o boleto amanhã às 10h", "o que tenho pendente?", "marca o do contador como feito". O Claude só apaga um lembrete quando você pede.
- **Aviso**: na hora marcada, aparece um aviso nas sessões abertas e uma notificação do sistema (uma vez só).
- **Sincronização**: cada sessão lê a lista ao abrir, de hora em hora e no botão ↻; o tempo desde a última leitura aparece no canto direito. Mudanças feitas numa sessão são gravadas na hora, sem apagar as das outras.

A lista fica na pasta de configuração do Claude Code de cada computador: computadores diferentes têm listas diferentes.

## Licença

MIT
