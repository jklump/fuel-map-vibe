"use strict";

var DATA = window.FUELWATCH_DATA;
if (!DATA) {
  document.getElementById("map").textContent =
    "Could not load data. Make sure data/data.js exists (run report.py).";
  throw new Error("FUELWATCH_DATA missing");
}

var fuelSelect = document.getElementById("fuel-select");
var dateSelect = document.getElementById("date-select");
var outOfEl = document.getElementById("out-of");
var cheapestEl = document.getElementById("cheapest");
var rangeEl = document.getElementById("range");
var modeEl = document.getElementById("mode");
var legendEl = document.getElementById("legend");

var PRICE_UNIT = "c/L";

function fmtPrice(p) {
  if (p == null) return "--";
  return p.toFixed(2) + " " + PRICE_UNIT;
}

function popupHtml(s, price) {
  var addr = s.addr + ", " + s.suburb + (s.postcode ? " " + s.postcode : "");
  return (
    '<h3>' + escapeHtml(s.name || "Unknown") + "</h3>" +
    '<div class="brand">' + escapeHtml(s.brand || "") + "</div>" +
    '<div class="addr">' + escapeHtml(addr) + "</div>" +
    '<div class="price">' + escapeHtml(fmtPrice(price)) +
    ' <small>' + escapeHtml(fuelSelect.value + " \u00b7 " + dateSelect.value) + "</small></div>" +
    (s.display ? '<div class="geocoded">Geocoded: ' + escapeHtml(s.display) + "</div>" : "")
  );
}

function escapeHtml(t) {
  var span = document.createElement("span");
  span.textContent = t;
  return span.innerHTML;
}

function priceColor(p, min, max) {
  var t = max > min ? (p - min) / (max - min) : 0.5;
  var hue = Math.round((1 - t) * 120); // 120 green -> 0 red
  return "hsl(" + hue + ", 75%, 45%)";
}

function initSelects() {
  // products sorted by coverage (default) but keep label ordering logical
  var counts = {};
  DATA.stations.forEach(function (s) {
    Object.keys(s.prices || {}).forEach(function (d) {
      Object.keys(s.prices[d] || {}).forEach(function (p) { counts[p] = (counts[p] || 0) + 1; });
    });
  });
  var products = DATA.products.slice().sort(function (a, b) {
    return (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b);
  });

  products.forEach(function (p) {
    var opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p;
    fuelSelect.appendChild(opt);
  });

  DATA.dates.forEach(function (d) {
    var opt = document.createElement("option");
    opt.value = d;
    opt.textContent = d;
    dateSelect.appendChild(opt);
  });

  fuelSelect.value = products[0];
  dateSelect.value = DATA.dates[DATA.dates.length - 1] || DATA.dates[0];
}

function stationForSelection() {
  var f = fuelSelect.value, d = dateSelect.value;
  var out = [];
  DATA.stations.forEach(function (s) {
    var price = (s.prices && s.prices[d] && s.prices[d][f]) != null ? s.prices[d][f] : null;
    if (price != null && s.lat != null && s.lon != null) {
      out.push({ s: s, price: price });
    }
  });
  return out;
}

var hashParams = (function (h) {
  var out = {};
  h.replace(/^#/, "").split("&").forEach(function (p) {
    var kv = p.split("=");
    if (kv[0]) out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
  });
  return out;
})(window.location.hash);

var initZoom = parseInt(hashParams.z, 10);
var initLat = parseFloat(hashParams.lat);
var initLng = parseFloat(hashParams.lng);

var map = L.map("map").setView(
  [isFinite(initLat) ? initLat : -25.7,
   isFinite(initLng) ? initLng : 120.5],
  isFinite(initZoom) ? initZoom : 6
);

L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

var markerLayer = L.layerGroup().addTo(map);

var ZOOM_GLOBAL = 6;
var ZOOM_LOCAL = 11;

var state = { items: [], min: 0, max: 0, markers: [] };

function render() {
  var items = stationForSelection();
  var min = Infinity, max = -Infinity;
  items.forEach(function (it) {
    if (it.price < min) min = it.price;
    if (it.price > max) max = it.price;
  });

  markerLayer.clearLayers();
  state.markers = [];
  items.forEach(function (it) {
    var color = priceColor(it.price, min, max);
    var marker = L.circleMarker([it.s.lat, it.s.lon], {
      radius: 7,
      weight: 1.5,
      color: "#fff",
      fillColor: color,
      fillOpacity: 0.9
    }).addTo(markerLayer);
    marker._price = it.price;
    marker.bindPopup(popupHtml(it.s, it.price));
    marker.bindTooltip(it.s.name + " \u2014 " + fmtPrice(it.price), {
      direction: "top", offset: [0, -8], opacity: 0.95
    });
    state.markers.push(marker);
  });

  state.items = items;
  state.min = min;
  state.max = max;

  var geocoded = DATA.stations.filter(function (s) { return s.lat != null; }).length;
  if (items.length) {
    var cheapest = items.reduce(function (a, b) { return b.price < a.price ? b : a; });
    var dearest = items.reduce(function (a, b) { return b.price > a.price ? b : a; });
    outOfEl.textContent = "Showing " + items.length + " of " + geocoded + " stations";
    cheapestEl.textContent = "Cheapest: " + cheapest.s.name +
      " \u2014 " + fmtPrice(cheapest.price) + " | Dearest: " + dearest.s.name +
      " \u2014 " + fmtPrice(dearest.price);
  } else {
    outOfEl.textContent = "0 stations match the selection.";
    cheapestEl.textContent = "";
  }

  applyColoring();
}

function applyColoring() {
  var items = state.items;
  if (items.length === 0) {
    rangeEl.textContent = "";
    modeEl.textContent = "";
    legendEl.style.background = "#ccc";
    return;
  }

  var zoom = map.getZoom();
  // factor: 0 = statewide range, 1 = only stations visible on screen
  var factor = Math.max(0, Math.min(1, (zoom - ZOOM_GLOBAL) / (ZOOM_LOCAL - ZOOM_GLOBAL)));

  var vMin = Infinity, vMax = -Infinity, vCount = 0;
  var bounds = map.getBounds();
  items.forEach(function (it) {
    if (!bounds.contains([it.s.lat, it.s.lon])) return;
    if (it.price < vMin) vMin = it.price;
    if (it.price > vMax) vMax = it.price;
    vCount++;
  });

  var min, max;
  if (vCount === 0) {
    min = state.min;
    max = state.max;
  } else {
    min = state.min + (vMin - state.min) * factor;
    max = state.max + (vMax - state.max) * factor;
  }

  state.markers.forEach(function (m) {
    m.setStyle({ fillColor: priceColor(m._price, min, max) });
  });

  rangeEl.textContent = fmtPrice(min) + " \u2013 " + fmtPrice(max);
  legendEl.style.background =
    "linear-gradient(to right, hsl(120,75%,45%), hsl(60,75%,45%), hsl(0,75%,45%))";

  if (vCount === 0 || factor <= 0.01) {
    modeEl.textContent = "range: statewide";
  } else if (factor >= 0.99) {
    modeEl.textContent = "range: local \u2014 " + vCount + " stations in view";
  } else {
    modeEl.textContent = "range: local \u2014 " + vCount + " stations in view \u00b7 blending with statewide";
  }
}

fuelSelect.addEventListener("change", render);
dateSelect.addEventListener("change", render);
map.on("zoomend moveend", applyColoring);

initSelects();
render();