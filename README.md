# Secretário Pessoal

Um "secretário" pessoal para organizar ideias, pensamentos e obrigações. Você joga texto, imagem ou print, o app sugere **tema** e **nível de criticidade**, e você acompanha tudo por **status** (A Fazer, Em Andamento, Pendente, Atrasado, Feito), com **agenda**, **lembretes** e **métricas**.

É um app 100% front-end (HTML/CSS/JS puro, sem build e sem backend). Os dados ficam salvos no seu navegador (IndexedDB), incluindo as imagens.

## Como rodar

Navegadores modernos bloqueiam IndexedDB ao abrir o arquivo direto (`file://`). Sirva a pasta com um servidor local simples:

```bash
cd Solutions-Resover
python3 -m http.server 8000
```

Depois abra **http://localhost:8000** no navegador.

(Qualquer outro servidor estático funciona também, ex: `npx serve`.)

## Funcionalidades

- **Captura Rápida**: escreva um texto, cole um print (`Ctrl+V`) ou anexe uma imagem. O app sugere automaticamente um tema (Trabalho, Financeiro, Saúde, Estudos, Casa, Pessoal, Outros) e um nível de criticidade com base em palavras-chave e no prazo informado — você pode aceitar a sugestão ou ajustar manualmente.
- **Quadro**: itens agrupados por tema, ordenados por criticidade, com filtros por tema, criticidade, status e busca de texto.
- **Agenda**: itens com prazo, organizados em Atrasados / Hoje / Próximos 7 dias / Mais adiante / Concluídos. Itens com prazo vencido são marcados como "Atrasado" automaticamente.
- **Métricas**: totais por status, e distribuição por tema e por criticidade.
- **Lembretes**: ative notificações do navegador (botão "🔔 Lembretes") para ser avisado no dia do prazo.
- **Backup**: exporte/importe todos os itens em JSON (as imagens vão embutidas no arquivo).

## Estrutura

```
index.html       estrutura da página
css/styles.css   estilos (claro/escuro automático)
js/app.js        toda a lógica: armazenamento (IndexedDB), classificação por tema/criticidade,
                 renderização do quadro/agenda/métricas, lembretes e backup
```
