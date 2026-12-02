import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createServerClient } from "@supabase/ssr";

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function readEnv() {
  const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const values = {};
  for (const line of raw.split(/\\r?\\n/)) {
    const match = line.match(/^\\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\\s*=\\s*(.*)\\s*$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\\1$/, "$2").trim();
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
        if (c === "\\u0003") { stdout.write("\\n"); done(new Error("Cancelado.")); return; }
        if (c === "\\r" || c === "\\n") { stdout.write("\\n"); done(); return; }
        if (c === "\\u007f" || c === "\\b") value = value.slice(0, -1);
        else if (c >= " ") value += c;
      }
    };
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

const config = readEnv();
const rl = createInterface({ input: stdin, output: stdout });
const email = (await rl.question("E-mail de uma conta descartável NOVA (teste de limite): ")).trim();
rl.close();
const password = await hidden("Senha (entrada oculta): ");
const jar = [];
const supabase = createServerClient(config.NEXT_PUBLIC_SUPABASE_URL, config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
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
check(!error && data.user, "Falha ao autenticar a conta descartável" + (error?.code ? " (" + error.code + ")" : "") + ".");
const cookie = jar.map(({ name, value }) => name + "=" + value).join("; ");
check(cookie.length > 0, "Não foi possível obter os cookies da sessão autenticada.");

const baseUrl = (process.env.INCLUNA_BASE_URL || "http://localhost:3000").replace(/\\/$/, "");
const responses = await Promise.all(Array.from({ length: 12 }, () =>
  fetch(baseUrl + "/api/profile-photos", {
    method: "POST",
    headers: { cookie, origin: baseUrl, "content-type": "application/json" },
    body: "{}",
    cache: "no-store",
  })
));
const counts = responses.reduce((acc, response) => {
  acc[response.status] = (acc[response.status] || 0) + 1;
  return acc;
}, {});
check(counts[400] === 10 && counts[429] === 2,
  "Esperado exatamente 10 respostas HTTP 400 (tentativas contabilizadas) e 2 HTTP 429; recebido: " + JSON.stringify(counts));
console.log("OK — 10 tentativas autenticadas inválidas foram contabilizadas antes do parsing (HTTP 400).");
console.log("OK — as 2 tentativas excedentes foram bloqueadas antes da leitura do corpo (HTTP 429).");
console.log("OK — limite atômico respeitado em 12 requisições concorrentes.");
console.log("ATENÇÃO: esta conta de teste ficará limitada até a janela de uma hora expirar. Use uma conta descartável nova para repetir o teste.");
await supabase.auth.signOut();
