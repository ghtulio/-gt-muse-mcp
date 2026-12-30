const PROTOCOL_VERSIONS = new Set([
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
]);

const COLLECTION_ID = "dashboard_entries";
const MAX_PAGE_SIZE = 100;

const TOOL_DEFINITIONS = [
  {
    name: "get_dashboard_overview",
    title: "Resumo do GT",
    description: "Retorna somente contagens dos módulos do dashboard pessoal GT. Não retorna o conteúdo dos registros.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_calendar_events",
    title: "Consultar calendário",
    description: "Consulta eventos, aulas, contagens regressivas e tarefas com data no calendário do GT.",
    inputSchema: {
      type: "object",
      properties: {
        fromDate: { type: "string", description: "Data inicial inclusiva no formato YYYY-MM-DD." },
        toDate: { type: "string", description: "Data final inclusiva no formato YYYY-MM-DD." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_goals",
    title: "Consultar metas",
    description: "Lista as metas e seus percentuais de progresso no GT.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
      additionalProperties: false,
    },
  },
  {
    name: "get_tasks",
    title: "Consultar tarefas",
    description: "Lista tarefas, prazos, prioridades e status. Não altera nem conclui tarefas.",
    inputSchema: {
      type: "object",
      properties: {
        includeCompleted: { type: "boolean", default: true },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_habits",
    title: "Consultar hábitos",
    description: "Lista os hábitos e sua frequência cadastrada no GT.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
      additionalProperties: false,
    },
  },
  {
    name: "get_financial_summary",
    title: "Resumo financeiro",
    description: "Calcula totais de entradas, despesas e saldo a partir dos lançamentos financeiros do GT. Não altera lançamentos.",
    inputSchema: {
      type: "object",
      properties: { month: { type: "string", description: "Mês no formato YYYY-MM. Por padrão, usa o mês atual em America/Sao_Paulo." } },
      additionalProperties: false,
    },
  },
  {
    name: "get_journal_entries",
    title: "Consultar diário pessoal",
    description: "Consulta registros do diário pessoal do GT. O conteúdo é privado e só fica disponível após a conexão autenticada da própria conta.",
    inputSchema: {
      type: "object",
      properties: {
        fromDate: { type: "string", description: "Data inicial inclusiva no formato YYYY-MM-DD." },
        toDate: { type: "string", description: "Data final inclusiva no formato YYYY-MM-DD." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_emotion_entries",
    title: "Consultar registros emocionais",
    description: "Consulta check-ins emocionais do GT, incluindo sentimento, intensidade e notas registradas.",
    inputSchema: {
      type: "object",
      properties: {
        fromDate: { type: "string", description: "Data inicial inclusiva no formato YYYY-MM-DD." },
        toDate: { type: "string", description: "Data final inclusiva no formato YYYY-MM-DD." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_vision_board_items",
    title: "Consultar quadro de visão",
    description: "Lista itens e intenções do quadro de visão do GT.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
      additionalProperties: false,
    },
  },
  {
    name: "disconnect_gt_connection",
    title: "Desconectar GT",
    description: "Remove do armazenamento seguro a sessão Wix vinculada ao conector. Não apaga nenhum registro do dashboard.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function rpcError(id, code, message) {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i % Math.max(a.length, 1)) || 0) ^ (b.charCodeAt(i % Math.max(b.length, 1)) || 0);
  }
  return diff === 0;
}

function base64Encode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64Decode(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function hexDecode(value) {
  if (!/^[a-f0-9]{64}$/i.test(value || "")) {
    throw new Error("TOKEN_ENCRYPTION_KEY must contain exactly 64 hexadecimal characters (32 bytes).");
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function encryptionKey(env) {
  const raw = hexDecode(env.TOKEN_ENCRYPTION_KEY);
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptPayload(payload, env) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const clear = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, clear);
  return JSON.stringify({ version: 1, iv: base64Encode(iv), data: base64Encode(new Uint8Array(encrypted)) });
}

async function decryptPayload(envelope, env) {
  const parsed = JSON.parse(envelope);
  if (parsed.version !== 1) throw new Error("Unsupported encrypted token version.");
  const key = await encryptionKey(env);
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64Decode(parsed.iv) },
    key,
    base64Decode(parsed.data),
  );
  return JSON.parse(new TextDecoder().decode(clear));
}

async function refreshWixMemberToken(refreshToken, env) {
  const response = await fetch("https://www.wixapis.com/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      clientId: env.WIX_CLIENT_ID,
      grantType: "refresh_token",
      refreshToken,
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error("O Wix recusou a renovação da sessão. Entre novamente no GT e refaça a conexão.");
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || refreshToken,
    expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000,
  };
}

async function queryWixCollection(accessToken, env, filter, limit = 50) {
  const response = await fetch("https://www.wixapis.com/wix-data/v2/items/query", {
    method: "POST",
    headers: {
      // This is the raw Wix Headless access token, matching the GT project's existing REST client.
      Authorization: accessToken,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      dataCollectionId: env.WIX_COLLECTION_ID || COLLECTION_ID,
      query: {
        filter: filter || {},
        sort: [{ fieldName: "_createdDate", order: "DESC" }],
        paging: { limit: Math.max(1, Math.min(MAX_PAGE_SIZE, limit)), offset: 0 },
      },
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("O Wix não autorizou a leitura desta coleção. Confirme que a sessão conectada é de membro do GT.");
    }
    throw new Error(`Falha ao consultar o Wix (HTTP ${response.status}).`);
  }
  return {
    items: (body.dataItems || []).map((entry) => normalizeRecord(entry.data || {})),
    hasNext: Boolean(body.pagingMetadata?.hasNext),
  };
}

function normalizeRecord(raw) {
  const out = { ...raw };
  for (const [key, value] of Object.entries(out)) {
    if (value && typeof value === "object" && !Array.isArray(value) && typeof value.$date === "string") {
      out[key] = value.$date;
    }
  }
  return out;
}

async function getStoredMember(env) {
  if (!env.GT_TOKENS) throw new Error("O armazenamento GT_TOKENS ainda não foi configurado.");
  const encrypted = await env.GT_TOKENS.get("gt-member-v1");
  if (!encrypted) throw new Error("O GT ainda não foi conectado. Abra /connect-muse.html no dashboard enquanto estiver conectada à sua conta.");
  return decryptPayload(encrypted, env);
}

async function saveStoredMember(value, env) {
  if (!env.GT_TOKENS) throw new Error("O armazenamento GT_TOKENS ainda não foi configurado.");
  const encrypted = await encryptPayload(value, env);
  await env.GT_TOKENS.put("gt-member-v1", encrypted);
}

async function getMemberAccessToken(env) {
  const stored = await getStoredMember(env);
  if (stored.accessToken && stored.expiresAt > Date.now() + 60_000) return stored.accessToken;
  const refreshed = await refreshWixMemberToken(stored.refreshToken, env);
  await saveStoredMember(refreshed, env);
  return refreshed.accessToken;
}

function dateOnly(value) {
  if (!value) return "";
  const text = String(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function inDateRange(record, args = {}) {
  const date = dateOnly(record.date);
  if (!date) return !args.fromDate && !args.toDate;
  if (args.fromDate && date < args.fromDate) return false;
  if (args.toDate && date > args.toDate) return false;
  return true;
}

function safeLimit(value, fallback = 50) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(number)));
}

function pick(record, fields) {
  const result = {};
  for (const field of fields) {
    if (record[field] !== undefined && record[field] !== null && record[field] !== "") {
      result[field] = record[field];
    }
  }
  return result;
}

async function recordsForKind(kind, token, env, limit) {
  const result = await queryWixCollection(token, env, { kind: { $eq: kind } }, limit);
  return result.items;
}

async function countKind(kind, token, env) {
  const response = await fetch("https://www.wixapis.com/wix-data/v2/items/count", {
    method: "POST",
    headers: { Authorization: token, "content-type": "application/json" },
    body: JSON.stringify({
      dataCollectionId: env.WIX_COLLECTION_ID || COLLECTION_ID,
      filter: { kind: { $eq: kind } },
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Falha ao contar registros do Wix (HTTP ${response.status}).`);
  return Number(body.totalCount || 0);
}

function currentSaoPauloMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

async function callTool(name, args, env) {
  if (name === "disconnect_gt_connection") {
    if (!env.GT_TOKENS) throw new Error("O armazenamento GT_TOKENS não está configurado.");
    await env.GT_TOKENS.delete("gt-member-v1");
    await env.GT_TOKENS.delete("gt-pairing-used");
    return { disconnected: true, message: "A sessão Wix foi removida do conector. Nenhum registro do GT foi apagado." };
  }
  const token = await getMemberAccessToken(env);
  switch (name) {
    case "get_dashboard_overview": {
      const kinds = ["event", "class", "countdown", "task", "goal", "habit", "transaction", "journal", "emotion", "vision"];
      const counts = await Promise.all(kinds.map(async (kind) => [kind, await countKind(kind, token, env)]));
      const countMap = Object.fromEntries(counts);
      return {
        source: "GT · Gabriella Tulio — Personal Dashboard",
        counts: {
          calendar: countMap.event + countMap.class + countMap.countdown,
          tasks: countMap.task,
          goals: countMap.goal,
          habits: countMap.habit,
          transactions: countMap.transaction,
          journalEntries: countMap.journal,
          emotionCheckins: countMap.emotion,
          visionBoardItems: countMap.vision,
        },
        readOnly: true,
      };
    }
    case "get_calendar_events": {
      const limit = safeLimit(args.limit, 30);
      const kinds = ["event", "class", "countdown", "task"];
      const groups = await Promise.all(kinds.map((kind) => recordsForKind(kind, token, env, MAX_PAGE_SIZE)));
      const items = groups.flat()
        .filter((record) => inDateRange(record, args))
        .sort((a, b) => dateOnly(a.date).localeCompare(dateOnly(b.date)));
      return {
        items: items.slice(0, limit).map((record) => pick(record, ["title", "kind", "area", "date", "endDate", "startTime", "endTime", "isAllDay", "status", "priority", "details", "isComplete"])),
        truncated: items.length > limit || groups.some((group) => group.length >= MAX_PAGE_SIZE),
      };
    }
    case "get_goals": {
      const items = await recordsForKind("goal", token, env, safeLimit(args.limit));
      return { items: items.map((record) => pick(record, ["title", "area", "date", "period", "progress", "targetCount", "status", "details"])) };
    }
    case "get_tasks": {
      let items = await recordsForKind("task", token, env, MAX_PAGE_SIZE);
      if (args.includeCompleted === false) items = items.filter((record) => record.isComplete !== true);
      const limit = safeLimit(args.limit);
      return {
        items: items.slice(0, limit).map((record) => pick(record, ["title", "area", "date", "endDate", "status", "priority", "isComplete", "details"])),
        truncated: items.length > limit,
      };
    }
    case "get_habits": {
      const items = await recordsForKind("habit", token, env, safeLimit(args.limit));
      return { items: items.map((record) => pick(record, ["title", "area", "date", "frequency", "weekday", "targetCount", "progress", "status", "details"])) };
    }
    case "get_financial_summary": {
      const month = typeof args.month === "string" && /^\d{4}-\d{2}$/.test(args.month) ? args.month : currentSaoPauloMonth();
      const all = await recordsForKind("transaction", token, env, MAX_PAGE_SIZE);
      const items = all.filter((record) => dateOnly(record.date).startsWith(month));
      const totals = {};
      for (const record of items) {
        const currency = record.currency || "BRL";
        if (!totals[currency]) totals[currency] = { income: 0, expenses: 0, net: 0 };
        const amount = Number(record.amount || 0);
        if (record.status === "income") totals[currency].income += amount;
        else totals[currency].expenses += amount;
        totals[currency].net = totals[currency].income - totals[currency].expenses;
      }
      return {
        month,
        currencyTotals: totals,
        transactionCount: items.length,
        transactions: items.map((record) => pick(record, ["title", "date", "amount", "status", "paymentMethod", "currency", "area"])),
        truncated: all.length >= MAX_PAGE_SIZE,
      };
    }
    case "get_journal_entries": {
      const items = await recordsForKind("journal", token, env, MAX_PAGE_SIZE);
      const selected = items.filter((record) => inDateRange(record, args)).slice(0, safeLimit(args.limit, 20));
      return { items: selected.map((record) => pick(record, ["title", "date", "details", "journalBody", "tags"])) };
    }
    case "get_emotion_entries": {
      const items = await recordsForKind("emotion", token, env, MAX_PAGE_SIZE);
      const selected = items.filter((record) => inDateRange(record, args)).slice(0, safeLimit(args.limit, 20));
      return { items: selected.map((record) => pick(record, ["title", "date", "status", "progress", "details", "area"])) };
    }
    case "get_vision_board_items": {
      const items = await recordsForKind("vision", token, env, safeLimit(args.limit));
      return { items: items.map((record) => pick(record, ["title", "area", "date", "imageUrl", "details", "tags"])) };
    }
    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

function toolResult(data) {
  const text = JSON.stringify(data, null, 2);
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
    isError: false,
  };
}

async function handleMcp(request, env) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!env.MUSE_API_KEY || !constantTimeEqual(token, env.MUSE_API_KEY)) {
    return jsonResponse({ error: "Unauthorized" }, 401, { "www-authenticate": 'Bearer realm="gt-mcp"' });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405, { allow: "POST" });
  }
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }
  let message;
  try {
    message = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message?.id, -32600, "Invalid Request");
  }
  if (message.method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
  }
  const id = message.id;
  switch (message.method) {
    case "initialize": {
      const requested = message.params?.protocolVersion;
      if (!PROTOCOL_VERSIONS.has(requested)) return rpcError(id, -32602, "Unsupported MCP protocol version");
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: requested,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "gt-personal-dashboard", title: "GT · Gabriella Tulio", version: "0.1.0" },
          instructions: "Servidor somente de leitura para a coleção privada dashboard_entries do GT. A autorização Wix usa a sessão de membro vinculada pelo titular da conta.",
        },
      });
    }
    case "ping":
      return jsonResponse({ jsonrpc: "2.0", id, result: {} });
    case "tools/list":
      return jsonResponse({ jsonrpc: "2.0", id, result: { tools: TOOL_DEFINITIONS } });
    case "tools/call": {
      const name = message.params?.name;
      if (!TOOL_DEFINITIONS.some((tool) => tool.name === name)) return rpcError(id, -32602, "Unknown tool");
      try {
        const result = await callTool(name, message.params?.arguments || {}, env);
        return jsonResponse({ jsonrpc: "2.0", id, result: toolResult(result) });
      } catch (error) {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: error instanceof Error ? error.message : "Falha inesperada." }],
            isError: true,
          },
        });
      }
    }
    default:
      return rpcError(id, -32601, "Method not found");
  }
}

async function handlePair(request, env) {
  const origin = request.headers.get("origin") || "";
  if (!env.WIX_SITE_ORIGIN || origin !== env.WIX_SITE_ORIGIN) {
    return jsonResponse({ error: "Origin not allowed" }, 403);
  }
  const suppliedCode = request.headers.get("x-gt-pair-code") || "";
  if (!env.PAIRING_CODE || !constantTimeEqual(suppliedCode, env.PAIRING_CODE)) {
    return jsonResponse({ error: "Pairing authorization failed" }, 401);
  }
  if (await env.GT_TOKENS.get("gt-pairing-used")) {
    return jsonResponse({ error: "Pairing code already used. Rotate it in Cloudflare before pairing again." }, 409);
  }
  let payload;
  try { payload = await request.json(); } catch { return jsonResponse({ error: "Invalid JSON" }, 400); }
  if (typeof payload?.refreshToken !== "string" || payload.refreshToken.length < 20) {
    return jsonResponse({ error: "No valid member refresh token was received." }, 400);
  }
  let fresh;
  try {
    fresh = await refreshWixMemberToken(payload.refreshToken, env);
    // Validate collection read permissions without returning any record content.
    const probe = await queryWixCollection(fresh.accessToken, env, {}, 1);
    void probe;
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not validate the GT session." }, 401);
  }
  await saveStoredMember(fresh, env);
  await env.GT_TOKENS.put("gt-pairing-used", "yes");
  return jsonResponse({
    ok: true,
    message: "GT conectado. A sessão foi armazenada criptografada.",
    session: fresh,
  }, 200, {
    "access-control-allow-origin": origin,
    "vary": "Origin",
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.search) return jsonResponse({ error: "Query strings are not supported." }, 400);
    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "gt-personal-dashboard-mcp", transport: "Streamable HTTP", version: "0.1.0" });
    }
    if (url.pathname === "/pair") {
      if (request.method === "OPTIONS") {
        const origin = request.headers.get("origin") || "";
        if (origin !== env.WIX_SITE_ORIGIN) return new Response(null, { status: 403 });
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": origin,
            "access-control-allow-methods": "POST, OPTIONS",
            "access-control-allow-headers": "content-type, x-gt-pair-code",
            "access-control-max-age": "600",
            vary: "Origin",
          },
        });
      }
      if (request.method !== "POST") return jsonResponse({ error: "Method Not Allowed" }, 405, { allow: "POST, OPTIONS" });
      const response = await handlePair(request, env);
      if (response.headers.get("access-control-allow-origin")) return response;
      const origin = request.headers.get("origin") || "";
      if (origin === env.WIX_SITE_ORIGIN) {
        const headers = new Headers(response.headers);
        headers.set("access-control-allow-origin", origin);
        headers.set("vary", "Origin");
        return new Response(await response.text(), { status: response.status, headers });
      }
      return response;
    }
    if (url.pathname === "/mcp") return handleMcp(request, env);
    return jsonResponse({ error: "Not Found" }, 404);
  },
};