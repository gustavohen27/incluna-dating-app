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
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [source, setSource] = useState<LocationSource | null>(initialSource);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    mode === "profile" && initialCity ? "Localização salva." : "Escolha sua cidade ou use o GPS.",
  );

  function invalidateLocation() {
    setCoordinates(null);
    setSource(null);
    setStatus("Localização alterada. Pesquise a cidade para confirmar.");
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

      setCity(result.city);
      setState(result.state);
      setCountryCode(result.country_code.toUpperCase());
      if (result.country) setCountryName(result.country);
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

  function useGps() {
    if (!navigator.geolocation) {
      setStatus("Este navegador não oferece acesso à localização.");
      return;
    }
    setBusy(true);
    setStatus("Solicitando localização do dispositivo...");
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
        setStatus("Não foi possível acessar o GPS. Confira a permissão do navegador ou informe a cidade manualmente.");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }

  function searchCity() {
    if (city.trim().length < 2 || state.trim().length < 2 || countryName.trim().length < 2) {
      setStatus("Informe cidade, estado/região e país.");
      return;
    }
    void resolveLocation({
      mode: "search",
      city: city.trim(),
      state: state.trim(),
      country: countryName.trim(),
    }, "manual");
  }

  return (
    <section className="profile-location-picker" aria-labelledby={mode + "-location-title"}>
      <div className="profile-location-heading">
        <span className="eyebrow">LOCALIZAÇÃO</span>
        <h2 id={mode + "-location-title"}>{mode === "onboarding" ? "Onde você está?" : "Minha localização"}</h2>
        <p>A cidade faz parte do perfil básico. Confirme-a ou use o GPS para ativar distâncias aproximadas; esse recurso é opcional. Seu endereço e suas coordenadas exatas nunca serão exibidos.</p>
      </div>
      <div className="profile-location-fields">
        <label>
          Cidade
          <input
            name={mode === "onboarding" ? "city" : undefined}
            value={city}
            onChange={(event) => { setCity(event.target.value); invalidateLocation(); }}
            maxLength={100}
            required={mode === "onboarding"}
            placeholder="Ex.: Indaiatuba"
            disabled={busy}
          />
        </label>
        <label>
          Estado ou região
          <input
            value={state}
            onChange={(event) => { setState(event.target.value); invalidateLocation(); }}
            maxLength={80}
            placeholder="Ex.: São Paulo"
            disabled={busy}
          />
        </label>
        <label>
          País
          <input
            value={countryName}
            onChange={(event) => { setCountryName(event.target.value); setCountryCode(""); invalidateLocation(); }}
            maxLength={80}
            placeholder="Ex.: Brasil"
            disabled={busy}
          />
        </label>
      </div>
      <div className="profile-location-actions">
        <button type="button" className="profile-location-secondary" onClick={searchCity} disabled={busy}>
          {busy ? "Aguarde..." : "Confirmar cidade"}
        </button>
        <button type="button" className="profile-location-gps" onClick={useGps} disabled={busy}>
          Usar GPS
        </button>
      </div>
      {mode === "onboarding" && (
        <>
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
