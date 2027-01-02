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
  initialCountryName = "Brazil",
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
    mode === "profile" ? "Location is optional. You can leave this field blank." : "Enter your city and confirm the location.",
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
    setStatus("Search for and select a location to confirm.");
  }

  async function resolveLocation(payload: Record<string, unknown>, selectedSource: LocationSource) {
    setBusy(true);
    setStatus("Finding your location...");
    try {
      const response = await fetch("/api/profile-location/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as ResolvedLocation & { error?: string };
      if (!response.ok || !result.city || !result.state || !result.country_code) {
        throw new Error(result.error || "Could not identify this location.");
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
        setStatus("Location saved. The displayed distance will be approximate.");
      } else {
        setStatus("Location confirmed. It will be saved when you create your profile.");
      }
    } catch (error) {
      setCoordinates(null);
      setSource(null);
      setStatus(error instanceof Error ? error.message : "Could not find your city.");
    } finally {
      setBusy(false);
    }
  }

  async function searchManualLocation() {
    const query = locationQuery.trim();
    if (query.length < 2) {
      setStatus("Enter at least two characters to search for a location.");
      return;
    }
    setBusy(true);
    setSuggestions([]);
    setStatus("Searching for locations...");
    try {
      const response = await fetch("/api/profile-location/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "search", query }),
      });
      const result = await response.json() as ResolvedLocation[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) ? result.error || "Could not search for this location." : "Invalid response.");
      }
      setSuggestions(result);
      setStatus(result.length ? "Select one of the locations found." : "No locations found. Try another search term.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not search for locations.");
    } finally {
      setBusy(false);
    }
  }

  async function selectLocation(result: ResolvedLocation) {
    setBusy(true);
    setSuggestions([]);
    setStatus("Saving location...");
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
      setStatus(mode === "profile" ? "Location saved. The displayed distance will be approximate." : "Location confirmed. It will be saved when you create your profile.");
    } catch (error) {
      setCoordinates(null);
      setSource(null);
      setStatus(error instanceof Error ? error.message : "Could not save this location.");
    } finally {
      setBusy(false);
    }
  }

  async function removeSavedLocation() {
    if (mode !== "profile" || busy) return;
    setBusy(true);
    setStatus("Removing saved location...");
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("remove_my_profile_location");
      if (error) throw error;
      setCity("");
      setState("");
      setCountryCode("");
      setCoordinates(null);
      setSource(null);
      setSuggestions([]);
      setLocationQuery("");
      window.dispatchEvent(new CustomEvent("incluna:profile-location-updated", { detail: { city: "" } }));
      setStatus("Location removed. You can add it again at any time.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not remove your location.");
    } finally {
      setBusy(false);
    }
  }

  function searchCurrentLocation() {
    if (!navigator.geolocation) {
      setStatus("This browser does not support GPS location. Enter the place you want and select “Search location”.");
      return;
    }

    setBusy(true);
    setStatus("Requesting location permission from your browser...");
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
        setStatus("Could not access GPS. You can enter any city and select “Search location”.");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }

  return (
    <section className={"profile-location-picker " + (mode === "profile" ? "profile-location-picker--profile" : "profile-location-picker--onboarding")} aria-labelledby={mode + "-location-title"}>
      <div className="profile-location-heading">
        <span className="eyebrow">LOCATION</span>
        <h2 id={mode + "-location-title"}>{mode === "onboarding" ? "Where are you located?" : "My location"}</h2>
        <p>Optional: leave this blank if you do not want to share your location. It will only be filled in when you choose a location or use the current location button. Enter a city, region, or country and select one of the results, or use the location icon to identify where you are. Search uses Nominatim/OpenStreetMap; if you use GPS, only rounded coordinates are sent to identify the location. Do not enter a street, building number, postal code, or full address.</p>
      </div>
      <div className="profile-location-search-row">
        <label htmlFor={mode + "-location-query"}>Location</label>
        <div className="profile-location-search-control">
          <input
            id={mode + "-location-query"}
            value={locationQuery}
            onChange={(event) => { setLocationQuery(event.target.value); invalidateLocation(); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchManualLocation(); } }}
            maxLength={160}
            placeholder="Enter a city, region, or country"
            autoComplete="off"
            disabled={busy}
          />
        </div>
        <div className="profile-location-actions">
          <button type="button" className="profile-location-search-button" onClick={searchManualLocation} disabled={busy}>
            {busy ? "Searching..." : "Search location"}
          </button>
          <button type="button" className="profile-location-gps-icon" onClick={searchCurrentLocation} disabled={busy} aria-label="Use my current location" title="Use my current location">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
          </button>
        </div>
        {suggestions.length > 0 && (
          <div ref={suggestionsRef} className="profile-location-suggestions" role="listbox" aria-label="Locations found">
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
      {mode === "profile" && (city || coordinates || source) && (
        <button type="button" className="profile-location-remove-button" onClick={() => void removeSavedLocation()} disabled={busy}>
          Remove my location
        </button>
      )}
      <p className={"profile-location-status " + (coordinates ? "is-confirmed" : "")} role="status" aria-live="polite">{status}</p>
      <small className="profile-location-attribution">Geocoding by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</small>
    </section>
  );
}
