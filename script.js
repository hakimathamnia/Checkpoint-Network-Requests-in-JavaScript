// Weather App - fetches weather data from the Open-Meteo API (no API key needed)

const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const DEFAULT_CITY = "Algiers";
const STORAGE_KEY = "weather-app:last-search";

// ---------- DOM elements ----------
const form = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const searchBtn = form.querySelector(".search-btn");
const locationBtn = document.getElementById("location-btn");
const statusEl = document.getElementById("status");
const weatherEl = document.getElementById("weather");
const unitButtons = document.querySelectorAll(".unit-btn");
const quickCities = document.querySelectorAll(".chip");
const bgLayers = document.querySelectorAll(".bg-layer");

const ui = {
  city: document.getElementById("city-name"),
  country: document.getElementById("country"),
  localTime: document.getElementById("local-time"),
  temperature: document.getElementById("temperature"),
  tempUnit: document.getElementById("temp-unit"),
  description: document.getElementById("description"),
  icon: document.getElementById("weather-icon"),
  feelsLike: document.getElementById("feels-like"),
  humidity: document.getElementById("humidity"),
  wind: document.getElementById("wind"),
  minMax: document.getElementById("min-max"),
  forecast: document.getElementById("forecast"),
};

// ---------- State ----------
let unit = "celsius";
let lastPlace = null; // { name, country, latitude, longitude }
let currentRequest = null; // AbortController of the request in progress
let currentTheme = null;
let activeLayer = 0; // index of the visible background layer

// ---------- Background photos (Unsplash, credits in README) ----------
// Loaded from the Unsplash CDN, which resizes them to the screen width
const BACKGROUNDS = {
  clear: "photo-1541119638723-c51cbe2262aa",
  cloudy: "photo-1769411972457-e89bb3350ac6",
  fog: "photo-1486707471592-8e7eb7e36f78",
  rain: "photo-1511634829096-045a111727eb",
  snow: "photo-1488164841856-b181b52ceb38",
  storm: "photo-1537210249814-b9a10a161ae4",
  night: "photo-1488866022504-f2584929ca5f",
};

// ---------- Weather codes (WMO) ----------
// https://open-meteo.com/en/docs -> "WMO Weather interpretation codes"
const WEATHER_CODES = {
  0: { label: "Clear sky", icon: "☀️", theme: "clear" },
  1: { label: "Mainly clear", icon: "🌤️", theme: "clear" },
  2: { label: "Partly cloudy", icon: "⛅", theme: "clear" },
  3: { label: "Overcast", icon: "☁️", theme: "cloudy" },
  45: { label: "Fog", icon: "🌫️", theme: "fog" },
  48: { label: "Rime fog", icon: "🌫️", theme: "fog" },
  51: { label: "Light drizzle", icon: "🌦️", theme: "rain" },
  53: { label: "Drizzle", icon: "🌦️", theme: "rain" },
  55: { label: "Dense drizzle", icon: "🌧️", theme: "rain" },
  56: { label: "Freezing drizzle", icon: "🌧️", theme: "rain" },
  57: { label: "Freezing drizzle", icon: "🌧️", theme: "rain" },
  61: { label: "Light rain", icon: "🌦️", theme: "rain" },
  63: { label: "Rain", icon: "🌧️", theme: "rain" },
  65: { label: "Heavy rain", icon: "🌧️", theme: "rain" },
  66: { label: "Freezing rain", icon: "🌧️", theme: "rain" },
  67: { label: "Freezing rain", icon: "🌧️", theme: "rain" },
  71: { label: "Light snow", icon: "🌨️", theme: "snow" },
  73: { label: "Snow", icon: "🌨️", theme: "snow" },
  75: { label: "Heavy snow", icon: "❄️", theme: "snow" },
  77: { label: "Snow grains", icon: "🌨️", theme: "snow" },
  80: { label: "Rain showers", icon: "🌦️", theme: "rain" },
  81: { label: "Rain showers", icon: "🌧️", theme: "rain" },
  82: { label: "Violent rain showers", icon: "⛈️", theme: "storm" },
  85: { label: "Snow showers", icon: "🌨️", theme: "snow" },
  86: { label: "Heavy snow showers", icon: "❄️", theme: "snow" },
  95: { label: "Thunderstorm", icon: "⛈️", theme: "storm" },
  96: { label: "Thunderstorm with hail", icon: "⛈️", theme: "storm" },
  99: { label: "Thunderstorm with hail", icon: "⛈️", theme: "storm" },
};

