/* Vienna in Figures – 3D population density map (deck.gl + MapLibre). */
(() => {
  "use strict";

  // A light basemap in both views: "white = nobody lives here" only reads
  // correctly when white is also the colour of the empty map around it.
  const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
  const CAMERA = {
    "3d": { pitch: 52, bearing: -18 },
    "2d": { pitch: 0, bearing: 0 },
  };

  // Single-hue sequential red, white → dark red. White is reserved for zero
  // residents; the ten red classes split the populated areas into deciles.
  const ZERO_COLOR = "#ffffff";
  const REDS = ["#fff0eb", "#fed9cc", "#fcbba1", "#fc9e80", "#fb7d5d",
                "#f6553c", "#e32f27", "#c3161b", "#9e0d14", "#67000d"];

  const LEVELS = {
    bezirke: { file: "data/bezirke.json", label: "Bezirk", height: 3000 },
    zaehlbezirke: { file: "data/zaehlbezirke.json", label: "Zählbezirk", height: 3000 },
    zaehlsprengel: { file: "data/zaehlsprengel.json", label: "Zählsprengel", height: 3000 },
    raster: { file: "data/raster100m.json", label: "100-m-Rasterzelle", height: 2200 },
  };
  const VIENNA_AREA_KM2 = 414.87;

  const fmt = new Intl.NumberFormat("de-AT");
  const fmt1 = new Intl.NumberFormat("de-AT", { maximumFractionDigits: 2 });
  const pct = new Intl.NumberFormat("de-AT", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });

  const state = { level: "zaehlbezirke", view: "3d", yearIdx: 0, playing: null, hover: null };
  const cache = {};
  let bezirke = null;

  // ---------------------------------------------------------------- data
  async function loadLevel(level) {
    if (cache[level]) return cache[level];
    const raw = await (await fetch(LEVELS[level].file)).json();
    let items, years;
    if (level === "raster") {
      years = raw.years;
      items = raw.cells.map(([lon, lat, ...pop], i) => ({
        id: i, name: `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° O`, position: [lon, lat],
        area: 0.01, pop, density: pop.map((n) => n * 100),
      }));
    } else {
      years = raw.years;
      items = raw.features.map((f) => {
        const p = f.properties;
        return {
          id: p.id, name: p.name, bezirk: p.bezirk, geometry: f.geometry,
          area: p.area_km2, pop: p.pop, density: p.pop.map((n) => (p.area_km2 > 0 ? n / p.area_km2 : 0)),
        };
      });
    }
    // Fixed colour/height domain across all years so the timeline is comparable.
    const all = items.flatMap((d) => d.density).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => all[Math.min(all.length - 1, Math.floor(all.length * p))] || 1;
    const vmax = niceRound(q(0.99), Math.ceil);
    // class breaks at the deciles of all populated areas over all years
    const breaks = [...new Set(Array.from({ length: REDS.length - 1 }, (_, i) => niceRound(q((i + 1) / REDS.length))))];
    return (cache[level] = { items, years, vmax, breaks, dates: raw.dates });
  }

  // round to two significant digits so legend labels stay short
  function niceRound(v, fn = Math.round) {
    const mag = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
    return fn(v / mag) * mag;
  }

  // --------------------------------------------------------------- color
  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const REDS_RGB = REDS.map(hexToRgb);
  const ZERO_RGB = hexToRgb(ZERO_COLOR);
  function classOf(v, breaks) {
    let i = 0;
    while (i < breaks.length && v >= breaks[i]) i++;
    // fewer breaks than colours (ties): spread classes over the whole ramp
    return Math.round((i * (REDS.length - 1)) / breaks.length);
  }
  const colorFor = (v, breaks) => (v > 0 ? REDS_RGB[classOf(v, breaks)] : ZERO_RGB);

  // ----------------------------------------------------------------- map
  const map = new maplibregl.Map({
    container: "map",
    style: STYLE,
    center: [16.3725, 48.2085],
    zoom: 10.6,
    ...CAMERA["3d"],
    maxPitch: 75,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");

  const overlay = new deck.MapboxOverlay({ interleaved: false, layers: [] });
  map.addControl(overlay);

  function buildLayers(d) {
    const is3d = state.view === "3d";
    const yi = Math.min(state.yearIdx, d.years.length - 1);
    const H = LEVELS[state.level].height;
    const fill = (it) => [...colorFor(it.density[yi], d.breaks), 240];
    const triggers = { getFillColor: [yi], getElevation: [yi] };
    const transitions = { getElevation: 500, getFillColor: 500 };
    const hl = [20, 110, 210, 230]; // blue: stands apart from every red class

    const layers = [];
    if (state.level === "raster") {
      layers.push(new deck.ColumnLayer({
        // a new id per view: changing `extruded` in place wipes the colour
        // attribute during the transition (map turns white), a fresh layer does not
        id: `raster-${state.view}`,
        data: d.items,
        diskResolution: 4,
        angle: 45,
        radius: 50 * Math.SQRT2,
        coverage: 0.86,
        extruded: is3d,
        // high ambient light keeps the side faces close to the class colour
        material: { ambient: 0.75, diffuse: 0.35, shininess: 8, specularColor: [30, 30, 30] },
        getPosition: (it) => it.position,
        getElevation: (it) => it.density[yi],
        elevationScale: H / d.vmax,
        getFillColor: fill,
        pickable: true,
        autoHighlight: true,
        highlightColor: hl,
        updateTriggers: triggers,
        transitions,
      }));
    } else {
      layers.push(new deck.GeoJsonLayer({
        id: `${state.level}-${state.view}`,
        data: d.items.map((it) => ({ type: "Feature", geometry: it.geometry, properties: it })),
        extruded: is3d,
        wireframe: false,
        filled: true,
        stroked: !is3d,
        getLineColor: [120, 120, 120, 90],
        lineWidthMinPixels: 0.5,
        getElevation: (f) => f.properties.density[yi],
        elevationScale: H / d.vmax,
        getFillColor: (f) => fill(f.properties),
        pickable: true,
        autoHighlight: true,
        highlightColor: hl,
        updateTriggers: { getFillColor: triggers.getFillColor, getElevation: triggers.getElevation },
        transitions,
        material: { ambient: 0.55, diffuse: 0.55, shininess: 16, specularColor: [40, 40, 40] },
      }));
    }
    if (bezirke) {
      layers.push(new deck.GeoJsonLayer({
        id: "bezirke",
        data: bezirke,
        filled: false,
        stroked: true,
        getLineColor: [60, 60, 60, 150],
        lineWidthMinPixels: 1.2,
      }));
    }
    return layers;
  }

  // ------------------------------------------------------------------ UI
  const $ = (s) => document.querySelector(s);
  const slider = $("#year"), yearLabel = $("#year-label"), yearNote = $("#year-note");

  async function render() {
    const d = await loadLevel(state.level);
    state.yearIdx = Math.min(state.yearIdx, d.years.length - 1);
    overlay.setProps({ layers: buildLayers(d) });
    renderTimeline(d);
    renderLegend(d);
    renderStats(d);
    renderTable(d);
  }

  function renderTimeline(d) {
    const single = d.years.length < 2;
    // a single year sits at the right end, like "latest" on the multi-year scale
    slider.max = single ? 1 : d.years.length - 1;
    slider.value = single ? 1 : state.yearIdx;
    yearLabel.textContent = d.years[state.yearIdx];
    $("#timeline").classList.toggle("disabled", single);
    yearNote.textContent = yearsNote(d);
  }

  function yearsNote(d) {
    const ys = d.years;
    if (ys.length < 2) return "Nur ein Stichtag verfügbar.";
    // first index from which every following year is present
    let k = ys.length - 1;
    while (k > 0 && ys[k] - ys[k - 1] === 1) k--;
    // census dates (not 1 January) still belong to the irregular part
    if (d.dates) while (k < ys.length && !d.dates[k].endsWith("-01-01")) k++;
    if (k === 0) return `${ys[0]}–${ys.at(-1)}, jährlich`;
    if (ys.length <= 8) return `Verfügbar: ${ys.join(" · ")}`; // uneven gaps named outright
    return `${ys[0]}–${ys[k - 1]} Volkszählungen, ab ${ys[k]} jährlich`;
  }

  // "Volkszählung 7.3.1923" for census dates, plain year for 1 January
  function refLabel(d, yi) {
    const date = d.dates && d.dates[yi];
    if (!date || date.endsWith("-01-01")) return `${d.years[yi]}`;
    const [y, m, day] = date.split("-").map(Number);
    return `Volkszählung ${day}.${m}.${y}`;
  }

  function renderLegend(d) {
    const swatch = (rgb) => `<i style="background:rgb(${rgb.join(",")})"></i>`;
    const rows = [`<li>${swatch(ZERO_RGB)}keine Einwohner</li>`];
    // a class may be skipped when breaks tie, so list the classes actually used
    const bounds = [0, ...d.breaks, Infinity];
    for (let i = 0; i < bounds.length - 1; i++) {
      const lo = bounds[i], hi = bounds[i + 1];
      const label = hi === Infinity ? `ab ${fmt.format(lo)}` : lo === 0 ? `unter ${fmt.format(hi)}` : `${fmt.format(lo)} – ${fmt.format(hi)}`;
      rows.push(`<li>${swatch(REDS_RGB[classOf(lo === 0 ? 1e-9 : lo, d.breaks)])}${label}</li>`);
    }
    $("#legend-list").innerHTML = rows.join("");
  }

  function renderStats(d) {
    const yi = state.yearIdx;
    const total = d.items.reduce((s, it) => s + it.pop[yi], 0);
    const top = d.items.reduce((a, b) => (b.density[yi] > a.density[yi] ? b : a));
    let change = "–";
    if (d.years.length > 1 && yi > 0) {
      const base = d.items.reduce((s, it) => s + it.pop[0], 0);
      change = pct.format(total / base - 1);
    }
    const tiles = [
      [fmt.format(total), `Einwohner ${d.years[yi]}`],
      [fmt.format(Math.round(total / VIENNA_AREA_KM2)), "Ø Einw./km² (Wien)"],
      [change, d.years.length > 1 ? `seit ${d.years[0]}` : "Veränderung"],
      [fmt.format(Math.round(top.density[yi])), "höchste Dichte"],
    ];
    $("#stats").innerHTML = tiles.map(([b, s]) => `<div class="tile"><b>${b}</b><span>${s}</span></div>`).join("");
  }

  function renderTable(d) {
    const yi = state.yearIdx;
    const rows = [...d.items].sort((a, b) => b.density[yi] - a.density[yi]).slice(0, 15);
    $("#table thead").innerHTML = `<tr><th>${LEVELS[state.level].label}</th><th>Einw.</th><th>Einw./km²</th></tr>`;
    $("#table tbody").innerHTML = rows.map((it) =>
      `<tr><td>${label(it)}</td><td>${fmt.format(it.pop[yi])}</td><td>${fmt.format(Math.round(it.density[yi]))}</td></tr>`).join("");
  }

  function label(it) {
    if (state.level === "raster") return it.name;
    if (state.level === "bezirke") return `${it.bezirk}. ${it.name}`;
    const b = `${it.bezirk}. Bez.`;
    return state.level === "zaehlsprengel" ? `${it.id} · ${it.name || b}` : `${it.name} (${b})`;
  }

  // tooltip
  const tip = $("#tooltip");
  overlay.setProps({
    onHover: ({ object, x, y }) => {
      const it = object && (object.properties || object);
      if (!it || !it.density) { tip.style.display = "none"; return; }
      const d = cache[state.level];
      const yi = state.yearIdx;
      let extra = "";
      if (d.years.length > 1 && yi > 0) {
        const base = it.pop[0];
        extra = base > 0
          ? `<div class="muted">seit ${d.years[0]}: <span class="num">${pct.format(it.pop[yi] / base - 1)}</span> (${fmt.format(base)} → ${fmt.format(it.pop[yi])})</div>`
          : "";
      }
      tip.innerHTML = `
        <b>${label(it)}</b><div class="muted">${LEVELS[state.level].label} · ${refLabel(d, yi)}</div>
        <div><span class="num">${fmt.format(Math.round(it.density[yi]))}</span> Einw./km²</div>
        <div><span class="num">${fmt.format(it.pop[yi])}</span> Einwohner auf <span class="num">${fmt1.format(it.area)}</span> km²</div>
        ${extra}`;
      tip.style.display = "block";
      const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = `${Math.min(x + pad, window.innerWidth - w - 8)}px`;
      tip.style.top = `${Math.max(8, y - h - pad)}px`;
    },
  });

  // controls
  document.querySelectorAll("#level button").forEach((b) => b.addEventListener("click", () => {
    setOn("#level", b);
    stop();
    state.level = b.dataset.level;
    const d = cache[state.level];
    state.yearIdx = d ? d.years.length - 1 : 999; // jump to latest year
    tip.style.display = "none";
    render();
  }));

  document.querySelectorAll("#view button").forEach((b) => b.addEventListener("click", () => {
    if (state.view === b.dataset.view) return;
    setOn("#view", b);
    state.view = b.dataset.view;
    map.easeTo({ ...CAMERA[state.view], duration: 900 });
    render();
  }));

  function setOn(group, btn) {
    document.querySelectorAll(`${group} button`).forEach((x) => x.classList.toggle("on", x === btn));
  }

  slider.addEventListener("input", () => { stop(); state.yearIdx = +slider.value; render(); });

  const playBtn = $("#play");
  function stop() {
    if (state.playing) clearInterval(state.playing);
    state.playing = null;
    playBtn.textContent = "▶";
    playBtn.setAttribute("aria-label", "Abspielen");
  }
  playBtn.addEventListener("click", () => {
    if (state.playing) return stop();
    const d = cache[state.level];
    if (!d || d.years.length < 2) return;
    if (state.yearIdx >= d.years.length - 1) state.yearIdx = 0;
    playBtn.textContent = "❚❚";
    playBtn.setAttribute("aria-label", "Pause");
    render();
    state.playing = setInterval(() => {
      if (state.yearIdx >= d.years.length - 1) return stop();
      state.yearIdx += 1;
      render();
    }, d.years.length > 20 ? 550 : 900);
  });

  // boot
  (async () => {
    bezirke = await (await fetch("data/bezirke.json")).json();
    const d = await loadLevel(state.level);
    state.yearIdx = d.years.length - 1;
    render();
  })();
})();
