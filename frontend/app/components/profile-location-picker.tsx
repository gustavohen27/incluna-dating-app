"use client";

import { useEffect, useRef, useState } from "react";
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
  label?: string;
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
    [initialCity, initialState, initialCity || initialState ? initialCountryName : ""].filter(Boolean).join(", "),
  );
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [source, setSource] = useState<LocationSource | null>(initialSource);
  const [suggestions, setSuggestions] = useState<ResolvedLocation[]>([]);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    mode === "profile" ? "Localização opcional. Você pode deixar este campo em branco." : "Informe sua cidade e confirme a localização.",
  );

  useEffect(() => {
    if (suggestions.length === 0) return;

    function handlePointerDown(event: PointerEvent) {
      if (!suggestionsRef.current?.contains(event.target as Node)) {
        setSuggestions([]);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setSuggestions([]);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [suggestions.length]);

  function invalidateLocation() {
    setCity("");
    setState("");
    setCountryCode("");
    setCoordinates(null);
    setSource(null);
    setSuggestions([]);
    setStatus("Pesquise e selecione uma localidade para confirmar.");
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

  async function searchManualLocation() {
    const query = locationQuery.trim();
    if (query.length < 2) {
      setStatus("Digite pelo menos duas letras para pesquisar uma localidade.");
      return;
    }
    setBusy(true);
    setSuggestions([]);
    setStatus("Buscando localidades...");
    try {
      const response = await fetch("/api/profile-location/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "search", query }),
      });
      const result = await response.json() as ResolvedLocation[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) ? result.error || "Não foi possível buscar essa localidade." : "Resposta inválida.");
      }
      setSuggestions(result);
      setStatus(result.length ? "Selecione uma das localidades encontradas." : "Nenhuma localidade encontrada. Tente outro termo.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível buscar localidades.");
    } finally {
      setBusy(false);
    }
  }

  async function selectLocation(result: ResolvedLocation) {
    setBusy(true);
    setSuggestions([]);
    setStatus("Salvando localização...");
    try {
      const resolvedCountry = result.country || countryName;
      if (mode === "profile") {
        const supabase = createClient();
        const { error } = await supabase.rpc("save_my_profile_location", {
          p_latitude: result.latitude,
          p_longitude: result.longitude,
          p_city: result.city,
          p_state: result.state,
          p_country_code: result.country_code.toUpperCase(),
          p_source: "manual",
        });
        if (error) throw error;
        window.dispatchEvent(new CustomEvent("incluna:profile-location-updated", { detail: { city: result.city + ", " + result.state } }));
      }
      setCity(result.city);
      setState(result.state);
      setCountryCode(result.country_code.toUpperCase());
      setCountryName(resolvedCountry);
      setLocationQuery([result.city, result.state, resolvedCountry].filter(Boolean).join(", "));
      setCoordinates({ latitude: result.latitude, longitude: result.longitude });
      setSource("manual");
      setStatus(mode === "profile" ? "Localização salva. A distância exibida será aproximada." : "Localização confirmada. Ela será salva ao criar seu perfil.");
    } catch (error) {
      setCoordinates(null);
      setSource(null);
      setStatus(error instanceof Error ? error.message : "Não foi possível salvar essa localização.");
    } finally {
      setBusy(false);
    }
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
    <section className={"profile-location-picker " + (mode === "profile" ? "profile-location-picker--profile" : "profile-location-picker--onboarding")} aria-labelledby={mode + "-location-title"}>
      <div className="profile-location-heading">
        <span className="eyebrow">LOCALIZAÇÃO</span>
        <h2 id={mode + "-location-title"}>{mode === "onboarding" ? "Onde você está?" : "Minha localização"}</h2>
        <p>Opcional: deixe em branco se não quiser informar sua localização. Ela só será preenchida quando você escolher uma localidade ou usar o botão de localização atual. Digite uma cidade, região ou país e selecione um dos resultados, ou use o ícone de localização para identificar onde está. A busca usa o Nominatim/OpenStreetMap; se usar GPS, somente coordenadas arredondadas são enviadas para identificar a localidade. Não informe rua, número, CEP ou endereço completo.</p>
      </div>
      <div className="profile-location-search-row">
        <label htmlFor={mode + "-location-query"}>Localização</label>
        <div className="profile-location-search-control">
          <input
            id={mode + "-location-query"}
            value={locationQuery}
            onChange={(event) => { setLocationQuery(event.target.value); invalidateLocation(); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchManualLocation(); } }}
            maxLength={160}
            placeholder="Digite cidade, região ou país"
            autoComplete="off"
            disabled={busy}
          />
        </div>
        <div className="profile-location-actions">
          <button type="button" className="profile-location-search-button" onClick={searchManualLocation} disabled={busy}>
            {busy ? "Buscando..." : "Buscar local"}
          </button>
          <button type="button" className="profile-location-gps-icon" onClick={searchCurrentLocation} disabled={busy} aria-label="Usar minha localização atual" title="Usar minha localização atual">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
          </button>
        </div>
        {suggestions.length > 0 && (
          <div ref={suggestionsRef} className="profile-location-suggestions" role="listbox" aria-label="Localidades encontradas">
            {suggestions.map((item, index) => (
              <button type="button" role="option" aria-selected="false" key={item.country_code + "-" + item.city + "-" + item.state + "-" + index} onClick={() => void selectLocation(item)} disabled={busy}>
                <strong>{item.city}</strong>
                <span>{[item.state, item.country].filter(Boolean).join(", ")}</span>
              </button>
            ))}
          </div>
        )}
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
