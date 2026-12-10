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
// When a country code is given (city picked in the suggestions), the city
// of that country is chosen, e.g. Paris in France and not Paris in Texas.
async function findCity(name, signal, countryCode) {
  const params = new URLSearchParams({
    name,
    count: countryCode ? 10 : 1,
    language: "en",
    format: "json",
  });
  const data = await fetchJson(`${GEOCODING_URL}?${params}`, signal);

  if (!data.results || data.results.length === 0) {
    throw new Error(`No city found for "${name}". Check the spelling and try again.`);
  }

  const match = data.results.find((r) => r.country_code === countryCode) || data.results[0];
  const { name: cityName, country, admin1, latitude, longitude } = match;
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
    let place = placeOrCity;
    if (typeof placeOrCity === "string") {
      place = await findCity(placeOrCity, signal);
    } else if (placeOrCity.latitude === undefined) {
      // Suggestion from the local list: name and country only
      place = await findCity(placeOrCity.name, signal, placeOrCity.countryCode);
    }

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

// ---------- City suggestions (autocomplete) ----------
// The geocoding API returns nothing for a single letter, so the first letter
// is matched against this list of large cities ("Name|country code").
// From 2 letters, the API is used to search every city in the world.
const POPULAR_CITIES = [
  "Algiers|DZ", "Annaba|DZ", "Amsterdam|NL", "Athens|GR", "Abu Dhabi|AE", "Accra|GH",
  "Addis Ababa|ET", "Ankara|TR", "Auckland|NZ", "Atlanta|US",
  "Batna|DZ", "Béjaïa|DZ", "Biskra|DZ", "Blida|DZ", "Barcelona|ES", "Berlin|DE",
  "Beijing|CN", "Bangkok|TH", "Brussels|BE", "Buenos Aires|AR", "Budapest|HU", "Beirut|LB",
  "Constantine|DZ", "Cairo|EG", "Casablanca|MA", "Cape Town|ZA", "Chicago|US", "Copenhagen|DK",
  "Djelfa|DZ", "Dubai|AE", "Dublin|IE", "Dakar|SN", "Delhi|IN", "Doha|QA", "Dallas|US",
  "El Oued|DZ", "Edinburgh|GB", "Essen|DE",
  "Frankfurt|DE", "Florence|IT", "Fez|MA",
  "Ghardaïa|DZ", "Geneva|CH", "Glasgow|GB", "Guangzhou|CN",
  "Hamburg|DE", "Helsinki|FI", "Hong Kong|HK", "Houston|US", "Havana|CU", "Hanoi|VN",
  "Istanbul|TR", "Islamabad|PK",
  "Jijel|DZ", "Jakarta|ID", "Jeddah|SA", "Johannesburg|ZA",
  "Kyiv|UA", "Kuala Lumpur|MY", "Kinshasa|CD", "Karachi|PK", "Khartoum|SD",
  "London|GB", "Lisbon|PT", "Los Angeles|US", "Lyon|FR", "Lagos|NG", "Lima|PE",
  "Mostaganem|DZ", "Madrid|ES", "Marseille|FR", "Milan|IT", "Moscow|RU", "Montreal|CA",
  "Mumbai|IN", "Munich|DE", "Marrakesh|MA", "Mexico City|MX", "Melbourne|AU", "Miami|US",
  "New York|US", "Nairobi|KE", "Naples|IT", "Nice|FR", "Nouakchott|MR",
  "Oran|DZ", "Ouargla|DZ", "Oslo|NO", "Osaka|JP", "Ottawa|CA",
  "Paris|FR", "Prague|CZ", "Porto|PT", "Philadelphia|US",
  "Quebec|CA", "Quito|EC",
  "Rome|IT", "Rabat|MA", "Riyadh|SA", "Rio de Janeiro|BR", "Rotterdam|NL",
  "Sétif|DZ", "Skikda|DZ", "Sydney|AU", "Seoul|KR", "Singapore|SG", "Stockholm|SE",
  "Shanghai|CN", "São Paulo|BR", "San Francisco|US", "Seville|ES", "Sfax|TN",
  "Tlemcen|DZ", "Tizi Ouzou|DZ", "Tamanrasset|DZ", "Tokyo|JP", "Tunis|TN", "Toronto|CA",
  "Tripoli|LY", "Tehran|IR", "Tangier|MA", "Toulouse|FR",
  "Utrecht|NL",
  "Vienna|AT", "Venice|IT", "Vancouver|CA", "Valencia|ES",
  "Warsaw|PL", "Washington|US", "Wellington|NZ",
  "Xi'an|CN",
  "Yaoundé|CM",
  "Zurich|CH", "Zagreb|HR",
];

const MAX_SUGGESTIONS = 8;
const SUGGEST_DELAY = 200; // ms to wait after the last key before calling the API

const suggestionsEl = document.getElementById("suggestions");
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

const LOCAL_CITIES = POPULAR_CITIES.map((entry) => {
  const [name, countryCode] = entry.split("|");
  return { name, countryCode, country: regionNames.of(countryCode), region: "" };
}).sort((a, b) => a.name.localeCompare(b.name));

const suggestionCache = new Map(); // query -> results, avoids calling the API twice
let suggestions = [];
let activeIndex = -1;
let suggestTimer = null;
let suggestRequest = null;

// "Sétif" -> "setif", so that typing without accents still matches
function normalize(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function getLocalSuggestions(query) {
  const q = normalize(query);
  return LOCAL_CITIES.filter((city) => normalize(city.name).startsWith(q));
}

async function getApiSuggestions(query, signal) {
  const key = normalize(query);
  if (suggestionCache.has(key)) return suggestionCache.get(key);

  const params = new URLSearchParams({ name: query, count: 20, language: "en", format: "json" });
  const data = await fetchJson(`${GEOCODING_URL}?${params}`, signal);

  // The API also returns approximate matches: only keep names starting with the query
  const results = (data.results || [])
    .filter((r) => normalize(r.name).startsWith(key))
    .map((r) => ({
      name: r.name,
      region: r.admin1 || "",
      country: r.country || "",
      countryCode: r.country_code || "",
      latitude: r.latitude,
      longitude: r.longitude,
    }));

  suggestionCache.set(key, results);
  return results;
}

// API results first, then the local cities that are not already in the list
function mergeSuggestions(fromApi, local) {
  const seen = new Set();
  return [...fromApi, ...local]
    .filter((city) => {
      const id = `${normalize(city.name)}|${city.countryCode}|${normalize(city.region)}`;
      const localId = `${normalize(city.name)}|${city.countryCode}`;
      if (seen.has(id) || (!city.region && seen.has(localId))) return false;
      seen.add(id);
      seen.add(localId);
      return true;
    })
    .slice(0, MAX_SUGGESTIONS);
}

function onCityInput() {
  const query = cityInput.value.trim();

  clearTimeout(suggestTimer);
  if (suggestRequest) suggestRequest.abort();

  if (!query) {
    closeSuggestions();
    return;
  }

  // Instant answer from the local list, then the API refines it
  renderSuggestions(getLocalSuggestions(query).slice(0, MAX_SUGGESTIONS), query);

  if (query.length >= 2) {
    suggestTimer = setTimeout(() => fetchSuggestions(query), SUGGEST_DELAY);
  }
}

async function fetchSuggestions(query) {
  suggestRequest = new AbortController();

  try {
    const fromApi = await getApiSuggestions(query, suggestRequest.signal);

    // The user may have typed more letters while waiting for the answer
    if (cityInput.value.trim() !== query) return;
    renderSuggestions(mergeSuggestions(fromApi, getLocalSuggestions(query)), query);
  } catch (error) {
    // AbortError: replaced by a newer search. Other errors: keep the local suggestions
    if (error.name !== "AbortError") console.warn("Suggestions unavailable:", error.message);
  }
}

function renderSuggestions(list, query) {
  suggestions = list;
  activeIndex = -1;
  cityInput.removeAttribute("aria-activedescendant");

  if (list.length === 0) {
    if (query.length < 3) {
      closeSuggestions();
      return;
    }
    const empty = document.createElement("li");
    empty.className = "suggestion-empty";
    empty.textContent = "No matching city";
    suggestionsEl.replaceChildren(empty);
    openSuggestions();
    return;
  }

  const items = list.map((city, index) => {
    const li = document.createElement("li");
    li.className = "suggestion";
    li.id = `suggestion-${index}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    li.setAttribute("aria-label", [city.name, city.region, city.country].filter(Boolean).join(", "));

    const flag = document.createElement("img");
    flag.className = "suggestion-flag";
    flag.src = `https://flagcdn.com/w40/${city.countryCode.toLowerCase()}.png`;
    flag.alt = "";
    flag.width = 20;
    flag.height = 15;
    flag.loading = "lazy";
    flag.onerror = () => flag.remove();

    // The letters already typed are shown in bold
    const name = document.createElement("span");
    name.className = "suggestion-name";
    const typed = document.createElement("strong");
    typed.textContent = city.name.slice(0, query.length);
    name.append(typed, city.name.slice(query.length));

    const meta = document.createElement("span");
    meta.className = "suggestion-meta";
    meta.textContent = [city.region, city.country].filter(Boolean).join(", ");

    const text = document.createElement("span");
    text.className = "suggestion-text";
    text.append(name, meta);

    li.append(flag, text);

    // mousedown instead of click: it runs before the input loses the focus
    li.addEventListener("mousedown", (event) => {
      event.preventDefault();
      selectSuggestion(index);
    });
    li.addEventListener("mousemove", () => setActive(index));
    return li;
  });

  suggestionsEl.replaceChildren(...items);
  openSuggestions();
}

function setActive(index) {
  const items = suggestionsEl.querySelectorAll(".suggestion");
  if (items.length === 0) return;

  activeIndex = (index + items.length) % items.length; // loops from last to first
  items.forEach((item, i) => {
    const isActive = i === activeIndex;
    item.classList.toggle("active", isActive);
    item.setAttribute("aria-selected", isActive);
  });

  items[activeIndex].scrollIntoView({ block: "nearest" });
  cityInput.setAttribute("aria-activedescendant", items[activeIndex].id);
}

function selectSuggestion(index) {
  const city = suggestions[index];
  if (!city) return;

  cityInput.value = city.name;
  closeSuggestions();

  // API suggestions already have coordinates: no need to search the city again
  loadWeather(
    city.latitude !== undefined
      ? { name: city.name, country: city.country, latitude: city.latitude, longitude: city.longitude }
      : { name: city.name, countryCode: city.countryCode }
  );
}

function openSuggestions() {
  suggestionsEl.classList.remove("hidden");
  cityInput.setAttribute("aria-expanded", "true");
}

function closeSuggestions() {
  clearTimeout(suggestTimer);
  suggestionsEl.classList.add("hidden");
  cityInput.setAttribute("aria-expanded", "false");
  cityInput.removeAttribute("aria-activedescendant");
  activeIndex = -1;
}

function isSuggestionsOpen() {
  return !suggestionsEl.classList.contains("hidden");
}

cityInput.addEventListener("input", onCityInput);

cityInput.addEventListener("focus", () => {
  if (cityInput.value.trim()) onCityInput();
});

cityInput.addEventListener("blur", closeSuggestions);

cityInput.addEventListener("keydown", (event) => {
  if (!isSuggestionsOpen()) {
    if (event.key === "ArrowDown" && cityInput.value.trim()) onCityInput();
    return;
  }

  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      setActive(activeIndex + 1);
      break;
    case "ArrowUp":
      event.preventDefault();
      setActive(activeIndex - 1);
      break;
    case "Enter":
      if (activeIndex >= 0) {
        event.preventDefault();
        selectSuggestion(activeIndex);
      }
      break;
    case "Escape":
      closeSuggestions();
      break;
  }
});

// ---------- Events ----------
form.addEventListener("submit", (event) => {
  event.preventDefault();
  closeSuggestions();
  const city = cityInput.value.trim();

  if (city.length < 2) {
    setStatus("Please type at least 2 characters.", "error");
    return;
  }
  loadWeather(city);
});

quickCities.forEach((chip) => {
  chip.addEventListener("click", () => {
    closeSuggestions();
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
