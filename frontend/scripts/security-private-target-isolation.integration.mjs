import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createClient } from "@supabase/supabase-js";

function loadLocalEnv() {
  const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  const url = values.NEXT_PUBLIC_SUPABASE_URL;
  const key = values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("As variáveis públicas do Supabase não foram encontradas em frontend/.env.local.");
  return { url, key };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("A senha exige um terminal interativo. Execute pelo PowerShell/Terminal.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\u0003") {
          stdout.write("\n");
          cleanup();
          reject(new Error("Leitura da senha cancelada."));
          return;
        }
        if (char === "\r" || char === "\n") {
          stdout.write("\n");
          cleanup();
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function credentials(label) {
  const rl = createInterface({ input: stdin, output: stdout });
  const email = (await rl.question("E-mail da conta " + label + ": ")).trim();
  rl.close();
  const password = await readHidden("Senha da conta " + label + " (entrada oculta): ");
  return { email, password };
}

async function signIn(client, label) {
  const { email, password } = await credentials(label);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert(!error && data.user, "Falha ao autenticar " + label + ": " + (error?.message ?? "usuário ausente"));
  const { data: profile, error: profileError } = await client.from("people").select("id").single();
  assert(!profileError && profile?.id, "Não foi possível identificar o perfil de " + label + ": " + (profileError?.message ?? "perfil ausente"));
  return profile.id;
}

const actorProfileId = Number(process.env.INCLUNA_TEST_ACTOR_PROFILE_ID ?? 96);
const privateTargetProfileId = Number(process.env.INCLUNA_TEST_PRIVATE_TARGET_PROFILE_ID ?? 109);
assert(Number.isSafeInteger(actorProfileId) && actorProfileId > 0, "INCLUNA_TEST_ACTOR_PROFILE_ID inválido.");
assert(Number.isSafeInteger(privateTargetProfileId) && privateTargetProfileId > 0, "INCLUNA_TEST_PRIVATE_TARGET_PROFILE_ID inválido.");
assert(actorProfileId !== privateTargetProfileId, "As duas contas precisam ser diferentes.");

const { url, key } = loadLocalEnv();
const client = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const marker = "incluna-private-target-isolation-" + Date.now() + "-" + Math.random().toString(16).slice(2);
let reportId;

try {
  const actualActorId = await signIn(client, "autora do teste");
  assert(actualActorId === actorProfileId, "A conta autora autenticada pertence ao perfil " + actualActorId + ", mas era esperado " + actorProfileId + ".");
  console.log("Sessão autora confirmada (perfil " + actualActorId + ").");

  const { error: likeError } = await client.from("likes").insert({
    from_id: actorProfileId,
    to_id: privateTargetProfileId,
  });
  assert(likeError, "FALHA: like para perfil privado foi aceito.");
  console.log("OK — like contra perfil privado foi bloqueado (" + (likeError.code ?? likeError.status ?? "erro esperado") + ").");

  const { data: report, error: reportError } = await client.from("reports").insert({
    reporter_id: actorProfileId,
    reported_id: privateTargetProfileId,
    reported_name: "Incluna security isolation test",
    reason: "Security integration test",
    details: marker,
  }).select("id").single();
  assert(!reportError && report?.id, "Não foi possível criar o report temporário: " + (reportError?.message ?? "id ausente"));
  reportId = report.id;
  console.log("Report temporário criado pela conta autora.");

  await client.auth.signOut();
  const actualObserverId = await signIn(client, "observadora");
  assert(actualObserverId === privateTargetProfileId, "A segunda conta pertence ao perfil " + actualObserverId + ", mas era esperado " + privateTargetProfileId + ".");

  const { data: visibleReports, error: readError } = await client.from("reports")
    .select("id").eq("id", reportId);
  assert(!readError, "A consulta de isolamento falhou inesperadamente: " + readError?.message);
  assert(Array.isArray(visibleReports) && visibleReports.length === 0,
    "FALHA: a segunda conta conseguiu visualizar uma denúncia criada por outra conta.");
  console.log("OK — a segunda conta autenticada não conseguiu ler o report da primeira.");

  console.log("\nRESULTADO: os dois testes HTTP/JWT passaram.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  process.exitCode = 1;
} finally {
  await client.auth.signOut();
  console.log("MARCADOR PARA LIMPEZA PRIVILEGIADA: " + (reportId ? marker : "nenhum report foi criado"));
}
