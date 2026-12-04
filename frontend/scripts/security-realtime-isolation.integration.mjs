import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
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
    realtime: { params: { eventsPerSecond: 5 } },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  check(!error && data.user, "Falha ao autenticar " + label + ".");
  const { data: profile, error: profileError } = await supabase
    .from("people").select("id").eq("user_id", data.user.id).single();
  check(!profileError && profile, "Perfil próprio não encontrado para " + label + ".");
  return { supabase, userId: data.user.id, profileId: Number(profile.id) };
}

async function subscribe(channel) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ status: "TIMEOUT" }), 12000);
    channel.subscribe((status, error) => {
      if (status === "SUBSCRIBED") finish({ status });
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish({ status, error: error?.message ?? String(error ?? "") });
      }
    });
  });
}

async function expectJoinAllowed(client, topic, label) {
  const channel = client.channel(topic, {
    config: { private: true, broadcast: { ack: true } },
  });
  const result = await subscribe(channel);
  check(result.status === "SUBSCRIBED",
    label + " deveria conectar, mas recebeu " + result.status + ": " + result.error);
  return channel;
}

async function expectJoinDenied(client, topic, label) {
  const channel = client.channel(topic, { config: { private: true } });
  const result = await subscribe(channel);
  await client.removeChannel(channel);
  check(result.status !== "SUBSCRIBED",
    label + " conseguiu entrar indevidamente no canal " + topic + ".");
  check(result.status !== "TIMEOUT",
    "Não foi possível concluir " + label + " por timeout; repita o teste antes de concluir.");
  return result;
}

const config = readEnv();
let a, b;
const channels = [];
try {
  a = await login("A", config);
  b = await login("B", config);
  check(a.userId !== b.userId && a.profileId !== b.profileId, "Use duas contas diferentes.");

  await a.supabase.realtime.setAuth();
  await b.supabase.realtime.setAuth();

  console.log("\nTESTE 1 — cada conta consegue entrar no próprio canal privado.");
  const ownA = await expectJoinAllowed(a.supabase, "inbox:" + a.profileId, "Conta A");
  channels.push([a.supabase, ownA]);
  const ownB = await expectJoinAllowed(b.supabase, "inbox:" + b.profileId, "Conta B");
  channels.push([b.supabase, ownB]);
  console.log("OK — A e B entraram somente em seus canais próprios.");

  console.log("\nTESTE 2 — uma conta não consegue entrar no canal privado da outra.");
  const crossA = await expectJoinDenied(a.supabase, "inbox:" + b.profileId, "Conta A");
  const crossB = await expectJoinDenied(b.supabase, "inbox:" + a.profileId, "Conta B");
  console.log("OK — acesso cruzado negado (" + crossA.status + " / " + crossB.status + ").");

  console.log("\nTESTE 3 — clientes não conseguem publicar Broadcast diretamente.");
  const sendResult = await ownA.send({
    type: "broadcast",
    event: "incluna_security_probe",
    payload: { probe: randomUUID() },
  });
  check(sendResult !== "ok",
    "A conta autenticada conseguiu publicar diretamente no canal; a política de INSERT precisa ser investigada.");
  console.log("OK — publicação direta negada (resultado: " + sendResult + ").");

  console.log("\nTESTE 4 — canais públicos são recusados pelo projeto.");
  const publicProbe = a.supabase.channel("incluna-public-access-probe-" + randomUUID(), {
    config: { private: false },
  });
  const publicResult = await subscribe(publicProbe);
  await a.supabase.removeChannel(publicProbe);
  check(publicResult.status !== "SUBSCRIBED",
    "O projeto aceitou um canal público. Desative 'Allow public access' nas configurações do Realtime.");
  check(publicResult.status !== "TIMEOUT",
    "Não foi possível confirmar a configuração de canais públicos por timeout.");
  console.log("OK — canal público recusado (" + publicResult.status + ").");

  console.log("\nRESULTADO: isolamento dos canais Realtime aprovado para as duas contas de teste.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  console.error("Nenhum relacionamento, curtida, bloqueio ou mensagem foi alterado pelo teste.");
  console.error("Não compartilhe senhas, tokens ou arquivos .env.local.");
  process.exitCode = 1;
} finally {
  for (const [client, channel] of channels) await client.removeChannel(channel);
  if (a) await a.supabase.auth.signOut();
  if (b) await b.supabase.auth.signOut();
}
