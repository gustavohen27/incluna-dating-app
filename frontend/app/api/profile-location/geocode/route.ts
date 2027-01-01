import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { approximateCoordinates } from "@/lib/location-privacy";
import { readBoundedResponseJson } from "@/lib/bounded-response-json";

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
  const normalized = query.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const addressTerms = /\b(rua|r\.?|avenida|av\.?|travessa|tv\.?|alameda|estrada|rodovia|rod\.?|praca|street|st\.?|avenue|ave\.?|road|rd\.?|highway|hwy|apartamento|apto\.?|bloco|sala|cep|codigo postal|postal code|zip code)\b/;
  return /\d/.test(normalized) || addressTerms.test(normalized);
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

const MAX_LOCATION_REQUEST_BYTES = 8 * 1024;

async function readBoundedJson(request: Request): Promise<unknown | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_LOCATION_REQUEST_BYTES) {
      return null;
    }
  }

  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_LOCATION_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const requestHost = request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const requestProtocol = forwardedProto ? `${forwardedProto}:` : new URL(request.url).protocol;

  try {
    const originUrl = origin ? new URL(origin) : null;
    if (
      !originUrl ||
      !requestHost ||
      originUrl.host.toLowerCase() !== requestHost.toLowerCase() ||
      originUrl.protocol !== requestProtocol
    ) {
      return NextResponse.json({ error: "Request origin is not authorized." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "Request origin is not authorized." }, { status: 403 });
  }

  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return NextResponse.json({ error: "Submit the location request as JSON." }, { status: 415 });
  }

  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "An active session is required." }, { status: 401 });

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : null;
  if (claimsError || claims?.sub !== user.id || !sessionId) {
    return NextResponse.json({ error: "Invalid session." }, { status: 401 });
  }

  const parsed = await readBoundedJson(request);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const body = parsed as Record<string, unknown>;

  const mode = body.mode;
  let url: URL;
  let cacheKey = "";
  if (mode === "search") {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 2 || query.length > 160) {
      return NextResponse.json({ error: "Enter at least two characters to search for a location." }, { status: 400 });
    }
    if (isAddressLikeQuery(query)) {
      return NextResponse.json({ error: "To protect your privacy, search only for a city, region, or country. Do not enter a street, building number, postal code, or full address." }, { status: 400 });
    }
    cacheKey = "search:" + query.toLocaleLowerCase("pt-BR");
    url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({ q: query, format: "jsonv2", addressdetails: "1", limit: "8", "accept-language": "pt-BR" }).toString();
  } else if (mode === "reverse") {
    // Enforce the documented privacy precision at the server boundary too.
    // A caller can bypass the browser UI and invoke this authenticated route
    // directly, so never forward full-precision coordinates to Nominatim.
    const coordinates = approximateCoordinates(
      Number(body.latitude),
      Number(body.longitude),
    );
    if (!coordinates) {
      return NextResponse.json({ error: "Invalid coordinates." }, { status: 400 });
    }
    const { latitude, longitude } = coordinates;
    cacheKey = "reverse:" + latitude + "," + longitude;
    url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.search = new URLSearchParams({
      lat: String(latitude),
      lon: String(longitude),
      format: "jsonv2",
      addressdetails: "1",
      "accept-language": "pt-BR",
    }).toString();
  } else {
    return NextResponse.json({ error: "Invalid location type." }, { status: 400 });
  }

  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.data, { headers: { "Cache-Control": "private, no-store, max-age=0, must-revalidate" } });
  }

  const admin = createAdminClient();
  const { data: canGeocode, error: rateLimitError } = await admin.rpc("claim_location_geocode_request", {
    p_user_id: user.id,
    p_session_id: sessionId,
  });
  if (rateLimitError) {
    return NextResponse.json({ error: "Could not validate the location request." }, { status: 503 });
  }
  if (canGeocode !== true) {
    return NextResponse.json(
      { error: "Please wait a moment before trying again." },
      { status: 429, headers: { "Retry-After": "2" } }
    );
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
    const providerContentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!providerContentType.includes("application/json")) {
      throw new Error("Geocoding provider returned an unexpected response type");
    }
    // Search is capped at eight results. A 256 KiB ceiling is generous for
    // normal Nominatim responses while preventing an unexpectedly large body
    // from being buffered and parsed without a bound.
    const providerPayload = await readBoundedResponseJson(response, 256 * 1024);
    if (!providerPayload.ok) {
      throw new Error(
        providerPayload.reason === "too_large"
          ? "Geocoding provider response exceeded the size limit"
          : "Geocoding provider returned invalid JSON",
      );
    }
    const payload = providerPayload.value as NominatimResult | NominatimResult[];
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
      return NextResponse.json(results, { headers: { "Cache-Control": "private, no-store, max-age=0, must-revalidate" } });
    }
    const result = Array.isArray(payload) ? payload[0] : payload;
    const data = result ? normalizeResult(result) : null;
    if (!data) return NextResponse.json({ error: "We could not find enough information to identify a city and region. Try another location." }, { status: 404 });
    cacheResponse(cacheKey, data, 24 * 60 * 60 * 1000);
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store, max-age=0, must-revalidate" } });
  } catch {
    return NextResponse.json({ error: "The location service is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
