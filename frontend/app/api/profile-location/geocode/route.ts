import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type GeocodeAddress = {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  state?: string;
  province?: string;
  region?: string;
  state_district?: string;
  country_code?: string;
  country?: string;
};

type GeocodeResponse = { city: string; state: string; country_code: string; country: string; latitude: number; longitude: number };
type NominatimResult = { lat?: string; lon?: string; display_name?: string; address?: GeocodeAddress };
const responseCache = new Map<string, { data: GeocodeResponse[] | GeocodeResponse; expiresAt: number }>();

function cacheResponse(key: string, data: GeocodeResponse[] | GeocodeResponse, ttl: number) {
  if (responseCache.size >= 500 && !responseCache.has(key)) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { data, expiresAt: Date.now() + ttl });
}

function isAddressLikeQuery(query: string) {
  const normalized = query.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const addressTerms = /\\b(rua|r\\.?|avenida|av\\.?|travessa|tv\\.?|alameda|estrada|rodovia|rod\\.?|praca|street|st\\.?|avenue|ave\\.?|road|rd\\.?|highway|hwy|apartamento|apto\\.?|casa|bloco|sala|cep|codigo postal|postal code|zip code)\\b/;
  return /\\d/.test(normalized) || addressTerms.test(normalized);
}

function normalizeResult(result: NominatimResult): GeocodeResponse | null {
  const address = result.address;
  const city = address?.city ?? address?.town ?? address?.village ?? address?.municipality ?? address?.county;
  const state = address?.state ?? address?.province ?? address?.region ?? address?.state_district;
  const countryCode = address?.country_code?.toUpperCase();
  const latitude = Number(result.lat);
  const longitude = Number(result.lon);
  if (!city || !state || !countryCode || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    city: city.slice(0, 100), state: state.slice(0, 80), country_code: countryCode,
    country: (address?.country ?? "").slice(0, 80), latitude, longitude,
  };
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Sessão necessária." }, { status: 401 });

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : null;
  if (claimsError || claims?.sub !== user.id || !sessionId) {
    return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Solicitação inválida." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Solicitação inválida." }, { status: 400 });
  }

  const mode = body.mode;
  let url: URL;
  let cacheKey = "";
  if (mode === "search") {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 2 || query.length > 160) {
      return NextResponse.json({ error: "Digite pelo menos duas letras para buscar uma localidade." }, { status: 400 });
    }
    if (isAddressLikeQuery(query)) {
      return NextResponse.json({ error: "Para proteger sua privacidade, pesquise somente cidade, região ou país. Não informe rua, número, CEP ou endereço completo." }, { status: 400 });
    }
    cacheKey = "search:" + query.toLocaleLowerCase("pt-BR");
    url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({ q: query, format: "jsonv2", addressdetails: "1", limit: "8", "accept-language": "pt-BR" }).toString();
  } else if (mode === "reverse") {
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return NextResponse.json({ error: "Coordenadas inválidas." }, { status: 400 });
    }
    cacheKey = "reverse:" + (Math.round(latitude * 100) / 100) + "," + (Math.round(longitude * 100) / 100);
    url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.search = new URLSearchParams({
      lat: String(latitude),
      lon: String(longitude),
      format: "jsonv2",
      addressdetails: "1",
      "accept-language": "pt-BR",
    }).toString();
  } else {
    return NextResponse.json({ error: "Tipo de localização inválido." }, { status: 400 });
  }

  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.data, { headers: { "Cache-Control": "private, max-age=3600" } });
  }

  const admin = createAdminClient();
  const { data: canGeocode, error: rateLimitError } = await admin.rpc("claim_location_geocode_request", {
    p_user_id: user.id,
    p_session_id: sessionId,
  });
  if (rateLimitError) {
    return NextResponse.json({ error: "Não foi possível validar a solicitação de localização." }, { status: 503 });
  }
  if (canGeocode !== true) {
    return NextResponse.json({ error: "Aguarde um instante antes de tentar novamente." }, { status: 429 });
  }

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Incluna/1.0 profile-location geocoding",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Geocoding provider unavailable");
    const payload = await response.json() as NominatimResult | NominatimResult[];
    if (mode === "search") {
      const results = (Array.isArray(payload) ? payload : [payload])
        .map(normalizeResult)
        .filter((item): item is GeocodeResponse => item !== null)
        .filter((item, index, all) => all.findIndex((candidate) =>
          candidate.city.toLocaleLowerCase("pt-BR") === item.city.toLocaleLowerCase("pt-BR") &&
          candidate.state.toLocaleLowerCase("pt-BR") === item.state.toLocaleLowerCase("pt-BR") &&
          candidate.country_code === item.country_code
        ) === index);
      cacheResponse(cacheKey, results, 21600000);
      return NextResponse.json(results, { headers: { "Cache-Control": "private, max-age=3600" } });
    }
    const result = Array.isArray(payload) ? payload[0] : payload;
    const data = result ? normalizeResult(result) : null;
    if (!data) return NextResponse.json({ error: "Não encontramos cidade e região suficientes. Tente outra localidade." }, { status: 404 });
    cacheResponse(cacheKey, data, 24 * 60 * 60 * 1000);
    return NextResponse.json(data, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch {
    return NextResponse.json({ error: "O serviço de localização está temporariamente indisponível. Tente novamente." }, { status: 503 });
  }
}
