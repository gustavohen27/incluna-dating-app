import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function readEnv() {
  const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  check(values.NEXT_PUBLIC_SUPABASE_URL && values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    "Configuração pública do Supabase ausente em frontend/.env.local.");
  return values;
}

async function hidden(prompt) {
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new Error("Execute pelo PowerShell/Terminal interativo para digitar a senha de forma oculta.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    const done = (error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      error ? reject(error) : resolve(value);
    };
    const onData = (chunk) => {
      for (const c of chunk.toString("utf8")) {
        if (c === "\u0003") { stdout.write("\n"); done(new Error("Cancelado.")); return; }
        if (c === "\r" || c === "\n") { stdout.write("\n"); done(); return; }
        if (c === "\u007f" || c === "\b") value = value.slice(0, -1);
        else if (c >= " ") value += c;
      }
    };
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function login(label, config) {
  const rl = createInterface({ input: stdin, output: stdout });
  const email = (await rl.question("E-mail da conta " + label + " (descartável): ")).trim();
  rl.close();
  const password = await hidden("Senha (entrada oculta): ");
  const supabase = createClient(config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  check(!error && data.user, "Falha ao autenticar " + label + ".");
  const { data: profile, error: profileError } = await supabase.from("people").select("id").single();
  check(!profileError && profile, "Perfil próprio não encontrado para " + label + ".");
  return { supabase, userId: data.user.id, profileId: profile.id };
}

async function inspectPair(a, b) {
  const [likes, blocks, passesA, passesB, conversations] = await Promise.all([
    a.supabase.from("likes").select("from_id,to_id")
      .or(`and(from_id.eq.${a.profileId},to_id.eq.${b.profileId}),and(from_id.eq.${b.profileId},to_id.eq.${a.profileId})`),
    a.supabase.from("blocks").select("blocker_id,blocked_id")
      .or(`and(blocker_id.eq.${a.profileId},blocked_id.eq.${b.profileId}),and(blocker_id.eq.${b.profileId},blocked_id.eq.${a.profileId})`),
    a.supabase.rpc("list_passed_profiles"),
    b.supabase.rpc("list_passed_profiles"),
    a.supabase.rpc("list_my_conversations"),
  ]);
  for (const result of [likes, blocks, passesA, passesB, conversations]) {
    check(!result.error, "Falha ao verificar contas de teste: " + (result.error?.message ?? "erro desconhecido"));
  }
  return {
    likes: likes.data ?? [],
    blocks: blocks.data ?? [],
    passedA: (passesA.data ?? []).some((row) => row.profile_id === b.profileId),
    passedB: (passesB.data ?? []).some((row) => row.profile_id === a.profileId),
    conversation: (conversations.data ?? []).find((row) => row.other_profile_id === b.profileId),
  };
}

async function cleanupPair(a, b) {
  // Only removes the temporary reciprocal likes. Message history is intentionally
  // retained by Incluna after a relationship ends; use disposable accounts.
  const { error: removeA } = await a.supabase.from("likes").delete()
    .eq("from_id", a.profileId).eq("to_id", b.profileId);
  const { error: removeB } = await b.supabase.from("likes").delete()
    .eq("from_id", b.profileId).eq("to_id", a.profileId);
  check(!removeA && !removeB, "Não foi possível encerrar a relação temporária.");
  const state = await inspectPair(a, b);
  check(state.likes.length === 0 && state.blocks.length === 0 && !state.conversation
    && !state.passedA && !state.passedB, "As contas não retornaram ao estado relacional inicial.");
}

async function fetchPage(client, conversationId, before = null) {
  const { data, error } = await client.rpc("list_conversation_messages", {
    p_conversation_id: conversationId,
    p_before_created_at: before?.createdAt ?? null,
    p_before_id: before?.id ?? null,
    p_limit: 50,
  });
  check(!error, "Falha ao consultar página de mensagens: " + (error?.message ?? "erro desconhecido"));
  return (data ?? []).reverse();
}

const config = readEnv();
let a, b;
let conversationId = null;
let relationshipCreated = false;
try {
  a = await login("A", config);
  b = await login("B", config);
  check(a.userId !== b.userId && a.profileId !== b.profileId, "Use duas contas descartáveis diferentes.");

  const initial = await inspectPair(a, b);
  check(initial.likes.length === 0 && initial.blocks.length === 0 && !initial.conversation
    && !initial.passedA && !initial.passedB,
    "Use duas contas descartáveis sem curtidas, bloqueios, passes ou conversa prévia entre si.");

  const { error: likeA } = await a.supabase.from("likes").insert({ from_id: a.profileId, to_id: b.profileId });
  check(!likeA, "Não foi possível criar a primeira curtida temporária.");
  relationshipCreated = true;
  const { error: likeB } = await b.supabase.from("likes").insert({ from_id: b.profileId, to_id: a.profileId });
  check(!likeB, "Não foi possível criar a curtida recíproca temporária.");

  const mutual = await inspectPair(a, b);
  check(mutual.conversation?.conversation_id, "A conversa temporária não foi criada.");
  conversationId = mutual.conversation.conversation_id;
  console.log("\nConversa temporária criada. Serão enviadas 60 mensagens alternadas (30 por conta).");
  console.log("O intervalo evita ultrapassar o limite de 30 mensagens/minuto por remetente.");

  const total = 60;
  for (let index = 1; index <= total; index += 1) {
    const sender = index % 2 === 1 ? a : b;
    const body = "INCLUNA_PAGINATION_TEST_" + String(index).padStart(2, "0");
    const { error } = await sender.supabase.rpc("send_message", {
      p_conversation_id: conversationId,
      p_body: body,
      p_client_request_id: crypto.randomUUID(),
    });
    check(!error, "Falha ao enviar mensagem " + index + ": " + (error?.message ?? "erro desconhecido"));
    if (index < total) await new Promise((resolve) => setTimeout(resolve, 1100));
    if (index % 10 === 0) console.log(index + "/" + total + " mensagens enviadas.");
  }

  const latestPage = await fetchPage(a.supabase, conversationId);
  check(latestPage.length === 50, "A primeira página deveria conter 50 mensagens; retornou " + latestPage.length + ".");
  const olderPage = await fetchPage(a.supabase, conversationId, {
    createdAt: latestPage[0].created_at,
    id: latestPage[0].id,
  });
  check(olderPage.length === 10, "A segunda página deveria conter 10 mensagens; retornou " + olderPage.length + ".");

  const merged = new Map();
  for (const message of [...olderPage, ...latestPage]) merged.set(message.id, message);
  check(merged.size === total, "A junção das páginas deveria conter 60 IDs únicos; encontrou " + merged.size + ".");
  const ordered = [...merged.values()].sort((x, y) =>
    Date.parse(x.created_at) - Date.parse(y.created_at) || x.id - y.id);
  check(ordered.every((message, index) =>
    message.body === "INCLUNA_PAGINATION_TEST_" + String(index + 1).padStart(2, "0")),
  "As páginas perderam, duplicaram ou reordenaram mensagens.");

  // Simulates the 10-second background refresh: the newest 50 arrive again.
  // A merge by message ID must preserve the 10 older messages already loaded.
  const refreshedPage = await fetchPage(a.supabase, conversationId);
  const afterRefresh = new Map([...olderPage, ...latestPage].map((message) => [message.id, message]));
  for (const message of refreshedPage) afterRefresh.set(message.id, message);
  check(afterRefresh.size === total, "A sincronização de fundo descartou mensagens antigas ou duplicou IDs.");

  console.log("\nOK — 60 mensagens preservadas, paginação 50 + 10 correta, ordem íntegra e refresh sem perda/duplicação.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  console.error("Se a relação temporária tiver sido criada, confira o estado das contas descartáveis antes de repetir.");
  process.exitCode = 1;
} finally {
  if (relationshipCreated && a && b) {
    try {
      await cleanupPair(a, b);
      console.log("Relação temporária encerrada. O histórico permanece nas contas descartáveis, conforme a política do chat.");
    } catch (error) {
      console.error("ATENÇÃO — limpeza relacional incompleta:", error?.message ?? error);
    }
  }
  if (a) await a.supabase.auth.signOut();
  if (b) await b.supabase.auth.signOut();
}
