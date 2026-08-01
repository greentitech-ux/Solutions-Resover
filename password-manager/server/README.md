# Gerenciador de Senhas

Aplicativo web para gerar senhas aleatórias e guardar credenciais (URL,
usuário, senha, observação), organizadas em grupos (unidades). Múltiplos
usuários, cada um só vê os próprios grupos e senhas.

## Como funciona

- **Backend**: Node.js + Express, autenticação por JWT (cadastro/login com
  senha mestra com hash bcrypt), dados persistidos no Cloud Firestore.
- **Criptografia**: as senhas salvas são criptografadas (AES-256-GCM) antes
  de ir pro banco (`crypto.js`) e só são decifradas na resposta pro dono
  autenticado.
- **Frontend**: SPA em HTML/CSS/JS puro (`public/`), sem build step - o
  gerador de senha roda no navegador com `crypto.getRandomValues`.

## Rodando localmente

```bash
cd server
npm install
cp .env.example .env   # preencha JWT_SECRET, ENCRYPTION_KEY e as credenciais do Firebase
npm run dev
```

O servidor sobe em `http://localhost:3000`.

## Estrutura

```
server/
  index.js       rotas da API e servidor HTTP
  auth.js        cadastro/login e middleware de autenticação (JWT)
  crypto.js      criptografia AES-256-GCM das senhas salvas
  firestore.js   conexão com o Cloud Firestore
  groups.js      CRUD dos grupos (unidades)
  entries.js     CRUD das senhas salvas
  public/        frontend (SPA sem framework)
```

## Deploy

`render.yaml` na raiz do repositório configura o deploy no Render
(`rootDir: server`). Configure as variáveis de ambiente listadas em
`server/.env.example` no painel do serviço.
