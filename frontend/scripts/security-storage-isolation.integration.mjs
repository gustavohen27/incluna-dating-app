import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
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
    "Configuração pública do Supabase ausente em .env.local.");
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
        if (c === "\u0003") { stdout.write("\\n"); done(new Error("Cancelado.")); return; }
        if (c === "\r" || c === "\n") { stdout.write("\\n"); done(); return; }
        if (c === "\u007f" || c === "\\b") value = value.slice(0, -1);
        else if (c >= " ") value += c;
      }
    };
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function login(client, label) {
  const rl = createInterface({ input: stdin, output: stdout });
  const email = (await rl.question("E-mail da conta " + label + ": ")).trim();
  rl.close();
  const password = await hidden("Senha (entrada oculta): ");
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    const details = [error?.code, error?.status, error?.message].filter(Boolean).join(" | ");
    throw new Error("Falha ao autenticar " + label + (details ? ". Diagnóstico Supabase: " + details : "."));
  }
  const { data: profile, error: profileError } = await client
    .from("people").select("id").single();
  check(!profileError && profile, "Perfil não encontrado para " + label + ".");
  return { userId: data.user.id, profileId: profile.id };
}

async function expectDenied(label, operation) {
  const { error } = await operation;
  check(!!error, "FALHA: " + label + " foi permitido.");
  console.log("OK — " + label + " foi bloqueado (" + (error.code || "sem código") + ").");
}

const config = readEnv();
const owner = createClient(config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const viewer = createClient(config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
let ownerId, ownerProfileId, viewerId, viewerProfileId;
let ownerProbePath, foreignProbePath, unexpectedMetadataId;

try {
  const a = await login(owner, "proprietária (descartável)");
  ownerId = a.userId;
  ownerProfileId = a.profileId;

  const b = await login(viewer, "visualizadora (outra descartável)");
  viewerId = b.userId;
  viewerProfileId = b.profileId;
  check(ownerId !== viewerId && ownerProfileId !== viewerProfileId, "Use duas contas diferentes.");

  const { data: consent, error: consentError } = await owner.rpc("has_active_photo_consent");
  check(!consentError && consent === true, "A conta proprietária precisa ter consentimento de fotos ativo.");

  const probeBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  ownerProbePath = ownerId + "/" + randomUUID() + ".jpg";
  foreignProbePath = viewerId + "/" + randomUUID() + ".jpg";

  await expectDenied(
    "upload direto de foto na própria pasta",
    owner.storage.from("photos").upload(ownerProbePath, probeBytes, {
      contentType: "image/jpeg", cacheControl: "0", upsert: false,
    })
  );

  await expectDenied(
    "upload direto na pasta de outra conta",
    viewer.storage.from("photos").upload(ownerId + "/" + randomUUID() + ".jpg", probeBytes, {
      contentType: "image/jpeg", cacheControl: "0", upsert: false,
    })
  );

  await expectDenied(
    "inserção direta de metadados de foto no próprio perfil",
    owner.from("profile_photos").insert({
      profile_id: ownerProfileId,
      path: ownerProbePath,
      is_public: false,
      position: 5,
    }).select("id").maybeSingle().then((result) => {
      if (result.data?.id) unexpectedMetadataId = result.data.id;
      return result;
    })
  );

  console.log("\\nRESULTADO: os caminhos diretos de upload e inserção de metadados foram bloqueados.");
} catch (error) {
  console.error("\\nTESTE INTERROMPIDO:", error?.message ?? error);
  process.exitCode = 1;
} finally {
  // Defensive cleanup only if a supposedly blocked operation unexpectedly succeeded.
  if (unexpectedMetadataId && ownerProfileId) {
    const { error } = await owner.from("profile_photos").delete()
      .eq("profile_id", ownerProfileId).eq("id", unexpectedMetadataId);
    if (error) console.error("ATENÇÃO: falha ao limpar metadado inesperado.");
  }
  if (owner && ownerProbePath) {
    const { error } = await owner.storage.from("photos").remove([ownerProbePath]);
    if (error) console.error("ATENÇÃO: falha ao limpar objeto inesperado pelo Storage API.");
  }
  if (viewer && foreignProbePath) {
    const { error } = await viewer.storage.from("photos").remove([foreignProbePath]);
    if (error) console.error("ATENÇÃO: falha ao limpar objeto inesperado da conta visualizadora.");
  }
  await owner.auth.signOut();
  await viewer.auth.signOut();
  console.log("Limpeza executada ou avisada acima; não repita se houver falha de limpeza.");
}