function getWeatherInfo(code, isDay = true) {
  const info = WEATHER_CODES[code] || { label: "Unknown", icon: "🌡️", theme: "cloudy" };

  if (isDay) return info;

  // At night: no sun in the icons, and the night background for a clear sky
  if (code === 0 || code === 1) return { ...info, icon: "🌙", theme: "night" };
  if (info.icon === "⛅") return { ...info, icon: "☁️", theme: "night" };
  if (info.icon === "🌦️") return { ...info, icon: "🌧️" };
  return info;
}

// ---------- API calls ----------
async function fetchJson(url, signal) {
  const response = await fetch(url, { signal });

  // fetch() does not reject on HTTP errors (404, 500...), so we check it here
  if (!response.ok) {
    throw new Error(`The weather service answered with status ${response.status}`);
  }
  return response.json();
}

// City name -> coordinates
async function findCity(name, signal) {
  const params = new URLSearchParams({ name, count: 1, language: "en", format: "json" });
  const data = await fetchJson(`${GEOCODING_URL}?${params}`, signal);

  if (!data.results || data.results.length === 0) {
    throw new Error(`No city found for "${name}". Check the spelling and try again.`);
  }

  const { name: cityName, country, admin1, latitude, longitude } = data.results[0];
  return { name: cityName, country: country || admin1 || "", latitude, longitude };
}

// Coordinates -> current weather + daily forecast
async function getWeather({ latitude, longitude }, signal) {
  const params = new URLSearchParams({
    latitude,
    longitude,
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min",
    timezone: "auto",
    forecast_days: 6,
    temperature_unit: unit,
    wind_speed_unit: unit === "celsius" ? "kmh" : "mph",
  });

  return fetchJson(`${FORECAST_URL}?${params}`, signal);
}

// ---------- Main flow ----------
async function loadWeather(placeOrCity) {
  // Cancel the previous request if the user searches again quickly
  if (currentRequest) currentRequest.abort();
  currentRequest = new AbortController();
  const { signal } = currentRequest;

  setLoading(true);

  try {
    const place = typeof placeOrCity === "string"
      ? await findCity(placeOrCity, signal)
      : placeOrCity;

    const data = await getWeather(place, signal);

    lastPlace = place;
    saveLastSearch(place);
    renderWeather(place, data);
    setStatus("");
  } catch (error) {
    if (error.name === "AbortError") return; // replaced by a newer request

    const message = error instanceof TypeError
      ? "Unable to reach the weather service. Check your internet connection."
      : error.message;
    setStatus(message, "error");
    console.error(error);
  } finally {
    if (!signal.aborted) setLoading(false);
  }
}

// ---------- Rendering ----------
function renderWeather(place, data) {
  const { current, daily } = data;
  const info = getWeatherInfo(current.weather_code, current.is_day === 1);
  const unitSymbol = unit === "celsius" ? "°C" : "°F";
  const windUnit = unit === "celsius" ? "km/h" : "mph";

  ui.city.textContent = place.name;
  ui.country.textContent = place.country;
  ui.localTime.textContent = formatLocalTime(current.time);
  ui.temperature.textContent = Math.round(current.temperature_2m);
  ui.tempUnit.textContent = unitSymbol;
  ui.description.textContent = info.label;
  ui.icon.textContent = info.icon;
  ui.feelsLike.textContent = `${Math.round(current.apparent_temperature)}°`;
  ui.humidity.textContent = `${current.relative_humidity_2m}%`;
  ui.wind.textContent = `${Math.round(current.wind_speed_10m)} ${windUnit}`;
  ui.minMax.textContent = `${Math.round(daily.temperature_2m_min[0])}° / ${Math.round(daily.temperature_2m_max[0])}°`;

  renderForecast(daily);
  setTheme(info.theme);

  document.title = `${Math.round(current.temperature_2m)}${unitSymbol} ${place.name} | Weather App`;
  weatherEl.classList.remove("hidden");
}

