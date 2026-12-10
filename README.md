# Weather App

A responsive weather app built with HTML, CSS and vanilla JavaScript. Search any city to see the current weather and the forecast for the next 5 days.

**Live demo:** https://hakimathamnia.github.io/Checkpoint-Network-Requests-in-JavaScript/

GOMYCODE checkpoint: System Design, Network Requests in JavaScript.

## Features

- Search by city name with live suggestions from the first letter, or one click on a quick city
- Current weather: temperature, description, feels like, humidity, wind, min/max of the day, local time of the city
- 5-day forecast
- Weather of your current position (browser geolocation)
- °C / °F switch
- Background photo that changes with the weather (clear, cloudy, fog, rain, snow, storm, night), with a cross-fade between two photos
- Loading indicator and clear error messages (unknown city, no connection, API error)
- The last searched city is remembered with `localStorage`
- Responsive layout (media queries for small screens)

## API

The app uses [Open-Meteo](https://open-meteo.com/), a free weather API that does **not require an API key**. Since the code is in a public repository and runs in the browser, any key would be visible to everyone; with Open-Meteo there is no secret to protect.

Two endpoints are called with `fetch()`:

1. **Geocoding**: converts the city name into coordinates
   `https://geocoding-api.open-meteo.com/v1/search?name=Algiers&count=1`
2. **Forecast**: returns the current weather and the daily forecast for those coordinates
   `https://api.open-meteo.com/v1/forecast?latitude=36.73&longitude=3.08&current=...&daily=...`

The API returns a numeric weather code (WMO standard). `script.js` maps each code to a label, an icon and a background theme.

## How the requests are handled

- `async/await` with `try/catch` around every call
- `response.ok` is checked, because `fetch()` only rejects on network errors, not on HTTP errors like 404 or 500
- A `TypeError` from `fetch()` means the network is unreachable: a specific message is shown
- An `AbortController` cancels the previous request when the user searches again before it ends, so an old answer can never replace a newer one
- Search and location buttons are disabled while a request is running
- User data (city names) is inserted with `textContent`, never with `innerHTML`

## City suggestions

Suggestions appear as soon as the first letter is typed and are filtered with every new letter. Only cities whose name **starts** with the typed letters are shown.

- The geocoding API returns nothing for a single letter, so the first letter is matched against a built-in list of about 130 large cities (including the main Algerian cities)
- From 2 letters, the [Open-Meteo geocoding API](https://open-meteo.com/en/docs/geocoding-api) searches every city in the world; the local list gives an instant answer while the API responds
- The API is only called 200 ms after the last key (debounce), the previous request is cancelled with an `AbortController`, and every answer is cached in a `Map`
- Accents are ignored: typing `setif` finds Sétif
- Each suggestion shows the flag, the region and the country, so cities with the same name can be told apart (Paris, France and Paris, Texas)
- Keyboard: arrows to move, Enter to choose, Escape to close; mouse and touch also work
- Accessible combobox pattern (`role="combobox"`, `role="listbox"`, `aria-activedescendant`)

Flags come from [flagcdn.com](https://flagcdn.com).

## Background photos

Each weather code is mapped to a theme, and each theme has its own photo. The photos are loaded from the Unsplash CDN, which serves them at the size of the screen (1080 px wide on mobile, 1920 px on desktop).

- The new photo is preloaded with `new Image()` and only shown once it is fully loaded, then two layers cross-fade so there is no blank flash
- A dark overlay keeps the text readable on light photos (snow, clear sky)
- If a photo cannot be loaded, the gradient of the theme stays as a fallback

| Theme | Weather | Photo |
|-------|---------|-------|
| clear | clear sky, mainly clear, partly cloudy | [mosi knife](https://unsplash.com/photos/-PVgDgKXgZA) |
| cloudy | overcast | [engin akyurt](https://unsplash.com/photos/jYjuUXgi2NU) |
| fog | fog | [Inggrid Koe](https://unsplash.com/photos/kbKEuU-YEIw) |
| rain | drizzle, rain, showers | [C. G.](https://unsplash.com/photos/JgDUVGAXsso) |
| snow | snow, snow showers | [Nils Rasmusson](https://unsplash.com/photos/NXNU0vvMwXo) |
| storm | thunderstorm, violent showers | [Felix Mittermeier](https://unsplash.com/photos/L4-16dmZ-1c) |
| night | clear or partly cloudy at night | [Nathan Anderson](https://unsplash.com/photos/L95xDkSSuWw) |

Photos used under the [Unsplash License](https://unsplash.com/license).

## Run locally

No installation or build step:

```bash
git clone https://github.com/hakimathamnia/Checkpoint-Network-Requests-in-JavaScript.git
cd Checkpoint-Network-Requests-in-JavaScript
```

Then open `index.html` in a browser. Geolocation only works on `https` or `localhost`; to use it locally, start a small server, for example with the VS Code Live Server extension or:

```bash
npx serve .
```

## Project structure

```
index.html    page structure
styles.css    styles, weather themes, background layers, media queries
script.js     API calls, data parsing and DOM updates
```

## Author

Hakim Athamnia, [github.com/hakimathamnia](https://github.com/hakimathamnia)
