# CAMP JP — Plataforma Oficial do Campeonato de Edição

Aplicação web do **CAMP JP**, organizado pela JP Edits. O projeto reúne a experiência pública do campeonato, inscrições, grupos, chaveamento, votação e ferramentas administrativas.

## Arquitetura atual

- **Frontend:** React + TypeScript + Vite.
- **API de produção:** funções serverless em `api/`, compatíveis com a Vercel.
- **Servidor local:** Express em `server.ts`, com Vite em modo de desenvolvimento.
- **Persistência operacional:** PostgreSQL externo (Neon ou Supabase), acessado pelo backend por `DATABASE_URL` e Drizzle ORM.
- **Autenticação administrativa:** Firebase Authentication. O Firebase não é o banco operacional da versão PostgreSQL.
- **Migração:** o Firestore legado é lido pelo assistente administrativo para exportar um snapshot e importar os dados para PostgreSQL.

Os vídeos dos participantes são preservados como metadados e links do YouTube nos registros de participantes (por exemplo, `youtubeUrl`, `thumbnailUrl`, `editTitle` e `description`). O projeto não transfere arquivos de vídeo hospedados em serviços externos.

## Instalação local

Requer Node.js 20 ou superior.

```bash
npm install --legacy-peer-deps
cp .env.example .env
npm run dev
```

O servidor local usa a porta `3000` por padrão: `http://localhost:3000`.

Para validar a versão de produção localmente:

```bash
npm run build
npm start
```

## Variáveis de ambiente

Configure os valores no `.env` local e em **Vercel → Project → Settings → Environment Variables**. Nunca publique o arquivo `.env` nem coloque segredos em variáveis com prefixo `VITE_`.

| Variável | Obrigatória | Uso |
| --- | --- | --- |
| `DATABASE_URL` | **Sim, para persistência** | String de conexão PostgreSQL do Neon ou Supabase. Deve permanecer privada no backend. |
| `VOTING_HMAC_SECRET` | Recomendável em produção | Segredo do servidor para assinar a identidade/sessão anônima de votação e as provas do desafio. Use um valor aleatório forte. |
| `APP_URL` | Recomendável em produção | URL pública do site, usada nas validações de origem. |
| `ADMIN_EMAILS` | Opcional | E-mails adicionais autorizados, separados por vírgula. O e-mail principal configurado no backend continua autorizado. |
| `YOUTUBE_API_KEY` | Opcional | Chave server-side da YouTube Data API para enriquecer metadados de canais e vídeos. Há mecanismos alternativos quando ela não está configurada. |

O arquivo `.env.example` contém apenas espaços reservados. Não substitua esses espaços por credenciais reais antes de criar o `.env` local ou cadastrar as variáveis na Vercel.

## Banco de dados e migração do Firestore

1. Crie ou selecione o banco PostgreSQL de destino e configure `DATABASE_URL` na Vercel.
2. Publique a versão do código com o assistente de migração.
3. Entre no painel administrativo com uma conta Google autorizada.
4. Em **Visão geral**, use **Ler Dados do Firestore**.
5. Confira os totais de grupos, participantes, votos por grupo, inscrições e demais coleções.
6. Baixe o backup JSON do Firestore e guarde-o fora do repositório.
7. Só execute a migração quando todas as coleções tiverem sido lidas sem erros e os totais estiverem coerentes.
8. Após a importação, confira os totais no PostgreSQL e exporte também um backup do novo banco.

### Proteções da migração

- A migração exige um snapshot completo das coleções esperadas e bloqueia snapshots com falhas de leitura.
- Votos individuais são inseridos de forma idempotente; conflitos não substituem votos já existentes.
- Registros já existentes no PostgreSQL não são sobrescritos em uma repetição da migração.
- Configurações, grupos e confrontos de inicialização podem ser atualizados com os dados do Firestore somente enquanto ainda não existirem participantes nem votos operacionais no PostgreSQL.
- A migração não apaga tabelas, votos ou recibos.

**Importante:** não execute a migração repetidamente sem conferir o relatório. O assistente é desenhado para evitar duplicação e sobrescrita, mas a conferência dos totais antes e depois continua sendo obrigatória.

## Publicação na Vercel

1. Importe o repositório `campdojp/camp-do-jp` na Vercel.
2. Use o framework Vite, `npm install --legacy-peer-deps` como comando de instalação e `npm run build` como comando de build. O diretório de saída é `dist`.
3. Cadastre as variáveis de ambiente da tabela acima, especialmente `DATABASE_URL` e `VOTING_HMAC_SECRET`.
4. No Firebase Authentication, adicione o domínio público da Vercel aos domínios autorizados para login Google.
5. Faça o deploy e valide `/api/health`, a página inicial, o login administrativo, a leitura dos dados e a votação em ambiente controlado.

## Estrutura principal

```text
api/                  # Entradas serverless da Vercel
src/components/       # Componentes públicos e administrativos
src/db/               # Schema Drizzle, conexão e inicialização PostgreSQL
src/lib/              # Inicialização Firebase e verificação de identidade
src/pages/            # Páginas públicas e painel administrativo
src/server/           # Regras de negócio e handlers de API
src/services/         # Clientes de API, autenticação, votação e migração
src/types/            # Tipos do domínio
src/utils/            # Regras e utilitários
server.ts             # Servidor Express para desenvolvimento/local
vercel.json           # Build e roteamento da Vercel
firestore.rules       # Regras do Firestore legado
```