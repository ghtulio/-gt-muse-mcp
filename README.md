# GT · Gabriella Tulio — conector MCP para Muse

Servidor MCP remoto **somente de leitura** para o dashboard GT. A arquitetura usa Cloudflare Workers + Workers KV no plano gratuito e a sessão de membro Wix da própria titular.

## O que o conector permite

Consulta resumo, calendário, metas, tarefas, hábitos, finanças, diário, registros emocionais e quadro de visão. Não cria, edita, conclui nem exclui registros. A única operação que não é de leitura é `disconnect_gt_connection`, que remove a sessão armazenada no conector.

A sessão Wix é armazenada criptografada com AES-GCM em Workers KV. A chave de criptografia, a chave de acesso ao MCP e o código de pareamento ficam em Secrets do Cloudflare — nunca no GitHub.

## Publicação gratuita

### 1. Criar o namespace KV

No painel Cloudflare, abra **Workers & Pages → KV** e crie um namespace chamado `GT_TOKENS`. Copie o **Namespace ID** que o Cloudflare mostrar. Ele não é uma senha, mas será usado na configuração do Worker.

Antes de publicar a versão funcional, o Namespace ID precisa ser colocado em `wrangler.toml` assim:

```toml
[[kv_namespaces]]
binding = "GT_TOKENS"
id = "SEU_NAMESPACE_ID"
```

Não coloque tokens ou chaves secretas nesse arquivo.

### 2. Conectar este repositório ao Cloudflare

1. Abra **Workers & Pages** no painel Cloudflare.
2. Selecione **Create application → GitHub**.
3. Autorize o acesso do Cloudflare ao GitHub, se solicitado.
4. Escolha o repositório `ghtulio/-gt-muse-mcp` e a branch `main`.
5. Confirme que o nome do Worker é `gt-muse-mcp` e que o diretório raiz é `/`.
6. Use o comando de deploy padrão `npx wrangler deploy` e selecione **Save and Deploy**.

O Cloudflare faz deploy automático a cada novo commit. O nome do Worker precisa corresponder ao campo `name` de `wrangler.toml`.

### 3. Adicionar variáveis e Secrets

As variáveis públicas já estão em `wrangler.toml`:

| Nome | Valor |
|---|---|
| `WIX_CLIENT_ID` | `a9a0e7c4-cc23-4613-8e08-ff0f6d63c266` |
| `WIX_COLLECTION_ID` | `dashboard_entries` |
| `WIX_SITE_ORIGIN` | `https://headless-ijqgvdypyyw-gabriellahstulio-1410.wix-site-host.com` |

No Worker, em **Settings → Variables and Secrets**, crie estes três itens como **Secrets**. Gere os valores na página local já publicada do GT:

- `MUSE_API_KEY`
- `PAIRING_CODE`
- `TOKEN_ENCRYPTION_KEY`

A página `/generate-muse-secrets.html` gera os valores no próprio navegador, usando Web Crypto. Não envie esses segredos por chat, e-mail ou commit.

### 4. Fazer o pareamento Wix

Abra `/connect-muse.html` no mesmo navegador em que você está conectada como membro do GT. Informe a origem HTTPS do Worker e o `PAIRING_CODE`. O Worker valida a sessão de membro com uma consulta sem retornar itens e guarda o token de renovação criptografado em KV.

Depois de confirmar o pareamento, apague o Secret `PAIRING_CODE`. O código é de uso único.

### 5. Conectar no Muse

Crie um **Custom Connector / MCP** com:

- Endpoint: `https://SEU-WORKER.SEU-SUBDOMINIO.workers.dev/mcp`
- Transporte: Streamable HTTP
- Autenticação: API Key / Bearer
- Header: `Authorization`
- Credencial: o Secret `MUSE_API_KEY`, inserido somente no fluxo seguro do Muse.

Revise as ferramentas antes de aprová-las. As ferramentas de consulta não alteram os dados do dashboard.

## Verificação

- Health check: `https://SEU-WORKER.SEU-SUBDOMINIO.workers.dev/health` deve responder com `{"ok":true}`.
- Endpoint MCP: `https://SEU-WORKER.SEU-SUBDOMINIO.workers.dev/mcp`.
- Testes locais: `npm test`.

## Limites gratuitos e privacidade

O Workers Free documenta limite de 100.000 requisições por dia. O Workers KV Free documenta 100.000 leituras e 1.000 gravações por dia; ao atingir limites, operações excedentes falham. Não faça upgrade nem habilite cobrança para este projeto.

A coleção Wix `dashboard_entries` é privada. O conector usa a sessão do membro autenticado, não uma chave administrativa. Os retornos do diário e dos registros emocionais são pessoais; aprove no Muse somente as ferramentas que deseja disponibilizar.

Para desconectar, use `disconnect_gt_connection` ou remova o Worker e o namespace KV. Para reconectar, gere um novo `PAIRING_CODE` e remova no KV a chave `gt-pairing-used` antes do novo pareamento.
