# Mapa do site — Minha Pelada

Mapa de todas as rotas e fluxos possíveis do app web (`web-peladaapp`).
Fonte única das rotas: `src/App.tsx`. Este documento deve ser atualizado
sempre que uma rota ou fluxo mudar.

## Legenda

- **Pública** — acessível sem sessão.
- **Protegida** — exige autenticação (`ProtectedRoute`).
- `:id` — UUID de organização; `:token` — token público; `:user_id` — UUID de usuário.
- Rotas de tela usam `lazyRetry` (code-splitting por página).

## Rotas

### Públicas

| Rota | Página | Arquivo | Observações |
| --- | --- | --- | --- |
| `/` | Welcome | `features/auth/pages/WelcomePage.tsx` | Landing; leva a login/registro |
| `/login` | Login | `features/auth/pages/LoginPage.tsx` | Suporta `?redirect=` para voltar ao destino |
| `/register` | Registro | `features/auth/pages/RegisterPage.tsx` | Cria conta |
| `/first-access` | Primeiro acesso | `features/auth/pages/FirstAccessPage.tsx` | Aceita convite (`?token=`) |
| `/forgot-password` | Esqueci a senha | `features/auth/pages/ForgotPasswordPage.tsx` | Envia link |
| `/reset-password` | Redefinir senha | `features/auth/pages/ResetPasswordPage.tsx` | Recebe `?token=` |

### Protegidas

| Rota | Página | Arquivo | Observações |
| --- | --- | --- | --- |
| `/home` | Home | `features/home/pages/HomePage.tsx` | Dashboard multi-grupo; âncora `#meus-grupos` |
| `/groups` | Grupos | `features/home/pages/GroupsPage.tsx` | Lista de grupos e convites; aba "Grupos" da navegação inferior |
| `/join/:token` | Entrar em grupo | `features/organizations/pages/JoinOrganizationPage.tsx` | Convite por link; usa a moldura pública (sem navegação) |
| `/organizations/:id` | Grupo · Agenda | `features/organizations/pages/OrganizationDetailPage.tsx` | Visão admin e membro (abas Agenda/Elenco/Estatísticas/Financeiro/Ajustes) |
| `/organizations/:id/statistics` | Grupo · Estatísticas | `features/organizations/pages/OrganizationStatisticsPage.tsx` | Ranking, presença, destaques |
| `/organizations/:id/management` | Grupo · Gestão | `features/organizations/pages/OrganizationManagementPage.tsx` | Abas por `?tab=` (ver abaixo) |
| `/peladas/:id` | Pelada · Detalhe/Súmula | `features/peladas/pages/PeladaDetailPage.tsx` | Times, placar, timeline |
| `/peladas/:id/build-schedule` | Montar tabela | `features/peladas/pages/ScheduleBuilderPage.tsx` | Planejamento de confrontos |
| `/peladas/:id/attendance` | Lista de presença | `features/peladas/pages/AttendanceListPage.tsx` | Confirmados/fila/pendentes/recusados |
| `/peladas/:id/matches` | Partidas | `features/peladas/pages/PeladaMatchesPage.tsx` | Súmula ao vivo / controle |
| `/peladas/:id/voting` | Votação MVP | `features/peladas/pages/PeladaVotingPage.tsx` | Voto por jogador |
| `/peladas/:id/results` | Resultado da votação | `features/peladas/pages/PeladaVotingResultsPage.tsx` | Pódio, ranking, transparência |
| `/profile` | Minha ficha | `features/user/pages/UserProfilePage.tsx` | Habilidades, presença, histórico |
| `/year-review/:year` | Retrospectiva do ano | `features/review/pages/YearReviewPage.tsx` | Tela cheia em formato de stories; o convite aparece na Home e na ficha em dezembro e janeiro |
| `/admin` | Painel de administração | `features/admin/pages/AdminPanelPage.tsx` | Somente super admin |
| `*` | Página não encontrada | `shared/pages/NotFoundPage.tsx` | Qualquer rota desconhecida |

### Parâmetros de query

`/organizations/:id/management`:

