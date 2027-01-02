import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createServerClient } from "@supabase/ssr";

function check(ok, message) { if (!ok) throw new Error(message); }

function readEnv() {
  const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  check(values.NEXT_PUBLIC_SUPABASE_URL && values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Configuração pública do Supabase ausente em .env.local.");
  return values;
}

async function hidden(prompt) {
  if (!stdin.isTTY || !stdin.setRawMode) throw new Error("Execute pelo PowerShell/Terminal interativo para digitar a senha de forma oculta.");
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
  const jar = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => jar.map(({ name, value }) => ({ name, value })),
      setAll: (items) => {
        for (const item of items) {
          const index = jar.findIndex((cookie) => cookie.name === item.name);
          if (index < 0) jar.push(item);
          else jar[index] = item;
        }
      },
    },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  check(!error && data.user, "Falha ao autenticar " + label + (error?.code ? " (" + error.code + ")" : "") + ".");
  const { data: profile, error: profileError } = await supabase.from("people").select("id,is_discoverable").single();
  check(!profileError && profile, "Perfil não encontrado para " + label + ".");
  const cookie = jar.map(({ name, value }) => name + "=" + value).join("; ");
  check(cookie.length > 0, "Não foi possível obter os cookies da sessão autenticada.");
  return { supabase, cookie, userId: data.user.id, profileId: profile.id, discoverable: profile.is_discoverable === true };
}

async function expectStatus(label, response, expected) {
  check(response.status === expected, label + ": esperado HTTP " + expected + ", recebido " + response.status + ".");
  console.log("OK — " + label + " (HTTP " + expected + ").");
}

async function expectImage(label, response) {
  check(response.status === 200, label + ": esperado HTTP 200, recebido " + response.status + ".");
  check(response.headers.get("content-type") === "image/jpeg", label + ": Content-Type incorreto.");
  check(response.headers.get("cache-control")?.includes("no-store"), label + ": faltou no-store.");
  check(response.headers.get("cross-origin-resource-policy") === "same-origin", label + ": CORP incorreto.");
  check(response.headers.get("x-content-type-options") === "nosniff", label + ": nosniff ausente.");
  check((await response.arrayBuffer()).byteLength > 0, label + ": imagem vazia.");
  console.log("OK — " + label + " (HTTP 200 e cabeçalhos corretos).");
}

