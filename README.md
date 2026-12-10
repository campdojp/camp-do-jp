# CAMP JP — Plataforma Oficial do Campeonato de Edição (JP Edits)

Aplicação web completa para gestão, exibição e votação oficial do **CAMP JP**, campeonato de edição de vídeos organizado pela **JP Edits**, estruturado com **8 grupos (A–H)** e **32 participantes**.

## Arquitetura do Projeto

```text
├── server.ts                  # Servidor Express + Vite SSR/SPA + rotas de votação e auth admin
├── firestore.rules            # Regras de segurança do Cloud Firestore (Eight Pillars)
├── firebase-blueprint.json    # Blueprint de entidades e coleções Firestore
├── firebase-applet-config.json# Configuração pública do projeto Firebase provisionado
├── vercel.json                # Configuração de build e rewrites para deploy na Vercel
├── src/
│   ├── App.tsx                # Roteador SPA, hidratação e ErrorBoundary
│   ├── config/constants.ts    # Configurações iniciais, dados demonstrativos e parser YouTube
│   ├── context/RouterContext.tsx
│   ├── lib/
│   │   ├── firebase.ts        # SDK cliente Firebase (Auth + Firestore + tratamento de erros)
│   │   └── firebase-admin.ts  # Verificador de ID tokens no backend (sem dependência de IAM)
│   ├── services/
│   │   ├── authService.ts     # Autenticação administrativa via Google + verificação no servidor
│   │   ├── championshipService.ts # CRUD de grupos, participantes, votos e publicação
│   │   ├── votingService.ts   # Fluxo de desafio humano + assinatura HMAC + commit atômico
│   │   └── youtubeLookupService.ts # Importação de metadados de canais e vídeos do YouTube
│   ├── types/championship.ts  # Interfaces TypeScript do domínio
│   ├── utils/votingRules.ts   # Regras de janela de votação e formatação
│   ├── components/            # Navbar, Footer, YouTubePlayer, Modal de Votação, etc.
│   └── pages/                 # Home, Grupos, Grupo Individual, Participante, Resultados, Regulamento, Admin
```

## Instalação Local

```bash
npm install
cp .env.example .env
npm run dev
```

A aplicação sobe na porta **3000** (`http://localhost:3000`).

## Variáveis de Ambiente (`.env`)

Consulte `.env.example`:

- `APP_URL`: URL pública da aplicação em produção.
- `ADMIN_EMAILS`: lista separada por vírgulas de e-mails Google adicionais autorizados no backend (além do proprietário configurado).
- `VOTING_HMAC_SECRET`: segredo de servidor (>= 16 caracteres) para assinar cookies de sessão de votação (`campjp_voter`) e provas de desafio. Em desenvolvimento sem definição, o servidor gera uma chave aleatória em memória.
- `YOUTUBE_API_KEY` (opcional): chave da YouTube Data API v3 usada exclusivamente no backend (`POST /api/youtube/lookup`) para importar automaticamente foto, banner, nome do canal e miniatura do vídeo no painel administrativo. Sem essa chave, o servidor utiliza fallback via YouTube oEmbed e metadados públicos de canais permitidos.

> Nunca exponha segredos com prefixo `VITE_`. Todas as validações sensíveis ocorrem no servidor Express (`server.ts`) e nas regras do Firestore (`firestore.rules`).

## Banco de Dados e Segurança (Firebase Firestore & Auth)

1. A aplicação já está conectada ao projeto Firebase configurado em `firebase-applet-config.json` e com `firestore.rules` implantadas.
2. **Coleções principais**:
   - `championshipConfig/main`: edição, status geral, histórico de etapas e regulamento editável.
   - `groups/{groupId}`: chaves A–H, status da votação (`scheduled | open | closed`), horários, permissão de alteração de voto e flag de resultados publicados.
   - `participants/{participantId}`: nome do editor, nome/URL do canal, foto do canal (`avatarUrl`), banner opcional (`bannerUrl`), título da edição, link do YouTube, miniatura (`thumbnailUrl`), descrição e grupo.
   - `votes/{groupId}_{voterId}`: leitura restrita exclusivamente a administradores autenticados; a chave composta garante no máximo 1 voto por identificador em cada grupo.
   - `voterReceipts/{groupId}_{voterId}`: recibo individual não listável para o navegador confirmar seu próprio voto.
   - `publishedResults/{groupId}`: apuração oficial liberada pelo administrador (`published == true`).
   - `admins/{uid}`: administradores adicionais gerenciados pelo proprietário.
3. Antes de compartilhar amplamente em produção, recomenda-se revisar e testar `firestore.rules` diretamente no Console do Firebase.

## Sistema de Votação e Limitações Documentadas

- **Fluxo**: O visitante assiste às edições do grupo -> solicita confirmação -> resolve desafio matemático gerado no servidor (`POST /api/voting/challenge`) -> o servidor valida o desafio, janela de horário e limites de taxa por IP/sessão (`POST /api/voting/verify`) -> gravação atômica em `votes` e `voterReceipts`.
- **Contagem**: Os votos são contabilizados a partir dos documentos individuais em `/votes`; o navegador nunca envia totais ou percentuais.
- **Limitações de identificação anônima**: Como a votação é aberta ao público sem exigência de login ou verificação civil, o identificador persistente por cookie `HttpOnly` assinado e controle de taxa reduz duplicidades casuais e bots, mas **não garante que um dispositivo ou navegador equivalha a uma única pessoa física** (limpeza de cookies, modo anônimo ou troca de rede podem gerar novo identificador).

## Como Publicar o Site para Todos

### Opção 1: Publicação Direta pelo AI Studio (Mais Rápida)

1. Clique no botão **Publish** na barra superior do AI Studio (ou pelo botão exibido no chat).
2. Após gerar a URL pública (ex.: `https://seu-app.run.app`), copie o domínio gerado.
3. No **Firebase Console** (`Authentication → Settings → Authorized domains`), clique em **Add domain** e adicione o domínio publicado para que o login administrativo com Google (`eujotapelima@gmail.com`) funcione na versão pública.
4. Acesse `/admin` no site publicado, entre com sua conta Google, inicialize os grupos (ou cadastre diretamente os participantes) e toda alteração salva já fica ao vivo para qualquer visitante.

### Opção 2: Conectar ao GitHub (`camp-jp`) e Publicar na Vercel

1. Crie um repositório vazio chamado `camp-jp` em [github.com/new](https://github.com/new).
2. No diretório do projeto, execute:

```bash
git init
git add .
git commit -m "feat: plataforma oficial CAMP JP"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/camp-jp.git
git push -u origin main
```

3. Acesse [vercel.com/new](https://vercel.com/new) e importe o repositório `camp-jp`.
4. Em **Settings → Environment Variables**, configure `VOTING_HMAC_SECRET`, `APP_URL`, `ADMIN_EMAILS` (opcional) e `YOUTUBE_API_KEY` (opcional).
5. No **Firebase Console** (`Authentication → Settings → Authorized domains`), adicione o domínio `.vercel.app` gerado.
