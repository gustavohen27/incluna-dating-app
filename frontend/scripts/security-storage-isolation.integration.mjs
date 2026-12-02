import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

function check(ok, message) { if (!ok) throw new Error(message); }
function env() {
  const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*)\s*$/);
    if (m) values[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  check(values.NEXT_PUBLIC_SUPABASE_URL && values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Configuração pública do Supabase ausente em .env.local.");
  return [values.NEXT_PUBLIC_SUPABASE_URL, values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY];
}
async function hidden(prompt) {
  if (!stdin.isTTY || !stdin.setRawMode) throw new Error("Execute pelo PowerShell/Terminal interativo para digitar a senha de forma oculta.");
  return new Promise((resolve, reject) => {
    let value = "";
    const done = (error) => { stdin.off("data", onData); stdin.setRawMode(false); error ? reject(error) : resolve(value); };
    const onData = (chunk) => {
      for (const c of chunk.toString("utf8")) {
        if (c === "\u0003") { stdout.write("\n"); done(new Error("Cancelado.")); return; }
        if (c === "\r" || c === "\n") { stdout.write("\n"); done(); return; }
        if (c === "\u007f" || c === "\b") value = value.slice(0, -1);
        else if (c >= " ") value += c;
      }
    };
    stdout.write(prompt); stdin.setRawMode(true); stdin.resume(); stdin.on("data", onData);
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
  const { data: profile, error: pError } = await client.from("people").select("id,is_discoverable").single();
  check(!pError && profile, "Perfil não encontrado para " + label + ".");
  return { userId: data.user.id, profileId: profile.id, discoverable: profile.is_discoverable === true };
}
async function denied(label, promise) {
  const { error } = await promise;
  check(!!error, "FALHA: " + label + " foi permitido.");
  console.log("OK — " + label + " foi bloqueado.");
}

const [url, key] = env();
const owner = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const viewer = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let ownerId, profileId, photoId, forgedPhotoId, path, foreignProbe, viewerBlockCreated = false, ownerBlockCreated = false, viewerProfileId;

try {
  const a = await login(owner, "proprietária (descartável)");
  ownerId = a.userId; profileId = a.profileId;
  check(a.discoverable, "A conta proprietária precisa estar com descoberta habilitada para o teste de publicação.");
  const { data: consent, error: ce } = await owner.rpc("has_active_photo_consent");
  check(!ce && consent === true, "Ative o consentimento de fotos no perfil da conta proprietária antes do teste.");
  const { data: rows, error: re } = await owner.from("profile_photos").select("position").eq("profile_id", profileId);
  check(!re, "Não foi possível verificar a galeria.");
  const used = new Set((rows ?? []).map(x => x.position));
  const position = [0,1,2,3,4,5].find(x => !used.has(x));
  check(position !== undefined, "A conta proprietária precisa ter um espaço livre na galeria.");

  const b = await login(viewer, "visualizadora (outra descartável)");
  check(a.userId !== b.userId && a.profileId !== b.profileId, "Use duas contas diferentes.");
  viewerProfileId = b.profileId;
  const bytes = await sharp({ create: { width: 12, height: 12, channels: 3, background: "#777777" } }).jpeg().toBuffer();
  path = ownerId + "/" + randomUUID() + ".jpg";
  const { error: up } = await owner.storage.from("photos").upload(path, bytes, { contentType: "image/jpeg", cacheControl: "0", upsert: false });
  check(!up, "Upload na própria pasta falhou.");
  const { data: meta, error: me } = await owner.from("profile_photos").insert({ profile_id: profileId, path, is_public: false, position }).select("id").single();
  check(!me && meta, "Não foi possível criar os metadados de teste."); photoId = meta.id;
  const { data: ownFile, error: ownErr } = await owner.storage.from("photos").download(path, { cacheNonce: randomUUID() });
  check(!ownErr && ownFile, "A proprietária não conseguiu ler a própria foto.");
  await denied("download de foto privada por outra conta", viewer.storage.from("photos").download(path));
  const { data: hiddenRows, error: he } = await viewer.from("profile_photos").select("id").eq("id", photoId);
  check(!he && hiddenRows.length === 0, "FALHA: metadados privados visíveis para outra conta.");

  foreignProbe = ownerId + "/" + randomUUID() + ".jpg";
  await denied("upload de outra conta na pasta da proprietária", viewer.storage.from("photos").upload(foreignProbe, bytes, { contentType: "image/jpeg", upsert: false }));
  const { data: forgedRow, error: forged } = await viewer.from("profile_photos").insert({ profile_id: profileId, path, is_public: false, position: 5 }).select("id").maybeSingle();
  if (forgedRow?.id) forgedPhotoId = forgedRow.id;
  check(!!forged, "FALHA: outra conta conseguiu criar metadados no perfil alheio.");

  const { error: pubErr } = await owner.from("profile_photos").update({ is_public: true }).eq("id", photoId).eq("profile_id", profileId);
  check(!pubErr, "Não foi possível publicar a foto temporária.");
  const { data: allowed, error: allowErr } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!allowErr && allowed === true, "A foto publicada não foi autorizada; confira bloqueios entre as contas.");
  const { data: publicFile, error: publicErr } = await viewer.storage.from("photos").download(path, { cacheNonce: randomUUID() });
  check(!publicErr && publicFile, "O Storage negou a foto que a RPC autorizou.");
  console.log("OK — a segunda conta conseguiu ler a foto publicada.");

  const { error: viewerBlockError } = await viewer.from("blocks").insert({
    blocker_id: viewerProfileId,
    blocked_id: profileId,
  });
  check(!viewerBlockError, "Não foi possível criar o bloqueio no sentido visualizadora → proprietária.");
  viewerBlockCreated = true;
  const { data: deniedByViewerBlock, error: viewerBlockRpcError } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!viewerBlockRpcError && deniedByViewerBlock === false, "FALHA: a visualizadora ainda tem autorização após bloquear a proprietária.");
  await denied("download após a visualizadora bloquear a proprietária", viewer.storage.from("photos").download(path, { cacheNonce: randomUUID() }));
  const { error: removeViewerBlockError } = await viewer.from("blocks").delete().eq("blocker_id", viewerProfileId).eq("blocked_id", profileId);
  check(!removeViewerBlockError, "Não foi possível remover o bloqueio criado pela visualizadora.");
  viewerBlockCreated = false;
  const { data: restoredAfterViewerUnblock, error: viewerUnblockRpcError } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!viewerUnblockRpcError && restoredAfterViewerUnblock === true, "FALHA: a autorização não foi restaurada após remover o bloqueio da visualizadora.");
  console.log("OK — bloqueio da visualizadora impediu o acesso e a remoção restaurou a autorização.");

  const { error: ownerBlockError } = await owner.from("blocks").insert({
    blocker_id: profileId,
    blocked_id: viewerProfileId,
  });
  check(!ownerBlockError, "Não foi possível criar o bloqueio no sentido proprietária → visualizadora.");
  ownerBlockCreated = true;
  const { data: deniedByOwnerBlock, error: ownerBlockRpcError } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!ownerBlockRpcError && deniedByOwnerBlock === false, "FALHA: a visualizadora ainda tem autorização após ser bloqueada pela proprietária.");
  await denied("download após a proprietária bloquear a visualizadora", viewer.storage.from("photos").download(path, { cacheNonce: randomUUID() }));
  const { error: removeOwnerBlockError } = await owner.from("blocks").delete().eq("blocker_id", profileId).eq("blocked_id", viewerProfileId);
  check(!removeOwnerBlockError, "Não foi possível remover o bloqueio criado pela proprietária.");
  ownerBlockCreated = false;
  const { data: restoredAfterOwnerUnblock, error: ownerUnblockRpcError } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!ownerUnblockRpcError && restoredAfterOwnerUnblock === true, "FALHA: a autorização não foi restaurada após a proprietária remover o bloqueio.");
  console.log("OK — bloqueio da proprietária impediu o acesso e a remoção restaurou a autorização.");

  const { data: privateUpdate, error: privErr } = await owner.from("profile_photos").update({ is_public: false }).eq("id", photoId).eq("profile_id", profileId).select("is_public").single();
  check(!privErr && privateUpdate?.is_public === false, "Não foi possível confirmar que a foto voltou a ser privada.");
  const { data: revoked, error: revokeErr } = await viewer.rpc("can_view_profile_photo", { object_name: path });
  check(!revokeErr && revoked === false, "FALHA: a RPC ainda autoriza a foto depois da revogação.");
  await denied("download depois de tornar a foto privada", viewer.storage.from("photos").download(path, { cacheNonce: randomUUID() }));
  console.log("\nRESULTADO: isolamento de fotos e Storage RLS passou.");
} catch (e) {
  console.error("\nTESTE INTERROMPIDO:", e?.message ?? e);
  process.exitCode = 1;
} finally {
  if (viewerBlockCreated && viewerProfileId && profileId) {
    const { error } = await viewer.from("blocks").delete().eq("blocker_id", viewerProfileId).eq("blocked_id", profileId);
    if (error) console.error("ATENÇÃO: falha ao limpar bloqueio temporário da visualizadora.");
  }
  if (ownerBlockCreated && viewerProfileId && profileId) {
    const { error } = await owner.from("blocks").delete().eq("blocker_id", profileId).eq("blocked_id", viewerProfileId);
    if (error) console.error("ATENÇÃO: falha ao limpar bloqueio temporário da proprietária.");
  }
  if (ownerId && path) {
    if (photoId) await owner.from("profile_photos").update({ is_public: false }).eq("id", photoId).eq("profile_id", profileId);
    const { error: rm } = await owner.storage.from("photos").remove([path, ...(foreignProbe ? [foreignProbe] : [])]);
    if (rm) console.error("ATENÇÃO: falha ao limpar arquivo temporário pelo Storage API.");
    if (photoId || forgedPhotoId) {
      const ids = [photoId, forgedPhotoId].filter(Boolean);
      const { error: del } = await owner.from("profile_photos").delete().eq("profile_id", profileId).in("id", ids);
      if (del) console.error("ATENÇÃO: falha ao limpar metadados temporários.");
    }
  }
  await owner.auth.signOut(); await viewer.auth.signOut();
  console.log("Limpeza concluída ou avisada acima; não repita se houver falha de limpeza.");
}
