# GT · Gabriella Tulio — conector MCP para Muse

Servidor MCP remoto **somente de leitura** para o dashboard GT, usando Cloudflare Workers Free + Workers KV Free e a sessão de membro Wix do próprio titular.

## O que este pacote faz

- Implementa MCP por Streamable HTTP em `POST /mcp`.
- Negocia as versões `2025-11-25`, `2025-06-18` e `2025-03-26`.
- Expõe ferramentas de consulta para resumo, calendário, metas, tarefas, hábitos, finanças, diário, registros emocionais e quadro de visão.
- Não implementa ferramentas para inserir, editar, concluir ou excluir registros do GT.
- Usa a sessão Wix do membro com as permissões privadas existentes na coleção `dashboard_entries` (`read: SITE_MEMBER_AUTHOR`).
- Guarda a sessão Wix criptografada com AES-GCM em Workers KV. A chave de criptografia fica como Secret no Cloudflare.
- Não usa API key administrativa do Wix, domínio pago ou banco de dados pago.

## Requisitos gratuitos

1. Uma conta Cloudflare usando o plano Workers Free.
2. Um namespace Workers KV no limite gratuito.
3. O endereço `workers.dev` que a Cloudflare fornece para a conta.

O plano gratuito documenta 100.000 requisições Worker por dia; o KV gratuito documenta 100.000 leituras e 1.000 gravações por dia. Ao atingir os limites, as operações excedentes falham — não faça upgrade nem habilite cobrança para este projeto.

Não escolha plano pago, não adicione cartão como upgrade e não habilite cobrança por uso. O plano Free tem limites diários; o pacote foi desenhado para uso pessoal e baixo volume.

## 1. Criar o Worker

1. Entre no painel da Cloudflare e abra **Workers & Pages**.
2. Crie um Worker chamado `gt-muse-mcp`.
3. Abra o editor de código e substitua o conteúdo pelo arquivo `src/index.js` deste pacote.
4. Publique o Worker no endereço `https://gt-muse-mcp.<seu-subdominio>.workers.dev`.
5. Guarde a origem HTTPS completa, sem caminho, por exemplo `https://gt-muse-mcp.seu-subdominio.workers.dev`.

O Worker usa o subdomínio gratuito `workers.dev`; não compre nem conecte domínio.

## 2. Criar o armazenamento KV

1. No painel Cloudflare, abra **Workers & Pages → KV**.
2. Crie um namespace chamado `GT_TOKENS`.
3. Abra o Worker `gt-muse-mcp` → **Settings → Bindings**.
4. Adicione um binding do tipo **KV Namespace**, variável `GT_TOKENS`, apontando para o namespace recém-criado.
5. Salve e publique novamente.

## 3. Configurar variáveis e Secrets

Abra `gt-muse-mcp` → **Settings → Variables and Secrets**.

Adicione como variáveis de texto:

| Nome | Valor |
|---|---|
| `WIX_CLIENT_ID` | `a9a0e7c4-cc23-4613-8e08-ff0f6d63c266` |
| `WIX_COLLECTION_ID` | `dashboard_entries` |
| `WIX_SITE_ORIGIN` | `https://headless-ijqgvdypyyw-gabriellahstulio-1410.wix-site-host.com` |

Abra `tools/generate-secrets.html` em um navegador seguro (HTTPS ou localhost), clique **Gerar três segredos** e cadastre os três valores como **Secrets** do Worker:

- `MUSE_API_KEY`
- `PAIRING_CODE`
- `TOKEN_ENCRYPTION_KEY`

Use um segredo diferente em cada campo. Não use estes valores em variáveis públicas. Não envie os segredos para o chat.

Publique o Worker depois de salvar as variáveis e Secrets.

## 4. Testar o endpoint

Abra `https://<seu-worker>.workers.dev/health`. Deve retornar um JSON com `ok: true`.

O endpoint MCP será:

`https://<seu-worker>.workers.dev/mcp`

Ele exige `Authorization: Bearer <MUSE_API_KEY>`.

## 5. Página de pareamento no Wix

A página `connect-muse.html` já foi publicada e verificada na raiz do GT. Abra `https://headless-ijqgvdypyyw-gabriellahstulio-1410.wix-site-host.com/connect-muse.html` no mesmo navegador em que você está conectada como membro do GT.

Abra a página no mesmo navegador em que você está conectada como membro do GT. Informe a origem HTTPS do Worker e o `PAIRING_CODE`. A página lê apenas o token de renovação da sessão de membro no armazenamento local do GT e envia esse token diretamente ao Worker por HTTPS. O Worker valida a sessão tentando consultar a coleção privada sem retornar nenhum item, depois armazena a sessão criptografada. A resposta da primeira conexão também atualiza os tokens rotacionados no armazenamento local do navegador, para não deixar a sessão Wix antiga.

A página não envia registros do calendário, finanças, diário ou emoções durante o pareamento.

Depois que o pareamento for confirmado, volte ao Cloudflare e **apague o Secret `PAIRING_CODE`**. O pareamento é de uso único. A sessão já armazenada continuará funcionando.

## 6. Criar o Custom Connector no Muse

Use a opção Custom Connector / MCP do Muse:

- Endpoint: `https://<seu-worker>.workers.dev/mcp`
- Transporte: Streamable HTTP
- Autenticação: API Key / Bearer
- Header: `Authorization`
- Valor da credencial: o `MUSE_API_KEY` (no fluxo seguro do Muse; não no chat)

Revise a lista de ferramentas antes de aprovar. Todas as ferramentas de dados são somente de leitura. `disconnect_gt_connection` apenas remove a sessão armazenada e não apaga dados do Wix.

## 7. Rotação e desconexão

- Para desconectar o Muse, use a ferramenta `disconnect_gt_connection` ou remova o binding KV / o Worker.
- Para reconectar, defina um novo `PAIRING_CODE` Secret e limpe a chave `gt-pairing-used` do namespace KV antes de abrir a página de pareamento novamente.
- Para revogar a conexão imediatamente, faça logout/revogação da sessão no Wix e remova o registro `gt-member-v1` do namespace KV.
- Para trocar a chave usada pelo Muse, gere outro `MUSE_API_KEY`, atualize o Secret do Worker e refaça a conexão segura no Muse.

## Limites e privacidade

O endereço `workers.dev` é destinado a projetos pessoais ou de hobby, não a serviços críticos. Não use este conector como infraestrutura de negócio.

A coleção `dashboard_entries` está configurada com leitura `SITE_MEMBER_AUTHOR`. O Worker consulta usando a sessão autenticada do membro vinculada pelo pareamento, não uma credencial administrativa do Wix. A API MCP não implementa operações de escrita no dashboard.

Os registros devolvidos por `get_journal_entries` e `get_emotion_entries` são conteúdo pessoal. No fluxo Custom Connector do Muse, aprove somente as ferramentas que você realmente deseja disponibilizar.