import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type AirCurrent,
  type DisplayCard,
  type Readings,
  fetchCpcbData,
  findNearestCpcbStation,
  windDirection,
} from "./api";
import CardFx from "./card-fx";
import LocationSearch from "./location-search";

type CardKey = "temp" | "heat" | "wind_spd" | "wind_dir" | "humidity" | "pressure" | "noise" | "pm25" | "pm10" | "light";

const ALL_KEYS: CardKey[] = ["temp", "heat", "wind_spd", "wind_dir", "humidity", "pressure", "noise", "pm25", "pm10", "light"];

const GRIDS: Record<string, { label: string; cols: string }> = {
  auto: { label: "Auto", cols: "" },
  "5x2": { label: "5 × 2", cols: "repeat(5, 1fr)" },
  "2x5": { label: "2 × 5", cols: "repeat(2, 1fr)" },
  "10x1": { label: "10 × 1", cols: "repeat(10, 1fr)" },
  "1x10": { label: "1 × 10", cols: "1fr" },
};

const withTransition = (fn: () => void) => {
  if (!document.startViewTransition) { fn(); return; }
  document.startViewTransition(() => flushSync(fn));
};

const PRESETS: Record<string, { label: string; order: CardKey[] }> = {
  default: { label: "Default", order: ["temp", "heat", "wind_spd", "wind_dir", "humidity", "pressure", "noise", "pm25", "pm10", "light"] },
  air: { label: "Air Quality", order: ["pm25", "pm10", "humidity", "wind_spd", "wind_dir", "temp", "heat", "pressure", "noise", "light"] },
  comfort: { label: "Comfort", order: ["heat", "temp", "humidity", "noise", "light", "wind_spd", "wind_dir", "pressure", "pm25", "pm10"] },
  weather: { label: "Weather", order: ["temp", "wind_spd", "wind_dir", "pressure", "humidity", "heat", "light", "pm25", "pm10", "noise"] },
};

// India NAQI PM2.5 breakpoints (µg/m³)
const aqiTone = (pm: number) =>
  pm <= 30 ? "aqi-good" : pm <= 60 ? "aqi-sat" : pm <= 90 ? "aqi-mod" : pm <= 120 ? "aqi-poor" : pm <= 250 ? "aqi-vpoor" : "aqi-severe";

// India NAQI PM10 breakpoints (µg/m³)
const aqiTone10 = (pm: number) =>
  pm <= 50 ? "aqi-good" : pm <= 100 ? "aqi-sat" : pm <= 250 ? "aqi-mod" : pm <= 350 ? "aqi-poor" : pm <= 430 ? "aqi-vpoor" : "aqi-severe";

// NOAA heat-index risk bands, °C
const heatTone = (c: number) =>
  c < 27 ? "heat-ok" : c < 32 ? "heat-caution" : c < 41 ? "heat-xcaution" : c < 54 ? "heat-danger" : "heat-xdanger";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function Card({ card, fx }: { card: DisplayCard; fx: boolean }) {
  const i = card.intensity;
  // ponytail: speed/density switch in 3 bands so animation-duration doesn't jump on every reading
  const band = i === undefined || i < 0.04 ? 0 : i < 1 / 3 ? 1 : i < 2 / 3 ? 2 : 3;
  return (
    <article className={`reading-card ${card.tone}`} style={{ viewTransitionName: card.key, "--i": i } as React.CSSProperties}>
      {fx && i !== undefined && (
        <div className="card-fx" aria-hidden="true"><CardFx kind={card.key} i={i} band={band} /></div>
      )}
      <div className="reading-value">
        <strong>{card.value}</strong>
        {card.unit && <span>{card.unit}</span>}
      </div>
      <div className="reading-copy">
        <h2>{card.label}</h2>
        <p>{card.description}</p>
      </div>
    </article>
  );
}

