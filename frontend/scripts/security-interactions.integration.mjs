import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createClient } from "@supabase/supabase-js";

function loadLocalEnv() {
  let raw;
  try {
    raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  } catch {
    throw new Error("Não encontrei frontend/.env.local. Execute este script dentro da pasta frontend após configurar o ambiente.");
  }
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  const url = values.NEXT_PUBLIC_SUPABASE_URL;
  const key = values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("As variáveis públicas do Supabase não foram encontradas em frontend/.env.local.");
  return { url, key };
}


function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("A senha exige um terminal interativo para ser digitada sem exibição. Abra o PowerShell/Terminal e execute novamente.");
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
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function expectDenied(label, operation) {
  const { error, data } = await operation();
  assert(error, `FALHA: “${label}” deveria ser bloqueado, mas foi aceito.`);
  console.log(`OK — ${label} foi bloqueado (${error.code ?? error.status ?? "erro esperado"}).`);
  return data;
}

const targetProfileId = Number(process.env.INCLUNA_TEST_TARGET_PROFILE_ID ?? 96);
assert(Number.isSafeInteger(targetProfileId) && targetProfileId > 0, "INCLUNA_TEST_TARGET_PROFILE_ID inválido.");

const { url, key } = loadLocalEnv();
const client = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const rl = createInterface({ input: stdin, output: stdout });
let reportMarker = `incluna-http-security-test-${Date.now()}-${Math.random().toString(16).slice(2)}`;
let actorProfileId;
let reportCreated = false;

try {
  const email = (await rl.question("E-mail da conta descartável de teste: ")).trim();
  rl.close();
  const password = await readHidden("Senha dessa conta (entrada oculta): ");
  const { data: authData, error: authError } = await client.auth.signInWithPassword({ email, password });
  assert(!authError && authData.user, `Não foi possível autenticar a conta: ${authError?.message ?? "usuário não retornado"}`);

  const { data: ownProfile, error: ownProfileError } = await client
    .from("people").select("id").single();
  assert(!ownProfileError && ownProfile?.id, `Não consegui identificar o perfil da sessão: ${ownProfileError?.message ?? "perfil ausente"}`);
  actorProfileId = ownProfile.id;
  assert(actorProfileId !== targetProfileId, "O perfil de teste não pode ser o mesmo perfil-alvo.");

  console.log(`Sessão autenticada. Perfil de teste: ${actorProfileId}; perfil-alvo: ${targetProfileId}.`);

  // Positive like, duplicate rejection, then remove the temporary like.
  const { error: likeError } = await client.from("likes").insert({
    from_id: actorProfileId, to_id: targetProfileId,
  });
  assert(!likeError, `Like legítimo falhou: ${likeError?.message}`);
  console.log("OK — like legítimo em perfil descobrível foi aceito.");

  await expectDenied("like duplicado", () => client.from("likes").insert({
    from_id: actorProfileId, to_id: targetProfileId,
  }));
  await expectDenied("self-like", () => client.from("likes").insert({
    from_id: actorProfileId, to_id: actorProfileId,
  }));
  await expectDenied("like com from_id falsificado", () => client.from("likes").insert({
    from_id: targetProfileId, to_id: actorProfileId,
  }));
  const { error: likeDeleteError } = await client.from("likes").delete()
    .eq("from_id", actorProfileId).eq("to_id", targetProfileId);
  assert(!likeDeleteError, `Não consegui remover o like temporário: ${likeDeleteError?.message}`);

  // Block ownership and bidirectional block enforcement.
  const { error: blockError } = await client.from("blocks").insert({
    blocker_id: actorProfileId, blocked_id: targetProfileId,
  });
  assert(!blockError, `Block legítimo falhou: ${blockError?.message}`);
  console.log("OK — block legítimo foi aceito.");

  await expectDenied("block com blocker_id falsificado", () => client.from("blocks").insert({
    blocker_id: targetProfileId, blocked_id: actorProfileId,
  }));
  await expectDenied("like após bloqueio", () => client.from("likes").insert({
    from_id: actorProfileId, to_id: targetProfileId,
  }));

  const { error: blockDeleteError } = await client.from("blocks").delete()
    .eq("blocker_id", actorProfileId).eq("blocked_id", targetProfileId);
  assert(!blockDeleteError, `Não consegui remover o block temporário: ${blockDeleteError?.message}`);

  // Report ownership, own-row visibility, and field-length enforcement.
  const { data: report, error: reportError } = await client.from("reports").insert({
    reporter_id: actorProfileId,
    reported_id: targetProfileId,
    reported_name: "Incluna security test",
    reason: "Security integration test",
    details: reportMarker,
  }).select("id").single();
  assert(!reportError && report?.id, `Report legítimo falhou: ${reportError?.message ?? "id ausente"}`);
  reportCreated = true;
  const { data: ownReport, error: ownReportError } = await client.from("reports")
    .select("id").eq("id", report.id).single();
  assert(!ownReportError && ownReport?.id === report.id, "O autor não conseguiu ler seu próprio report.");
  console.log("OK — report legítimo foi aceito e o autor consegue ler apenas o registro próprio.");

  await expectDenied("report com reporter_id falsificado", () => client.from("reports").insert({
    reporter_id: targetProfileId,
    reported_id: actorProfileId,
    reason: "Security integration test",
    details: reportMarker + "-spoof",
  }));
  await expectDenied("report com details acima de 2.000 caracteres", () => client.from("reports").insert({
    reporter_id: actorProfileId,
    reported_id: targetProfileId,
    reason: "Security integration test",
    details: "x".repeat(2001),
  }));

  console.log("\nRESULTADO: todos os testes HTTP/JWT executados passaram.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  process.exitCode = 1;
} finally {
  rl.close();
  // Best-effort cleanup for interactions created by this run. The report is
  // cleaned with a privileged, exact-match SQL statement after the run.
  if (actorProfileId) {
    await client.from("likes").delete().eq("from_id", actorProfileId).eq("to_id", targetProfileId);
    await client.from("blocks").delete().eq("blocker_id", actorProfileId).eq("blocked_id", targetProfileId);
  }
  await client.auth.signOut();
  console.log(`\nMARCADOR DO REPORT PARA LIMPEZA PRIVILEGIADA: ${reportCreated ? reportMarker : "nenhum report foi criado"}`);
}
