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

async function login(label, url, key) {
  const rl = createInterface({ input: stdin, output: stdout });
  const email = (await rl.question("E-mail da conta " + label + ": ")).trim();
  rl.close();
  const password = await hidden("Senha (entrada oculta): ");
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  check(!error && data.user, "Falha ao autenticar " + label + (error?.code ? " (" + error.code + ")" : "") + ".");
  const { data: profile, error: profileError } = await supabase
    .from("people").select("id,is_discoverable").single();
  check(!profileError && profile, "Perfil próprio não encontrado para " + label + ".");
  return { supabase, userId: data.user.id, email: data.user.email?.toLowerCase(), profileId: profile.id, discoverable: profile.is_discoverable === true };
}

async function clearKnownResidualPass(a, b) {
  // A previous run of this exact test pair left A -> B passed after a deadlock.
  // Clean only that known artifact, and only when the pair has no likes,
  // blocks, or active conversation. Never clean arbitrary user relationship data.
  const knownPair =
    a.email === "yotrufaltu@necub.com" &&
    b.email === "yartijordi@necub.com";
  if (!knownPair) return;

  const [likes, blocks, passesA, passesB, conversationsA] = await Promise.all([
    a.supabase.from("likes").select("from_id,to_id").or(`and(from_id.eq.${a.profileId},to_id.eq.${b.profileId}),and(from_id.eq.${b.profileId},to_id.eq.${a.profileId})`),
    a.supabase.from("blocks").select("blocker_id,blocked_id").or(`and(blocker_id.eq.${a.profileId},blocked_id.eq.${b.profileId}),and(blocker_id.eq.${b.profileId},blocked_id.eq.${a.profileId})`),
    a.supabase.rpc("list_passed_profiles"),
    b.supabase.rpc("list_passed_profiles"),
    a.supabase.rpc("list_my_conversations"),
  ]);
  for (const result of [likes, blocks, passesA, passesB, conversationsA]) {
    check(!result.error, "Não foi possível verificar o resíduo conhecido do teste: " + (result.error?.message ?? "erro desconhecido"));
  }
  const residual = (passesA.data ?? []).filter((row) => row.profile_id === b.profileId);
  const reversePass = (passesB.data ?? []).some((row) => row.profile_id === a.profileId);
  const hasConversation = (conversationsA.data ?? []).some((row) => row.other_profile_id === b.profileId);
  check(likes.data.length === 0 && blocks.data.length === 0 && !reversePass && !hasConversation && residual.length <= 1,
    "O par conhecido não está no estado esperado para limpar somente o passe residual.");
  if (residual.length === 1) {
    const { error } = await a.supabase.rpc("restore_passed_profile", { p_target_profile_id: b.profileId });
    check(!error, "Não foi possível remover o passe residual conhecido: " + (error?.message ?? "erro desconhecido"));
    console.log("Resíduo da execução anterior removido com segurança para o par de teste conhecido.");
  }
}

async function ensureCleanPair(a, b) {
  const [likes, blocks, passesA, passesB, conversationsA] = await Promise.all([
    a.supabase.from("likes").select("from_id,to_id").or(`and(from_id.eq.${a.profileId},to_id.eq.${b.profileId}),and(from_id.eq.${b.profileId},to_id.eq.${a.profileId})`),
    a.supabase.from("blocks").select("blocker_id,blocked_id").or(`and(blocker_id.eq.${a.profileId},blocked_id.eq.${b.profileId}),and(blocker_id.eq.${b.profileId},blocked_id.eq.${a.profileId})`),
    a.supabase.rpc("list_passed_profiles"),
    b.supabase.rpc("list_passed_profiles"),
    a.supabase.rpc("list_my_conversations"),
  ]);
  for (const result of [likes, blocks, passesA, passesB, conversationsA]) {
    check(!result.error, "Não foi possível verificar o estado inicial do par: " + (result.error?.message ?? "erro desconhecido"));
  }
  check(likes.data.length === 0 && blocks.data.length === 0, "As duas contas precisam estar sem curtidas e bloqueios entre si antes do teste.");
  check(!(passesA.data ?? []).some((row) => row.profile_id === b.profileId), "A primeira conta já passou o perfil da segunda.");
  check(!(passesB.data ?? []).some((row) => row.profile_id === a.profileId), "A segunda conta já passou o perfil da primeira.");
  check(!(conversationsA.data ?? []).some((row) => row.other_profile_id === b.profileId), "Já existe uma conversa ativa entre as contas.");
}

async function assertBlockExists(actor, blockerId, blockedId) {
  const { data, error } = await actor.supabase.from("blocks")
    .select("blocker_id").eq("blocker_id", blockerId).eq("blocked_id", blockedId);
  check(!error && data.length === 1, "O bloqueio final não foi persistido.");
}

