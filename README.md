# Secretário Pessoal

Um "secretário" pessoal para organizar ideias, pensamentos e obrigações. Você joga texto, imagem ou print, o app sugere **tema** e **nível de criticidade**, e você acompanha tudo por **status** (A Fazer, Em Andamento, Pendente, Atrasado, Feito), com **agenda**, **lembretes** e **métricas**.

É um app front-end (HTML/CSS/JS puro, sem build). Os dados ficam salvos no **Firebase Firestore**, sincronizados em tempo real entre todos os aparelhos conectados ao mesmo "código de espaço" — o que você adicionar no celular aparece no computador e vice-versa. O app funciona offline também: escreve local e sincroniza quando a conexão volta.

## Publicado em

**https://greentitech-ux.github.io/Solutions-Resover/** (GitHub Pages, branch `main`)

## Como rodar localmente

```bash
cd Solutions-Resover
python3 -m http.server 8000
```

Depois abra **http://localhost:8000**. Precisa ser via servidor (não `file://`) porque o app usa módulos ES e o SDK do Firebase.

## Configurar a sincronização (Firebase)

Necessário uma única vez por conta (pode reaproveitar o mesmo projeto Firebase em todos os seus aparelhos):

1. Acesse **console.firebase.google.com**, crie um projeto (Google Analytics é opcional, pode desativar).
2. Vá em **Compilação → Firestore Database → Criar banco de dados**. Escolha o modo **Produção** e uma localização.
3. Em **Configurações do projeto** (ícone de engrenagem) → **Seus apps**, clique no ícone **`</>`** para registrar um app Web e copie o objeto `firebaseConfig` que aparece.
4. Em **Firestore Database → Regras**, substitua pelo conteúdo abaixo e publique:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /spaces/{spaceCode}/items/{itemId} {
         allow read, write: if true;
       }
     }
   }
   ```

   Isso restringe o acesso ao caminho `spaces/{codigo}/items` — quem não souber o código do seu espaço não consegue ler nem escrever. É o mesmo modelo de segurança de um link compartilhável (ex: um Google Doc "qualquer pessoa com o link"): não é uma conta com senha, então **trate o código do espaço como um segredo** e não o divulgue.

5. Abra o app pela primeira vez em qualquer aparelho: ele vai pedir a configuração. Cole o `firebaseConfig` copiado no passo 3, clique em **"🎲 Gerar código"** para criar um código de espaço aleatório, e confirme.
6. Nos demais aparelhos, abra o app, cole o **mesmo** `firebaseConfig` e digite o **mesmo** código de espaço gerado no passo anterior (em vez de gerar um novo).

O botão **⚙️** no topo reabre essa tela a qualquer momento (por exemplo, para conferir/copiar o código já usado).

### Custos

Fica dentro do plano gratuito do Firebase (Spark): o app não usa Firebase Storage (que exige cartão de crédito) — as imagens são comprimidas no navegador e guardadas como texto dentro dos próprios documentos do Firestore, respeitando o limite de 1MB por documento.

## Funcionalidades

- **Captura Rápida**: escreva um texto, cole um print (`Ctrl+V`) ou anexe uma imagem (comprimida automaticamente). O app sugere um tema (Trabalho, Financeiro, Saúde, Estudos, Casa, Pessoal, Outros) e um nível de criticidade com base em palavras-chave e no prazo informado — você pode aceitar a sugestão ou ajustar manualmente.
- **Quadro**: itens agrupados por tema, ordenados por criticidade, com filtros por tema, criticidade, status e busca de texto.
- **Agenda**: itens com prazo, organizados em Atrasados / Hoje / Próximos 7 dias / Mais adiante / Concluídos. Itens com prazo vencido são marcados como "Atrasado" automaticamente.
- **Métricas**: totais por status, e distribuição por tema e por criticidade.
- **Lembretes**: ative notificações do navegador (botão "🔔 Lembretes") para ser avisado no dia do prazo.
- **Sincronização em tempo real**: mesmo espaço (Firestore) acessado por vários aparelhos; indicador no topo mostra se está sincronizado ou operando offline.
- **Backup**: exporte/importe todos os itens em JSON (as imagens vão embutidas no arquivo).

## Estrutura

```
index.html       estrutura da página + tela de configuração inicial
css/styles.css   estilos (claro/escuro automático)
js/app.js        toda a lógica: conexão com Firestore (sincronização em tempo real + cache
                 offline), compressão de imagem, classificação por tema/criticidade,
                 renderização do quadro/agenda/métricas, lembretes e backup
```
