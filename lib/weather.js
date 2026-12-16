// Weather from Open-Meteo (free, no key). Location comes from WEATHER_LAT/WEATHER_LON
// in .env if set, otherwise an approximate lookup of your IP address via ipapi.co.

let cachedLocation = null;

async function getLocation() {
  if (process.env.WEATHER_LAT && process.env.WEATHER_LON) {
    return {
      lat: Number(process.env.WEATHER_LAT),
      lon: Number(process.env.WEATHER_LON),
      name: process.env.WEATHER_PLACE || "your location",
      country: process.env.WEATHER_COUNTRY || "US",
      pinned: true,
    };
  }
  if (cachedLocation && Date.now() - cachedLocation.at < 6 * 3600000) return cachedLocation;
  const res = await fetch("https://ipapi.co/json/", { headers: { "User-Agent": "jarvis-voice-assistant" } });
  if (!res.ok) throw new Error(`location lookup failed (${res.status})`);
  const d = await res.json();
  if (d.error || d.latitude == null) throw new Error(d.reason || "location lookup failed");
  cachedLocation = { lat: d.latitude, lon: d.longitude, name: [d.city, d.region].filter(Boolean).join(", "), country: d.country_code, at: Date.now() };
  return cachedLocation;
}

// WMO weather codes used by Open-Meteo.
const CODES = {
  0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers",
  82: "violent showers", 85: "snow showers", 86: "heavy snow showers", 95: "thunderstorms", 96: "thunderstorms with hail", 99: "thunderstorms with hail",
};

export const tools = [
  {
    name: "get_weather",
    description: "Current conditions, a daily forecast (up to 7 days: high, low, chance of precipitation) and any active National Weather Service alerts for the saved location. Today and tomorrow are labelled. No hourly forecast.",
    input_schema: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 7, description: "Forecast days, default 1." } },
      additionalProperties: false,
    },
  },
];

// Raw forecast, also used by the watchtower for severe-weather alerts.
export async function forecast(days = 1) {
  const loc = await getLocation();
  const us = ["US", "LR", "MM"].includes(loc.country);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: loc.lat,
    longitude: loc.lon,
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,wind_speed_10m_max",
    temperature_unit: us ? "fahrenheit" : "celsius",
    wind_speed_unit: us ? "mph" : "kmh",
    timezone: "auto",
    forecast_days: days,
  });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`forecast failed (${res.status})`);
  return { loc, us, daily: (await res.json()).daily, describe: (code) => CODES[code] ?? "unknown" };
}

export async function run(name, input = {}) {
  if (name !== "get_weather") return { result: `Error: unknown tool "${name}".`, isError: true };
  try {
    const loc = await getLocation();
    const us = ["US", "LR", "MM"].includes(loc.country);
    const days = Math.min(7, Math.max(1, Number(input.days) || 1));
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: loc.lat,
      longitude: loc.lon,
      current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
      daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
      temperature_unit: us ? "fahrenheit" : "celsius",
      wind_speed_unit: us ? "mph" : "kmh",
      timezone: "auto",
      forecast_days: days,
    });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`forecast failed (${res.status})`);
    const w = await res.json();
    const t = us ? "°F" : "°C";
    const c = w.current;
    const lines = [
      loc.pinned ? `Location: ${loc.name}` : `Location (approximate, from IP): ${loc.name}`,
      `Now: ${Math.round(c.temperature_2m)}${t}, feels like ${Math.round(c.apparent_temperature)}${t}, ${CODES[c.weather_code] ?? "unknown"}, wind ${Math.round(c.wind_speed_10m)} ${us ? "mph" : "km/h"}`,
    ];
    w.daily.time.forEach((day, i) => {
      const label = i === 0 ? `Today (${day})` : i === 1 ? `Tomorrow (${day})` : day;
      lines.push(
        `${label}: ${CODES[w.daily.weather_code[i]] ?? "unknown"}, high ${Math.round(w.daily.temperature_2m_max[i])}${t}, low ${Math.round(w.daily.temperature_2m_min[i])}${t}, ${w.daily.precipitation_probability_max[i] ?? 0}% chance of precipitation`,
      );
    });
    // Official warnings, if any (a failure here shouldn't hide the forecast).
    const alerts = await activeAlerts().catch(() => []);
    for (const a of alerts) lines.push(`National Weather Service ${a.severity.toLowerCase()} alert: ${a.headline}${a.instruction ? `. ${a.instruction}` : ""}`);
    return { result: lines.join("\n") };
  } catch (err) {
    return { result: `Error: weather unavailable (${err.message}).`, isError: true };
  }
}

// Official National Weather Service alerts for the saved location (US only, free, no key).
// Used by get_weather and by the watchtower.
export async function activeAlerts() {
  const loc = await getLocation();
  if (loc.country !== "US") return [];
  const url = `https://api.weather.gov/alerts/active?point=${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`;
  const res = await fetch(url, { headers: { "User-Agent": "Jarvis personal assistant (local)", Accept: "application/geo+json" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`weather.gov alerts failed (${res.status})`);
  return ((await res.json()).features ?? []).map(({ properties: p }) => ({
    id: p.id,
    event: p.event,
    severity: p.severity, // Extreme, Severe, Moderate, Minor, Unknown
    headline: p.headline,
    ends: p.ends || p.expires,
    instruction: (p.instruction || "").replace(/\s+/g, " ").slice(0, 300),
  }));
}