async function runPassVsBlock(a, b) {
  console.log("\nTESTE 1 — passar perfil simultaneamente ao bloqueio na direção oposta.");
  try {
    const outcomes = await Promise.allSettled([
      a.supabase.rpc("pass_profile", { p_target_profile_id: b.profileId }),
      b.supabase.rpc("block_profile", { p_target_profile_id: a.profileId }),
    ]);
    const blockError = outcomes[1].status === "rejected" ? outcomes[1].reason : outcomes[1].value.error;
    check(!blockError, "A operação de bloqueio falhou: " + (blockError?.message ?? "erro desconhecido"));
    const passError = outcomes[0].status === "rejected" ? outcomes[0].reason : outcomes[0].value.error;
    check(!passError || passError.code === "42501",
      "Erro inesperado ao passar perfil: " + (passError?.message ?? "erro desconhecido"));
    await assertBlockExists(b, b.profileId, a.profileId);
    console.log("OK — bloqueio persistido; operação concorrente de passar perfil concluída ou negada com autorização.");
  } finally {
    // The earlier version of this test could leave a pass behind when the
    // opposing block transaction deadlocked. Clean only this test pair.
    const { error: restoreError } = await a.supabase.rpc("restore_passed_profile", { p_target_profile_id: b.profileId });
    if (restoreError) console.error("ATENÇÃO: não foi possível limpar o passe temporário:", restoreError.message);
    const { error: unblockError } = await b.supabase.rpc("unblock_profile", { p_target_profile_id: a.profileId });
    if (unblockError) console.error("ATENÇÃO: não foi possível limpar o bloqueio temporário:", unblockError.message);
  }
  await ensureCleanPair(a, b);
}

async function runUnblockVsPass(a, b) {
  console.log("\nTESTE 3 — desbloquear simultaneamente a uma operação de passar perfil.");
  const { error: setupError } = await b.supabase.rpc("block_profile", { p_target_profile_id: a.profileId });
  check(!setupError, "Não foi possível preparar o bloqueio para o teste de desbloqueio.");

  const outcomes = await Promise.allSettled([
    a.supabase.rpc("pass_profile", { p_target_profile_id: b.profileId }),
    b.supabase.rpc("unblock_profile", { p_target_profile_id: a.profileId }),
  ]);
  const unblockError = outcomes[1].status === "rejected" ? outcomes[1].reason : outcomes[1].value.error;
  check(!unblockError, "A operação de desbloqueio falhou: " + (unblockError?.message ?? "erro desconhecido"));
  const passError = outcomes[0].status === "rejected" ? outcomes[0].reason : outcomes[0].value.error;
  check(!passError || passError.code === "42501",
    "Erro inesperado ao passar perfil: " + (passError?.message ?? "erro desconhecido"));

  const { data: remainingBlock, error: blockCheckError } = await b.supabase
    .from("blocks").select("blocker_id")
    .eq("blocker_id", b.profileId).eq("blocked_id", a.profileId);
  check(!blockCheckError && remainingBlock.length === 0, "O bloqueio não foi removido pelo desbloqueio.");

  const { error: cleanupError } = await a.supabase.rpc("restore_passed_profile", { p_target_profile_id: b.profileId });
  check(!cleanupError, "Falha ao limpar o passe temporário do teste de desbloqueio.");
  console.log("OK — desbloqueio e passar perfil concluídos sem deadlock; estado temporário removido.");
  await ensureCleanPair(a, b);
}

async function runLikeVsBlock(a, b) {
  console.log("\nTESTE 2 — curtir simultaneamente ao bloqueio na direção oposta.");
  const outcomes = await Promise.allSettled([
    a.supabase.from("likes").insert({ from_id: a.profileId, to_id: b.profileId }),
    b.supabase.rpc("block_profile", { p_target_profile_id: a.profileId }),
  ]);
  check(outcomes[1].status === "fulfilled" && !outcomes[1].value.error,
    "A operação de bloqueio falhou: " + (outcomes[1].reason?.message ?? outcomes[1].value?.error?.message ?? "erro desconhecido"));
  const likeError = outcomes[0].status === "rejected" ? outcomes[0].reason : outcomes[0].value.error;
  check(!likeError || likeError.code === "42501",
    "Erro inesperado ao curtir: " + (likeError?.message ?? "erro desconhecido"));
  await assertBlockExists(b, b.profileId, a.profileId);

  const { data: conversations, error: conversationError } = await a.supabase.rpc("list_my_conversations");
  check(!conversationError, "Não foi possível verificar as conversas após o bloqueio.");
  check(!(conversations ?? []).some((row) => row.other_profile_id === b.profileId),
    "Uma conversa permaneceu ativa após o bloqueio.");
  console.log("OK — bloqueio persistido e nenhuma conversa ativa permaneceu.");

  const { error: unlikeError } = await a.supabase.from("likes").delete()
    .eq("from_id", a.profileId).eq("to_id", b.profileId);
  check(!unlikeError, "Falha ao limpar a curtida temporária.");
  const { error: unblockError } = await b.supabase.rpc("unblock_profile", { p_target_profile_id: a.profileId });
  check(!unblockError, "Falha ao limpar o bloqueio temporário.");
}

const config = readEnv();
let a, b;
try {
  a = await login("A (descartável)", config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  b = await login("B (descartável)", config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  check(a.userId !== b.userId && a.profileId !== b.profileId, "Use duas contas diferentes.");
  check(b.discoverable, "A conta B precisa estar habilitada para descoberta para o teste de passar perfil.");
  await clearKnownResidualPass(a, b);
  await ensureCleanPair(a, b);
  await runPassVsBlock(a, b);
  await ensureCleanPair(a, b);
  await runLikeVsBlock(a, b);
  await ensureCleanPair(a, b);
  await runUnblockVsPass(a, b);
  await ensureCleanPair(a, b);
  console.log("\nRESULTADO: os três testes concorrentes passaram; o par foi restaurado ao estado inicial.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  console.error("Verifique o estado do par A/B antes de repetir. Não compartilhe senhas ou tokens.");
  process.exitCode = 1;
} finally {
  if (a) await a.supabase.auth.signOut();
  if (b) await b.supabase.auth.signOut();
}
