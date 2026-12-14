/* Vienna in Figures – 3D population density map (deck.gl + MapLibre). */
(() => {
  "use strict";

  const STYLES = {
    "3d": "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    "2d": "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  };
  const CAMERA = {
    "3d": { pitch: 52, bearing: -18 },
    "2d": { pitch: 0, bearing: 0 },
  };

  // One-hue sequential blue ramp (dataviz reference palette, steps 700 → 100).
  // On the dark 3D surface low values recede into the dark; on the light 2D
  // surface the same ramp runs the other way so low values recede into white.
  const BLUE = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
  const RAMPS = { "3d": BLUE, "2d": [...BLUE].reverse() };

  const LEVELS = {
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
      years = [raw.year];
      items = raw.cells.map(([lon, lat, n], i) => ({
        id: i, name: `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° O`, position: [lon, lat],
        area: 0.01, pop: [n], density: [n * 100],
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
    const vmax = niceCeil(all[Math.floor(all.length * 0.99)] || 1);
    return (cache[level] = { items, years, vmax, date: raw.date });
  }

  function niceCeil(v) {
    const mag = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * mag) return m * mag;
    return 10 * mag;
  }

  // --------------------------------------------------------------- color
  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  // sqrt scale: densities are right-skewed, sqrt keeps the low end readable
  const scaleT = (v, vmax) => Math.sqrt(Math.max(0, Math.min(1, v / vmax)));
  function colorAt(t, ramp) {
    const x = t * (ramp.length - 1);
    const i = Math.min(ramp.length - 2, Math.floor(x));
    const a = hexToRgb(ramp[i]), b = hexToRgb(ramp[i + 1]), f = x - i;
    return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f));
  }

  // ----------------------------------------------------------------- map
  const map = new maplibregl.Map({
    container: "map",
    style: STYLES["3d"],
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
    const ramp = RAMPS[state.view];
    const is3d = state.view === "3d";
    const yi = Math.min(state.yearIdx, d.years.length - 1);
    const H = LEVELS[state.level].height;
    const fill = (it) => {
      const v = it.density[yi];
      if (!(v > 0)) return is3d ? [40, 40, 40, 120] : [235, 235, 235, 160];
      return [...colorAt(scaleT(v, d.vmax), ramp), is3d ? 235 : 215];
    };
    const triggers = { getFillColor: [state.view, yi], getElevation: [yi] };
    const transitions = { getElevation: 500, getFillColor: 500 };
    const hl = is3d ? [255, 200, 80, 255] : [255, 140, 0, 230];

    const layers = [];
    if (state.level === "raster") {
      layers.push(new deck.ColumnLayer({
        id: "raster",
        data: d.items,
        diskResolution: 4,
        angle: 45,
        radius: 50 * Math.SQRT2,
        coverage: 0.86,
        extruded: is3d,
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
        id: state.level,
        data: d.items.map((it) => ({ type: "Feature", geometry: it.geometry, properties: it })),
        extruded: is3d,
        wireframe: false,
        filled: true,
        stroked: !is3d,
        getLineColor: [255, 255, 255, 200],
        lineWidthMinPixels: 0.5,
        getElevation: (f) => f.properties.density[yi],
        elevationScale: H / d.vmax,
        getFillColor: (f) => fill(f.properties),
        pickable: true,
        autoHighlight: true,
        highlightColor: hl,
        updateTriggers: { getFillColor: triggers.getFillColor, getElevation: triggers.getElevation },
        transitions,
        material: { ambient: 0.45, diffuse: 0.6, shininess: 24, specularColor: [60, 64, 70] },
      }));
    }
    if (bezirke) {
      layers.push(new deck.GeoJsonLayer({
        id: "bezirke",
        data: bezirke,
        filled: false,
        stroked: true,
        getLineColor: is3d ? [255, 255, 255, 70] : [40, 40, 40, 140],
        lineWidthMinPixels: is3d ? 1 : 1.2,
        updateTriggers: { getLineColor: [state.view] },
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
    yearNote.textContent = single ? "Für diese Ebene ist nur der Stand 1.1.2026 öffentlich verfügbar." : "";
  }

  function renderLegend(d) {
    const ramp = RAMPS[state.view];
    const stops = Array.from({ length: 21 }, (_, i) => {
      const t = i / 20;
      return `rgb(${colorAt(t, ramp).join(",")}) ${t * 100}%`;
    });
    $("#ramp").style.background = `linear-gradient(90deg, ${stops.join(",")})`;
    // tick positions follow the sqrt scale
    const ticks = [0, d.vmax / 4, d.vmax].map((v, i, a) =>
      `<span style="left:${scaleT(v, d.vmax) * 100}%">${fmt.format(v)}${i === a.length - 1 ? "+" : ""}</span>`);
    $("#ticks").innerHTML = ticks.join("");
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
        <b>${label(it)}</b><div class="muted">${LEVELS[state.level].label} · ${d.years[yi]}</div>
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
    document.body.className = `mode-${state.view}`;
    map.setStyle(STYLES[state.view]);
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
    }, 900);
  });

  // boot
  (async () => {
    bezirke = await (await fetch("data/bezirke.json")).json();
    const d = await loadLevel(state.level);
    state.yearIdx = d.years.length - 1;
    render();
  })();
})();