const config = readEnv();
const baseUrl = (process.env.INCLUNA_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
let owner, viewer, ownerProfileId, viewerProfileId, photoId, photoPath;
let viewerBlockCreated = false, ownerBlockCreated = false;

try {
  owner = await login("proprietária (descartável)", config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  viewer = await login("visualizadora (outra descartável)", config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  ownerProfileId = owner.profileId;
  viewerProfileId = viewer.profileId;
  check(owner.userId !== viewer.userId && ownerProfileId !== viewerProfileId, "Use duas contas diferentes.");
  check(owner.discoverable, "A conta proprietária precisa estar com a descoberta habilitada.");
  const { data: consent, error: consentError } = await owner.supabase.rpc("has_active_photo_consent");
  check(!consentError && consent === true, "A conta proprietária precisa ter consentimento de fotos ativo.");

  const { data: existing, error: existingError } = await owner.supabase.from("profile_photos").select("id,path,position").eq("profile_id", ownerProfileId);
  check(!existingError && existing, "Não foi possível verificar a galeria.");
  const used = new Set(existing.map((row) => row.position));
  const position = [0, 1, 2, 3, 4, 5].find((value) => !used.has(value));
  check(position !== undefined && existing.length < 6, "A conta proprietária precisa ter um espaço livre na galeria.");

  const { data: blocksA, error: blocksAError } = await owner.supabase.from("blocks").select("blocker_id").eq("blocker_id", ownerProfileId).eq("blocked_id", viewerProfileId);
  const { data: blocksB, error: blocksBError } = await viewer.supabase.from("blocks").select("blocker_id").eq("blocker_id", viewerProfileId).eq("blocked_id", ownerProfileId);
  check(!blocksAError && !blocksBError && blocksA.length === 0 && blocksB.length === 0, "Remova previamente qualquer bloqueio existente entre as duas contas de teste.");

  // Send two requests for the same free slot at once. Exactly one may win.
  const jpeg = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#777777" } }).jpeg().toBuffer();
  const previousIds = new Set(existing.map((row) => String(row.id)));
  const makeUpload = (filename) => {
    const form = new FormData();
    form.append("file", new Blob([jpeg], { type: "image/jpeg" }), filename);
    form.append("position", String(position));
    return fetch(baseUrl + "/api/profile-photos", {
      method: "POST", headers: { cookie: owner.cookie, origin: baseUrl }, body: form, cache: "no-store",
    });
  };
  const uploadResponses = await Promise.all([
    makeUpload("concurrent-slot-a.jpg"),
    makeUpload("concurrent-slot-b.jpg"),
  ]);
  const statuses = uploadResponses.map((response) => response.status).sort((a, b) => a - b);
  check(statuses[0] === 201 && statuses[1] === 409,
    "Envios simultâneos para a mesma posição devem retornar exatamente um HTTP 201 e um HTTP 409; recebidos: " + statuses.join(", ") + ".");
  console.log("OK — dois envios simultâneos à mesma posição produziram um HTTP 201 e um HTTP 409.");

  const { data: after, error: afterError } = await owner.supabase.from("profile_photos").select("id,path,position").eq("profile_id", ownerProfileId);
  check(!afterError && after, "Não foi possível localizar a foto criada pelo endpoint.");
  const createdRows = after.filter((row) => !previousIds.has(String(row.id)));
  check(createdRows.length === 1 && createdRows[0].position === position,
    "A concorrência deixou quantidade ou posição inesperada de fotos.");
  const created = createdRows[0];
  photoId = created.id;
  photoPath = created.path;
  check(photoPath.startsWith(owner.userId + "/"), "O caminho criado não pertence à pasta da proprietária.");

  // Re-uploading the same normalized image into another free slot must be rejected.
  const duplicatePosition = [0, 1, 2, 3, 4, 5].find((value) =>
    value !== position && !after.some((row) => row.position === value)
  );
  check(duplicatePosition !== undefined, "O teste de duplicidade precisa de outro espaço livre.");
  const duplicateForm = new FormData();
  duplicateForm.append("file", new Blob([jpeg], { type: "image/jpeg" }), "same-photo-again.jpg");
  duplicateForm.append("position", String(duplicatePosition));
  await expectStatus("reenvio de foto já presente na galeria", await fetch(baseUrl + "/api/profile-photos", {
    method: "POST", headers: { cookie: owner.cookie, origin: baseUrl }, body: duplicateForm, cache: "no-store",
  }), 409);

  const ownUrl = baseUrl + "/api/profile-photos/" + encodeURIComponent(String(photoId));
  await expectImage("proprietária lendo foto privada pela rota de perfil", await fetch(ownUrl, { headers: { cookie: owner.cookie }, cache: "no-store" }));
  await expectStatus("outra conta tentando acessar a foto privada por ID", await fetch(ownUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }), 404);
  await expectStatus("acesso sem autenticação à rota de perfil", await fetch(ownUrl, { cache: "no-store" }), 404);

  const discoveryUrl = baseUrl + "/api/discovery-photos?path=" + encodeURIComponent(photoPath);
  await expectStatus("foto privada negada na rota de descoberta", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }), 404);
  const traversal = baseUrl + "/api/discovery-photos?path=" + encodeURIComponent(owner.userId + "/../" + randomUUID() + ".jpg");
  await expectStatus("tentativa de path traversal", await fetch(traversal, { headers: { cookie: viewer.cookie }, cache: "no-store" }), 404);

  const { error: publishError } = await owner.supabase.from("profile_photos").update({ is_public: true }).eq("id", photoId).eq("profile_id", ownerProfileId);
  check(!publishError, "Não foi possível publicar a foto temporária.");
  const { data: allowed, error: allowedError } = await viewer.supabase.rpc("can_view_profile_photo", { object_name: photoPath });
  check(!allowedError && allowed === true, "A RPC não autorizou a foto publicada para a visualizadora.");
  await expectImage("visualizadora lendo foto publicada pela rota de descoberta", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }));

  const { error: viewerBlockError } = await viewer.supabase.from("blocks").insert({ blocker_id: viewerProfileId, blocked_id: ownerProfileId });
  check(!viewerBlockError, "Não foi possível criar o bloqueio visualizadora → proprietária.");
  viewerBlockCreated = true;
  await expectImage("acesso preservado quando a visualizadora bloqueia a proprietária", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }));
  const { error: removeViewerBlockError } = await viewer.supabase.from("blocks").delete().eq("blocker_id", viewerProfileId).eq("blocked_id", ownerProfileId);
  check(!removeViewerBlockError, "Não foi possível remover o bloqueio da visualizadora.");
  viewerBlockCreated = false;
  await expectImage("acesso restaurado após remover bloqueio da visualizadora", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }));

  const { error: ownerBlockError } = await owner.supabase.from("blocks").insert({ blocker_id: ownerProfileId, blocked_id: viewerProfileId });
  check(!ownerBlockError, "Não foi possível criar o bloqueio proprietária → visualizadora.");
  ownerBlockCreated = true;
  await expectStatus("rota após bloqueio feito pela proprietária", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }), 404);
  const { error: removeOwnerBlockError } = await owner.supabase.from("blocks").delete().eq("blocker_id", ownerProfileId).eq("blocked_id", viewerProfileId);
  check(!removeOwnerBlockError, "Não foi possível remover o bloqueio da proprietária.");
  ownerBlockCreated = false;
  await expectImage("acesso restaurado após remover bloqueio da proprietária", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }));

  const { error: privatizeError } = await owner.supabase.from("profile_photos").update({ is_public: false }).eq("id", photoId).eq("profile_id", ownerProfileId);
  check(!privatizeError, "Não foi possível tornar a foto privada novamente.");
  await expectStatus("rota após revogar a publicação", await fetch(discoveryUrl, { headers: { cookie: viewer.cookie }, cache: "no-store" }), 404);

  const { data: directMetadataDelete, error: directMetadataDeleteError } = await owner.supabase
    .from("profile_photos").delete().eq("id", photoId).eq("profile_id", ownerProfileId).select("id");
  check(!!directMetadataDeleteError || !directMetadataDelete?.length,
    "FALHA: a proprietária conseguiu excluir diretamente os metadados da foto.");
  console.log("OK — exclusão direta dos metadados foi bloqueada.");

  const { error: directPathUpdateError } = await owner.supabase
    .from("profile_photos")
    .update({ path: owner.userId + "/" + randomUUID() + ".jpg" })
    .eq("id", photoId)
    .eq("profile_id", ownerProfileId);
  check(!!directPathUpdateError, "FALHA: a proprietária conseguiu alterar diretamente o caminho do objeto da foto.");
  console.log("OK — alteração direta do caminho da foto foi bloqueada.");

  // Use Storage list metadata instead of download(), which may be served from cache.
  const [storageFolder, storageObjectName] = photoPath.split("/");
  check(!!storageFolder && !!storageObjectName && !photoPath.includes("/", photoPath.indexOf("/") + 1),
    "Caminho inesperado para o objeto temporário.");

  const { data: beforeDirectDelete, error: beforeDirectDeleteError } =
    await owner.supabase.storage.from("photos").list(storageFolder, { search: storageObjectName, limit: 100 });
  check(!beforeDirectDeleteError && beforeDirectDelete.some((item) => item.name === storageObjectName),
    "Não foi possível confirmar que o objeto existe antes do teste de exclusão direta.");

  await owner.supabase.storage.from("photos").remove([photoPath]);

  const { data: afterDirectDelete, error: afterDirectDeleteError } =
    await owner.supabase.storage.from("photos").list(storageFolder, { search: storageObjectName, limit: 100 });
  check(!afterDirectDeleteError && afterDirectDelete.some((item) => item.name === storageObjectName),
    "FALHA: a tentativa direta removeu o objeto do Storage; a proteção RLS não bloqueou a exclusão.");
  console.log("OK — tentativa de exclusão direta não removeu o objeto do Storage.");

  const deleteUrl = baseUrl + "/api/profile-photos/" + encodeURIComponent(String(photoId));
  await expectStatus("outra conta tentando excluir a foto", await fetch(deleteUrl, {
    method: "DELETE", headers: { cookie: viewer.cookie, origin: baseUrl }, cache: "no-store",
  }), 404);
  await expectStatus("exclusão sem autenticação", await fetch(deleteUrl, {
    method: "DELETE", headers: { origin: baseUrl }, cache: "no-store",
  }), 404);

  const deleteResponse = await fetch(deleteUrl, {
    method: "DELETE", headers: { cookie: owner.cookie, origin: baseUrl }, cache: "no-store",
  });
  await expectStatus("proprietária excluindo a foto pela rota protegida", deleteResponse, 200);

  const { data: remainingMetadata, error: remainingMetadataError } = await owner.supabase
    .from("profile_photos").select("id").eq("id", photoId).eq("profile_id", ownerProfileId);
  check(!remainingMetadataError && remainingMetadata.length === 0, "Os metadados da foto permaneceram após a exclusão.");
  const { data: remainingObjects, error: remainingObjectsError } = await owner.supabase.storage
    .from("photos").list(storageFolder, { search: storageObjectName, limit: 100 });
  check(!remainingObjectsError && !remainingObjects.some((item) => item.name === storageObjectName),
    "O objeto permaneceu listado no Storage após a exclusão.");
  console.log("OK — exclusão pela rota removeu metadados e objeto do Storage.");

  photoId = undefined;
  photoPath = undefined;
  console.log("\nRESULTADO: integração HTTP das rotas de fotos passou.");
} catch (error) {
  console.error("\nTESTE INTERROMPIDO:", error?.message ?? error);
  process.exitCode = 1;
} finally {
  if (viewerBlockCreated && viewer) {
    const { error } = await viewer.supabase.from("blocks").delete().eq("blocker_id", viewerProfileId).eq("blocked_id", ownerProfileId);
    if (error) console.error("ATENÇÃO: falha ao limpar bloqueio temporário da visualizadora.");
  }
  if (ownerBlockCreated && owner) {
    const { error } = await owner.supabase.from("blocks").delete().eq("blocker_id", ownerProfileId).eq("blocked_id", viewerProfileId);
    if (error) console.error("ATENÇÃO: falha ao limpar bloqueio temporário da proprietária.");
  }
  if (owner && photoPath && photoId) {
    const cleanupUrl = baseUrl + "/api/profile-photos/" + encodeURIComponent(String(photoId));
    const cleanupResponse = await fetch(cleanupUrl, {
      method: "DELETE", headers: { cookie: owner.cookie, origin: baseUrl }, cache: "no-store",
    }).catch(() => null);
    if (!cleanupResponse || (cleanupResponse.status !== 200 && cleanupResponse.status !== 404)) {
      console.error("ATENÇÃO: falha ao limpar foto temporária pela rota protegida.");
    }
  }
  if (owner) await owner.supabase.auth.signOut();
  if (viewer) await viewer.supabase.auth.signOut();
  console.log("Limpeza executada ou avisada acima; não repita se houver falha de limpeza.");
}
