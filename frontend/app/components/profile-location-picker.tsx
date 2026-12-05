"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type LocationSource = "gps" | "manual";
type Props = {
  mode: "onboarding" | "profile";
  initialCity?: string;
  initialState?: string;
  initialCountryCode?: string;
  initialCountryName?: string;
  initialSource?: LocationSource | null;
};

type ResolvedLocation = {
  city: string;
  state: string;
  country_code: string;
  country?: string;
  latitude: number;
  longitude: number;
};

export function ProfileLocationPicker({
  mode,
  initialCity = "",
  initialState = "",
  initialCountryCode = "BR",
  initialCountryName = "Brasil",
  initialSource = null,
}: Props) {
  const [city, setCity] = useState(initialCity);
  const [state, setState] = useState(initialState);
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [countryName, setCountryName] = useState(initialCountryName);
  const [locationQuery, setLocationQuery] = useState(
    [initialCity, initialState, initialCountryName].filter(Boolean).join(", "),
  );
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [source, setSource] = useState<LocationSource | null>(initialSource);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    mode === "profile" && initialCity ? "Localização salva." : "Informe sua cidade e confirme a localização.",
  );

  function invalidateLocation() {
    setCity("");
    setState("");
    setCountryCode("");
    setCoordinates(null);
    setSource(null);
    setStatus("Localização alterada. Use “Buscar local” para confirmar.");
  }

  async function resolveLocation(payload: Record<string, unknown>, selectedSource: LocationSource) {
    setBusy(true);
    setStatus("Localizando...");
    try {
      const response = await fetch("/api/profile-location/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as ResolvedLocation & { error?: string };
      if (!response.ok || !result.city || !result.state || !result.country_code) {
        throw new Error(result.error || "Não foi possível identificar essa localização.");
      }

      const resolvedCountry = result.country || countryName;
      setCity(result.city);
      setState(result.state);
      setCountryCode(result.country_code.toUpperCase());
      setCountryName(resolvedCountry);
      setLocationQuery([result.city, result.state, resolvedCountry].filter(Boolean).join(", "));
      setCoordinates({ latitude: result.latitude, longitude: result.longitude });
      setSource(selectedSource);

      if (mode === "profile") {
        const supabase = createClient();
        const { error } = await supabase.rpc("save_my_profile_location", {
          p_latitude: result.latitude,
          p_longitude: result.longitude,
          p_city: result.city,
          p_state: result.state,
          p_country_code: result.country_code.toUpperCase(),
          p_source: selectedSource,
        });
        if (error) throw error;
        window.dispatchEvent(new CustomEvent("incluna:profile-location-updated", { detail: { city: result.city + ", " + result.state } }));
        setStatus("Localização salva. A distância exibida será aproximada.");
      } else {
        setStatus("Localização confirmada. Ela será salva ao criar seu perfil.");
      }
    } catch (error) {
      setCoordinates(null);
      setSource(null);
      setStatus(error instanceof Error ? error.message : "Não foi possível localizar sua cidade.");
    } finally {
      setBusy(false);
    }
  }

  function searchManualLocation() {
    const parts = locationQuery.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) {
      setStatus("Informe cidade e estado/região. Para locais fora do país configurado, inclua também o país.");
      return;
    }
    const [searchCityName, searchState, ...countryParts] = parts;
    const searchCountry = countryParts.join(", ") || countryName;
    if (searchCityName.length < 2 || searchState.length < 2 || searchCountry.length < 2) {
      setStatus("Confira cidade, estado/região e país.");
      return;
    }
    void resolveLocation({
      mode: "search",
      city: searchCityName,
      state: searchState,
      country: searchCountry,
    }, "manual");
  }

  function searchCurrentLocation() {
    if (!navigator.geolocation) {
      setStatus("Este navegador não oferece suporte à localização por GPS. Informe o local desejado e use “Buscar local”.");
      return;
    }

    setBusy(true);
    setStatus("Solicitando permissão de localização ao navegador...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void resolveLocation({
          mode: "reverse",
          latitude: Math.round(position.coords.latitude * 100) / 100,
          longitude: Math.round(position.coords.longitude * 100) / 100,
        }, "gps");
      },
      () => {
        setBusy(false);
        setStatus("Não foi possível acessar o GPS. Você pode informar qualquer cidade e usar “Buscar local”.");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }

  return (
    <section className="profile-location-picker" aria-labelledby={mode + "-location-title"}>
      <div className="profile-location-heading">
        <span className="eyebrow">LOCALIZAÇÃO</span>
        <h2 id={mode + "-location-title"}>{mode === "onboarding" ? "Onde você está?" : "Minha localização"}</h2>
        <p>A localização ajuda a encontrar pessoas próximas. Você pode informar qualquer cidade, estado/região e país, ou usar o GPS para localizar onde está. Seu endereço e suas coordenadas exatas nunca serão exibidos.</p>
      </div>
      <div className="profile-location-search-row">
        <label htmlFor={mode + "-location-query"}>Localização</label>
        <div className="profile-location-search-control">
          <input
            id={mode + "-location-query"}
            value={locationQuery}
            onChange={(event) => { setLocationQuery(event.target.value); invalidateLocation(); }}
            maxLength={220}
            placeholder="Cidade, estado/região, país"
            autoComplete="off"
            disabled={busy}
          />
          <button type="button" className="profile-location-search-button" onClick={searchManualLocation} disabled={busy}>
            {busy ? "Buscando..." : "Buscar local"}
          </button>
          <button type="button" className="profile-location-search-button" onClick={searchCurrentLocation} disabled={busy}>
            Usar GPS
          </button>
        </div>
      </div>
      {mode === "onboarding" && (
        <>
          <input type="hidden" name="city" value={city} />
          <input type="hidden" name="location_latitude" value={coordinates?.latitude ?? ""} />
          <input type="hidden" name="location_longitude" value={coordinates?.longitude ?? ""} />
          <input type="hidden" name="location_state" value={state} />
          <input type="hidden" name="location_country_code" value={countryCode} />
          <input type="hidden" name="location_source" value={source ?? ""} />
        </>
      )}
      <p className={"profile-location-status " + (coordinates ? "is-confirmed" : "")} role="status" aria-live="polite">{status}</p>
      <small className="profile-location-attribution">Geocodificação por <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</small>
    </section>
  );
}