- `tab` — `members` (padrão) · `finance` · `substitutions` · `waitlist` ·
  `ratings` · `admins` · `invitations` · `waha` · `settings`
  As abas `finance`, `waitlist`, `ratings`, `admins`, `invitations`, `waha` e
  `settings` são só de administradores; membros caem em `members`.
- `page` — índice da página (0-based)
- `limit` — itens por página (padrão 10)

`/login` e `/register`: `redirect` (destino pós-login).

## Fluxos

### 1. Onboarding e autenticação

```
/  ──▶ /register ──▶ /home
│          │
│          └─▶ /first-access?token=… ──▶ /join/:token ──▶ /organizations/:id
│
├─▶ /login ──▶ /home
│      └─▶ /forgot-password ──▶ /reset-password?token=… ──▶ /login
```

### 2. Home → grupo

```
/home
 ├─▶ "Meus grupos" (âncora #meus-grupos) ──▶ /organizations/:id
 ├─▶ criar grupo (diálogo) ──▶ /organizations/:id
 └─▶ convite pendente ──▶ aceitar ──▶ /organizations/:id
```

### 3. Grupo (abas de navegação)

```
/organizations/:id ──┬─ Agenda ─────────────▶ /organizations/:id
                     ├─ Elenco ─────────────▶ /organizations/:id/management?tab=members
                     ├─ Estatísticas ───────▶ /organizations/:id/statistics
                     ├─ Financeiro ─────────▶ /organizations/:id/management?tab=finance
                     └─ Ajustes ────────────▶ /organizations/:id/management?tab=settings

/organizations/:id/management
 ├─ Elenco ──────▶ Jogadores · Fila de mensalistas · Substituições · Avaliações
 ├─ Financeiro ──▶ Mensalidades · Transações · Valores
 └─ Ajustes ─────▶ Geral (inclui excluir grupo) · Convites · Administradores · WhatsApp
```

### 4. Ciclo de vida da pelada

```
Gestão do grupo: Criar pelada ─▶ /peladas/:id/attendance  (lista aberta)
                                        │
                                        ├─ confirmar/recusar/fila de espera (membro)
                                        ├─ diaristas, convidados, mensalistas
                                        └─ admin: Fechar lista e montar times
                                                   │
                                                   ▼
                                          /peladas/:id  (times sorteados)
                                                   │
                     Formação: Clássico · Gemini · ChatGPT · Ordem de Chegada · Tira-Time (Capitães)
                                                   │
                                                   ▼
                                          /peladas/:id/build-schedule (formato: Pontos Corridos, Final, Semis+Final, Quem Ganha Fica)
                                                   │
                                                   ▼
                                          /peladas/:id/matches  (súmula ao vivo + chaveamento mata-mata)
                                                   │
                                                   ▼
                                          /peladas/:id/voting ──▶ /peladas/:id/results
                                                   │
                                        encerrar pelada ──▶ status "closed" (súmula)
```

### 5. Ficha do jogador

```
/profile (Minha ficha)
 ├─ compartilhar carta (story ou imagem sem fundo)
 ├─ retrospectiva (dezembro e janeiro) ──▶ /year-review/:year
 ├─ habilidades (barras)
 ├─ presença · últimas 12 semanas
 ├─ estatísticas por grupo/esporte
 └─ histórico de peladas ──▶ /peladas/:id
```

### 6. Administração global

```
Menu do usuário (super admin) ──▶ /admin
 ├─ Organizações (bloquear, feature flags)
 ├─ Usuários (bloquear, resetar senha, tornar admin global)
 └─ Peladas (excluir)
```

## Regras de acesso

- `is_super_admin` — únicos que veem `/admin` no menu do usuário.
- Admin de organização (`admin_orgs`) — acessa a aba Ajustes/Gestão e ações
  destrutivas da pelada; membros veem a mesma tela sem as ações de admin.
- `allow_org_creation` — habilita o botão "Criar grupo" na home.
- Feature flags por organização (ex.: `org_statistics`, `finance_control`,
  `finance_control`) escondem/bloqueiam abas específicas.