// ponytail: +100 offset approximates SPL from dBFS; swap constant for a real calibration curve if accuracy matters
function useMicLevel() {
  const [level, setLevel] = useState<number | null>(null);

  useEffect(() => {
    let ctx: AudioContext | null = null;
    let interval: number | undefined;
    let stream: MediaStream | null = null;

    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((s) => {
        stream = s;
        ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(s);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);
        const buf = new Float32Array(analyser.fftSize);

        interval = window.setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const dbfs = rms > 0 ? 20 * Math.log10(rms) : -100;
          setLevel(Math.max(0, Math.round(dbfs + 100)));
        }, 1000);
      })
      .catch(() => undefined);

    return () => {
      if (interval) clearInterval(interval);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
    };
  }, []);

  return level;
}

export default function EnvironmentDashboard() {
  const [readings, setReadings] = useState<Readings | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    () => {
      const params = new URLSearchParams(window.location.search);
      const lat = parseFloat(params.get("lat") ?? "");
      const lon = parseFloat(params.get("lon") ?? "");
      return !isNaN(lat) && !isNaN(lon) ? { lat, lon } : null;
    },
  );
  const [placeName, setPlaceName] = useState(
    () => new URLSearchParams(window.location.search).get("place") ?? "",
  );
  const [layout, setLayout] = useState(() => {
    const l = new URLSearchParams(window.location.search).get("layout") ?? "default";
    return l in PRESETS ? l : "default";
  });
  const [grid, setGrid] = useState(() => {
    const g = new URLSearchParams(window.location.search).get("grid") ?? "auto";
    return g in GRIDS ? g : "auto";
  });
  const [hidden, setHidden] = useState<Set<CardKey>>(() => {
    const h = new URLSearchParams(window.location.search).get("hide") ?? "";
    const valid = new Set<string>(ALL_KEYS);
    return new Set(h.split(",").filter((k): k is CardKey => valid.has(k)));
  });
  const [fx, setFx] = useState(() => new URLSearchParams(window.location.search).get("fx") !== "off");
  const [showVisibility, setShowVisibility] = useState(false);
  const coordsRef = useRef(coords);
  const micLevel = useMicLevel();

  const loadReadings = useCallback(
    async (latitude: number, longitude: number) => {
      const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
      weatherUrl.search = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        current:
          "temperature_2m,relative_humidity_2m,apparent_temperature,surface_pressure,wind_speed_10m,wind_direction_10m,shortwave_radiation",
        timezone: "auto",
      }).toString();

      try {
        const [weatherResponse, cpcbRecords] = await Promise.all([
          fetch(weatherUrl),
          fetchCpcbData(),
        ]);
        if (!weatherResponse.ok) return;
        const weatherJson = await weatherResponse.json();

        const nearest = findNearestCpcbStation(
          cpcbRecords,
          latitude,
          longitude,
        );
        let airData: AirCurrent;

        if (nearest) {
          airData = {
            pm2_5: nearest.pm2_5,
            pm10: nearest.pm10,
            source: "cpcb",
            station: nearest.station,
          };
        } else {
          const airUrl = new URL(
            "https://air-quality-api.open-meteo.com/v1/air-quality",
          );
          airUrl.search = new URLSearchParams({
            latitude: String(latitude),
            longitude: String(longitude),
            current: "pm10,pm2_5",
            timezone: "auto",
          }).toString();
          const airResponse = await fetch(airUrl);
          if (!airResponse.ok) return;
          const airJson = await airResponse.json();
          airData = {
            pm2_5: airJson.current.pm2_5,
            pm10: airJson.current.pm10,
            source: "open-meteo",
          };
        }

        setReadings({ weather: weatherJson.current, air: airData });
      } catch {
        // Preserve the last successful display; this page is intended for unattended screens.
      }
    },
    [],
  );

  useEffect(() => {
    if (coordsRef.current) return;
    navigator.geolocation?.getCurrentPosition(
      ({ coords: c }) => {
        if (coordsRef.current) return;
        const loc = { lat: c.latitude, lon: c.longitude };
        coordsRef.current = loc;
        setCoords(loc);
      },
      () => undefined,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }, []);

  useEffect(() => {
    if (!coords) return;
    const initial = window.setTimeout(
      () => loadReadings(coords.lat, coords.lon),
      0,
    );
    const refresh = window.setInterval(
      () => loadReadings(coords.lat, coords.lon),
      60000,
    );
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(refresh);
    };
  }, [coords, loadReadings]);

  const handleLocationSelect = useCallback(
    (lat: number, lon: number, name: string) => {
      const loc = { lat, lon };
      coordsRef.current = loc;
      setCoords(loc);
      const url = new URL(window.location.href);
      url.searchParams.set("lat", lat.toFixed(4));
      url.searchParams.set("lon", lon.toFixed(4));
      url.searchParams.set("place", name);
      history.replaceState(null, "", url);
      setPlaceName(name);
    },
    [],
  );

  const handleGeolocate = useCallback(() => {
    navigator.geolocation?.getCurrentPosition(
      ({ coords: c }) => {
        const loc = { lat: c.latitude, lon: c.longitude };
        coordsRef.current = loc;
        setCoords(loc);
        const url = new URL(window.location.href);
        url.searchParams.delete("lat");
        url.searchParams.delete("lon");
        url.searchParams.delete("place");
        history.replaceState(null, "", url);
        setPlaceName("");
      },
      () => undefined,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }, []);

  const pmDesc = (label: string) => {
    if (!readings) return "Waiting for local conditions";
    if (readings.air.source === "cpcb")
      return placeName ? `${placeName} · ~2 km` : "Nearest station · ~2 km";
    return `${label === "PM2.5" ? "Fine" : "Coarse"} particulate · ~45 km grid`;
  };

  const wait = "Waiting for local conditions";
  const r = readings;
  const cardMap: Record<CardKey, DisplayCard> = {
    temp: { key: "temp", label: "Temperature", value: r ? Math.round(r.weather.temperature_2m).toString() : "—", unit: "°C", description: "Air at 2m · ~11 km grid", tone: "sun", intensity: r ? clamp01((r.weather.temperature_2m + 10) / 55) : undefined },
    heat: { key: "heat", label: "Heat index", value: r ? Math.round(r.weather.apparent_temperature).toString() : "—", unit: "°C", description: r ? "Feels-like · ~11 km grid" : wait, tone: r ? heatTone(r.weather.apparent_temperature) : "coral", intensity: r ? clamp01((r.weather.apparent_temperature - 20) / 30) : undefined },
    wind_spd: { key: "wind_spd", label: "Wind speed", value: r ? Math.round(r.weather.wind_speed_10m).toString() : "—", unit: "km/h", description: r ? "At 10m · ~11 km grid" : wait, tone: "sky", intensity: r ? clamp01(r.weather.wind_speed_10m / 50) : undefined },
    wind_dir: { key: "wind_dir", label: "Wind direction", value: r ? windDirection(r.weather.wind_direction_10m) : "—", description: r ? `${Math.round(r.weather.wind_direction_10m)}° from north · blowing → ${windDirection(r.weather.wind_direction_10m + 180)} · ~11 km grid` : wait, tone: "mist", intensity: r ? (r.weather.wind_direction_10m % 360) / 360 : undefined },
    humidity: { key: "humidity", label: "Humidity", value: r ? Math.round(r.weather.relative_humidity_2m).toString() : "—", unit: "%", description: r ? "Relative humidity · ~11 km grid" : wait, tone: "humid", intensity: r ? clamp01(r.weather.relative_humidity_2m / 100) : undefined },
    pressure: { key: "pressure", label: "Air pressure", value: r ? Math.round(r.weather.surface_pressure).toString() : "—", unit: "hPa", description: r ? "Surface pressure · ~11 km grid" : wait, tone: "stone", intensity: r ? clamp01((r.weather.surface_pressure - 980) / 60) : undefined },
    noise: { key: "noise", label: "Noise", value: micLevel !== null ? micLevel.toString() : "—", unit: micLevel !== null ? "~dB" : undefined, description: micLevel !== null ? "Device mic · 0 m" : "Microphone access needed", tone: "ink", intensity: micLevel !== null ? clamp01((micLevel - 30) / 70) : undefined },
    pm25: { key: "pm25", label: "PM2.5", value: r ? r.air.pm2_5.toFixed(1) : "—", unit: "µg/m³", description: r ? pmDesc("PM2.5") : wait, tone: r ? aqiTone(r.air.pm2_5) : "mint", intensity: r ? clamp01(r.air.pm2_5 / 120) : undefined },
    pm10: { key: "pm10", label: "PM10", value: r ? r.air.pm10.toFixed(1) : "—", unit: "µg/m³", description: r ? pmDesc("PM10") : wait, tone: r ? aqiTone10(r.air.pm10) : "sage", intensity: r ? clamp01(r.air.pm10 / 250) : undefined },
    light: { key: "light", label: "Light intensity", value: r ? Math.round(r.weather.shortwave_radiation).toString() : "—", unit: "W/m²", description: r ? "Solar radiation · ~11 km grid" : wait, tone: "gold", intensity: r ? clamp01(r.weather.shortwave_radiation / 1000) : undefined },
  };
  const cards = PRESETS[layout].order.filter((k) => !hidden.has(k)).map((k) => cardMap[k]);

  const syncUrl = useCallback((key: string, val: string, fallback: string) => {
    const url = new URL(window.location.href);
    if (val === fallback) url.searchParams.delete(key);
    else url.searchParams.set(key, val);
    history.replaceState(null, "", url);
  }, []);

  const handleLayout = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    withTransition(() => { setLayout(val); syncUrl("layout", val, "default"); });
  }, [syncUrl]);

  const handleGrid = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    withTransition(() => { setGrid(val); syncUrl("grid", val, "auto"); });
  }, [syncUrl]);

  const toggleCard = useCallback((key: CardKey) => {
    withTransition(() => {
      setHidden((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        const url = new URL(window.location.href);
        if (next.size === 0) url.searchParams.delete("hide");
        else url.searchParams.set("hide", [...next].join(","));
        history.replaceState(null, "", url);
        return next;
      });
    });
  }, []);

  const toggleFx = useCallback(() => {
    setFx(!fx);
    syncUrl("fx", fx ? "off" : "on", "on");
  }, [fx, syncUrl]);

  const gridStyle = grid !== "auto" ? { gridTemplateColumns: GRIDS[grid].cols } : undefined;

  return (
    <>
      <nav className="top-bar">
        <h1 className="top-bar-title">Atmosphere Now</h1>
        <div className="nav-controls">
          <select className="layout-select" value={layout} onChange={handleLayout} aria-label="Card layout">
            {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select className="layout-select" value={grid} onChange={handleGrid} aria-label="Grid shape">
            {Object.entries(GRIDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button className={`geo-btn fx-toggle ${fx ? "" : "off"}`} onClick={toggleFx} aria-pressed={fx} title={fx ? "Turn off card animations" : "Turn on card animations"} aria-label="Card animations">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M1 6c2-2 4-2 6 0s4 2 6 0M1 10c2-2 4-2 6 0s4 2 6 0" />
            </svg>
          </button>
          <div className="visibility-toggle" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setShowVisibility(false); }}>
            <button className="geo-btn" onClick={() => setShowVisibility((v) => !v)} title="Show/hide cards" aria-label="Show/hide cards">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                <circle cx="8" cy="8" r="2" /><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
              </svg>
            </button>
            {showVisibility && (
              <ul className="visibility-menu">
                {ALL_KEYS.map((k) => (
                  <li key={k}>
                    <button onClick={() => toggleCard(k)}>
                      <span className={`vis-check ${hidden.has(k) ? "off" : ""}`}>{hidden.has(k) ? "○" : "●"}</span>
                      {cardMap[k].label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <LocationSearch
          onSelect={handleLocationSelect}
          onGeolocate={handleGeolocate}
        />
      </nav>
      <main className="screen-grid" style={gridStyle} aria-label="Current environmental readings">
        {cards.map((card) => (
          <Card card={card} fx={fx} key={card.key} />
        ))}
      </main>
    </>
  );
}