function renderForecast(daily) {
  // Index 0 is today, so the next 5 days start at index 1
  const items = daily.time.slice(1, 6).map((date, i) => {
    const index = i + 1;
    const info = getWeatherInfo(daily.weather_code[index]);

    const li = document.createElement("li");
    li.className = "forecast-day";
    li.innerHTML = `
      <span class="forecast-date">${formatDay(date)}</span>
      <span class="forecast-icon" title="${info.label}">${info.icon}</span>
      <span class="forecast-temps">
        ${Math.round(daily.temperature_2m_max[index])}°<span class="forecast-min">${Math.round(daily.temperature_2m_min[index])}°</span>
      </span>
    `;
    return li;
  });

  ui.forecast.replaceChildren(...items);
}

function setTheme(theme) {
  if (theme === currentTheme) return;
  currentTheme = theme;

  // The gradient stays as a fallback while the photo loads (or if it fails)
  document.body.className = `theme-${theme}`;
  setBackground(theme);
}

function getBackgroundUrl(theme) {
  const width = window.innerWidth <= 768 ? 1080 : 1920;
  return `https://images.unsplash.com/${BACKGROUNDS[theme]}?auto=format&fit=crop&w=${width}&q=75`;
}

// Two layers are used to cross-fade from the old photo to the new one
function setBackground(theme) {
  const url = getBackgroundUrl(theme);
  const img = new Image();

  img.onload = () => {
    if (theme !== currentTheme) return; // the theme changed while loading

    const next = bgLayers[1 - activeLayer];
    next.style.backgroundImage = `url("${url}")`;
    next.classList.add("visible");
    bgLayers[activeLayer].classList.remove("visible");
    activeLayer = 1 - activeLayer;
  };
  img.onerror = () => {
    // Hide the photos and keep the gradient of the theme
    bgLayers.forEach((layer) => layer.classList.remove("visible"));
  };

  img.src = url;
}

function setStatus(message, type = "") {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`.trim();
}

function setLoading(isLoading) {
  searchBtn.disabled = isLoading;
  locationBtn.disabled = isLoading;
  if (isLoading) setStatus("Loading weather data", "loading");
}

// ---------- Helpers ----------
// The API returns the local time of the city ("2026-12-10T14:15"), already in its timezone
function formatLocalTime(isoTime) {
  const date = new Date(isoTime);
  return date.toLocaleString("en-GB", {
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDay(isoDate) {
  // "T00:00" avoids a shift of one day caused by UTC parsing
  return new Date(`${isoDate}T00:00`).toLocaleDateString("en-GB", { weekday: "short" });
}

function saveLastSearch(place) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(place));
  } catch {
    // localStorage can be disabled (private mode): the app still works
  }
}

function getLastSearch() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

// ---------- Events ----------
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const city = cityInput.value.trim();

  if (city.length < 2) {
    setStatus("Please type at least 2 characters.", "error");
    return;
  }
  loadWeather(city);
});

quickCities.forEach((chip) => {
  chip.addEventListener("click", () => {
    cityInput.value = chip.dataset.city;
    loadWeather(chip.dataset.city);
  });
});

unitButtons.forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.unit === unit) return;

    unit = button.dataset.unit;
    unitButtons.forEach((b) => {
      const isActive = b === button;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-pressed", isActive);
    });

    if (lastPlace) loadWeather(lastPlace);
  });
});

locationBtn.addEventListener("click", () => {
  if (!("geolocation" in navigator)) {
    setStatus("Geolocation is not supported by your browser.", "error");
    return;
  }

  setStatus("Getting your location", "loading");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      cityInput.value = "";
      loadWeather({
        name: "My location",
        country: `${coords.latitude.toFixed(2)}, ${coords.longitude.toFixed(2)}`,
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
    },
    () => setStatus("Location access was denied. Search a city instead.", "error"),
    { timeout: 10000 }
  );
});

// ---------- Start ----------
loadWeather(getLastSearch() || DEFAULT_CITY);
