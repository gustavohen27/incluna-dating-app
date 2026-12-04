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
  const email = (await rl.question("E-mail da conta " + label + ": ")).trim();
  rl.close();
  const password = await hidden("Senha (entrada oculta): ");
  const supabase = createClient(config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  check(!error && data.user, "Falha ao autenticar " + label + ".");
  const { data: profile, error: profileError } = await supabase.from("people").select("id").single();
  check(!profileError && profile, "Perfil próprio não encontrado para " + label + ".");
  return { supabase, userId: data.user.id, email: data.user.email?.toLowerCase(), profileId: profile.id };
}

async function pairState(a, b) {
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
    check(!result.error, "Falha ao verificar estado do par: " + (result.error?.message ?? "erro desconhecido"));
  }
  return {
    likes: likes.data,
    blocks: blocks.data,
    passedA: (passesA.data ?? []).some((x) => x.profile_id === b.profileId),
    passedB: (passesB.data ?? []).some((x) => x.profile_id === a.profileId),
    activeConversation: (conversations.data ?? []).find((x) => x.other_profile_id === b.profileId),
  };
}

async function cleanPair(a, b) {
  // These accounts are explicitly designated disposable integration-test accounts.
  const { error: deleteA } = await a.supabase.from("likes").delete()
    .eq("from_id", a.profileId).eq("to_id", b.profileId);
  const { error: deleteB } = await b.supabase.from("likes").delete()
    .eq("from_id", b.profileId).eq("to_id", a.profileId);
  check(!deleteA && !deleteB, "Não foi possível remover as curtidas temporárias.");
  const { error: unblock } = await b.supabase.rpc("unblock_profile", { p_target_profile_id: a.profileId });
  check(!unblock, "Não foi possível remover o bloqueio temporário.");
  const state = await pairState(a, b);
  check(state.likes.length === 0 && state.blocks.length === 0 && !state.activeConversation
    && !state.passedA && !state.passedB, "O par não retornou ao estado inicial esperado.");
}

async function prepareConversation(a, b) {
  const before = await pairState(a, b);
  check(before.likes.length === 0 && before.blocks.length === 0
    && !before.activeConversation && !before.passedA && !before.passedB,
    "As contas de teste precisam estar sem curtidas, bloqueios, passes ou conversa ativa.");
  const { error: likeA } = await a.supabase.from("likes").insert({ from_id: a.profileId, to_id: b.profileId });
  check(!likeA, "Não foi possível criar a primeira curtida temporária: " + (likeA?.message ?? ""));
  const { error: likeB } = await b.supabase.from("likes").insert({ from_id: b.profileId, to_id: a.profileId });
  check(!likeB, "Não foi possível criar a curtida recíproca temporária: " + (likeB?.message ?? ""));
  const state = await pairState(a, b);
  check(state.activeConversation, "A conversa mútua não foi criada.");
  return state.activeConversation.conversation_id;
}

async function raceSend(a, b, conversationId, competingOperation, description) {
  const outcomes = await Promise.allSettled([
    a.supabase.rpc("send_message", {
      p_conversation_id: conversationId,
      p_body: "Mensagem temporária de teste de concorrência do Incluna.",
      p_client_request_id: crypto.randomUUID(),
    }),
    competingOperation(),
  ]);
  const send = outcomes[0].status === "rejected"
    ? { error: outcomes[0].reason }
    : outcomes[0].value;
  const competing = outcomes[1].status === "rejected"
    ? { error: outcomes[1].reason }
    : outcomes[1].value;
  check(!competing.error, description + " falhou: " + (competing.error?.message ?? "erro desconhecido"));
  check(!send.error || send.error.code === "42501",
    "Envio falhou com erro inesperado (possível deadlock): " + (send.error?.message ?? "erro desconhecido"));
  const state = await pairState(a, b);
  check(!state.activeConversation, "A conversa continuou ativa depois de " + description + ".");
  return !send.error;
}

const config = readEnv();
let a, b;
try {
  a = await login("A (descartável)", config);
  b = await login("B (descartável)", config);
  check(a.userId !== b.userId && a.profileId !== b.profileId, "Use duas contas diferentes.");

  console.log("\nTESTE 1 — enviar mensagem simultaneamente ao bloqueio.");
  const conversationOne = await prepareConversation(a, b);
  const sentBeforeBlock = await raceSend(a, b, conversationOne,
    () => b.supabase.rpc("block_profile", { p_target_profile_id: a.profileId }),
    "bloqueio concorrente");
  console.log(sentBeforeBlock
    ? "OK — mensagem enviada antes da conclusão do bloqueio; conversa encerrada e envio posterior impedido."
    : "OK — bloqueio venceu a disputa; envio negado e conversa encerrada.");
  await cleanPair(a, b);

  console.log("\nTESTE 2 — enviar mensagem simultaneamente à remoção de uma curtida.");
  const conversationTwo = await prepareConversation(a, b);
  const sentBeforeUnlike = await raceSend(a, b, conversationTwo,
    () => a.supabase.from("likes").delete()
      .eq("from_id", a.profileId).eq("to_id", b.profileId),
    "remoção concorrente da curtida");
  console.log(sentBeforeUnlike
    ? "OK — mensagem precedeu a remoção; conversa encerrada após a perda da reciprocidade."
    : "OK — remoção da curtida venceu a disputa; envio negado.");
  await cleanPair(a, b);

  console.log("\nRESULTADO: os dois testes de concorrência de mensagens passaram; par restaurado ao estado inicial.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  console.error("Verifique o estado do par A/B antes de repetir. Não compartilhe senhas ou tokens.");
  process.exitCode = 1;
} finally {
  if (a) await a.supabase.auth.signOut();
  if (b) await b.supabase.auth.signOut();
}
