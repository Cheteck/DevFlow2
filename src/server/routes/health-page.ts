/**
 * @server/routes - Tableau de bord de santé interactif pour GET /health (HTML).
 *
 * Les sondes machine (/healthz, /health/live, /health/ready, /health/startup)
 * conservent leur contrat JSON. /health ne sert du HTML que si le client
 * accepte explicitement text/html (navigateur) ; sinon la réponse reste JSON.
 */

import { escapeHtml } from "@mosaix/support";

export interface HealthPageOptions {
  readonly timestamp: string;
}

/** Négociation de contenu minimale : navigateur = HTML, sonde = JSON. */
export function prefersHtml(accept: string | undefined): boolean {
  return typeof accept === "string" && accept.includes("text/html");
}

export function renderHealthPage(options: HealthPageOptions): string {
  const timestamp = escapeHtml(options.timestamp);

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MosaiX · Santé du serveur</title>
<style>
:root{color-scheme:dark;--bg:#0b1020;--panel:#141a2f;--line:#26304d;--text:#e7ecf7;--muted:#93a0bd;--ok:#34d399;--warn:#fbbf24;--down:#f87171;--accent:#818cf8}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(1200px 600px at 20% -10%,#1b2450 0,var(--bg) 55%);color:var(--text);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:920px;margin:0 auto;padding:32px 20px 48px}
header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:24px}
.brand{font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
h1{flex:1;margin:0;font-size:22px}
h2{margin:0 0 12px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.badge{border:1px solid var(--line);border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700}
.badge.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 45%,transparent);background:color-mix(in srgb,var(--ok) 12%,transparent)}
.badge.warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 45%,transparent);background:color-mix(in srgb,var(--warn) 12%,transparent)}
.badge.down{color:var(--down);border-color:color-mix(in srgb,var(--down) 45%,transparent);background:color-mix(in srgb,var(--down) 12%,transparent)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:16px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:18px;margin-bottom:16px;box-shadow:0 10px 30px #0000002e}
.value{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:18px;font-weight:700}
.dot{width:10px;height:10px;border-radius:50%;background:var(--muted);box-shadow:0 0 0 3px #ffffff0d}
.dot.ok{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 25%,transparent)}
.dot.warn{background:var(--warn)}.dot.down{background:var(--down)}
.muted{color:var(--muted);margin:0;font-size:13px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-weight:600}
tr:last-child td{border-bottom:0}
.pill{border-radius:999px;padding:2px 9px;font-size:11px;font-weight:700;text-transform:uppercase}
.pill.ok{color:var(--ok);background:color-mix(in srgb,var(--ok) 14%,transparent)}
.pill.warn{color:var(--warn);background:color-mix(in srgb,var(--warn) 14%,transparent)}
.pill.down{color:var(--down);background:color-mix(in srgb,var(--down) 14%,transparent)}
.toolbar{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
label{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted)}
button{appearance:none;border:1px solid var(--line);background:#1c2440;color:var(--text);border-radius:10px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
button:hover{border-color:var(--accent)}button:disabled{opacity:.5;cursor:progress}
button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
details{margin-top:14px}
summary{cursor:pointer;color:var(--muted);font-size:13px}
pre{max-height:320px;overflow:auto;margin:12px 0 0;padding:14px;border-radius:12px;background:#0a0f1e;border:1px solid var(--line);font-size:12px}
footer{margin-top:8px;color:var(--muted);font-size:12px;display:flex;gap:8px;flex-wrap:wrap}
footer a{color:var(--accent);text-decoration:none}footer a:hover{text-decoration:underline}
@media (prefers-reduced-motion:no-preference){.dot{transition:background .2s,box-shadow .2s}}
</style>
</head>
<body>
<main>
  <header>
    <span class="brand">MosaiX</span>
    <h1>Santé du serveur</h1>
    <span id="overall" class="badge warn" aria-live="polite">Vérification…</span>
  </header>

  <section class="grid">
    <article class="card">
      <h2>Disponibilité</h2>
      <p class="value"><span id="alive-dot" class="dot"></span><span id="alive-label">…</span></p>
      <p class="muted">Horodatage serveur : <time id="alive-time">${timestamp}</time></p>
    </article>
    <article class="card">
      <h2>Prêt à servir</h2>
      <p class="value"><span id="ready-dot" class="dot"></span><span id="ready-label">…</span></p>
      <p class="muted">Uptime : <span id="uptime">…</span> · Version : <span id="version">…</span></p>
    </article>
  </section>

  <section class="card">
    <h2>Services</h2>
    <table>
      <thead><tr><th>Service</th><th>Statut</th><th>Latence</th><th>Détail</th></tr></thead>
      <tbody id="services"></tbody>
    </table>
  </section>

  <section class="card">
    <div class="toolbar">
      <label><input type="checkbox" id="auto" checked> Rafraîchissement automatique (5 s)</label>
      <button id="refresh" type="button">Rafraîchir</button>
      <span id="last-refresh" class="muted"></span>
    </div>
    <details>
      <summary>Réponse brute /health/ready</summary>
      <pre id="raw"></pre>
    </details>
  </section>

  <footer>
    <a href="/healthz">/healthz</a> ·
    <a href="/health/ready">/health/ready</a> ·
    <a href="/health/startup">/health/startup</a> ·
    <a href="/metrics">/metrics</a>
  </footer>
  <noscript><p class="muted">Activez JavaScript pour le rafraîchissement automatique ; les données ci-dessus restent lisibles sans lui.</p></noscript>
</main>
<script>
(function () {
  "use strict";
  var auto = document.getElementById("auto");
  var refreshBtn = document.getElementById("refresh");
  var timer = null;

  function byId(id) { return document.getElementById(id); }
  function setDot(id, state) { byId(id).className = "dot " + state; }
  function setText(id, value) { byId(id).textContent = value == null ? "—" : String(value); }
  function setBadge(state, label) {
    var el = byId("overall");
    el.className = "badge " + state;
    el.textContent = label;
  }
  function fetchJson(url) {
    return fetch(url, { headers: { accept: "application/json" }, cache: "no-store" })
      .then(function (response) {
        return response.json().then(function (data) {
          return { ok: response.ok, status: response.status, data: data };
        });
      });
  }
  function formatUptime(ms) {
    if (typeof ms !== "number") return "—";
    var total = Math.floor(ms / 1000);
    var days = Math.floor(total / 86400); total %= 86400;
    var hours = Math.floor(total / 3600); total %= 3600;
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return (days ? days + "j " : "") + (hours ? hours + "h " : "") + minutes + "m " + seconds + "s";
  }
  function renderServices(services) {
    var body = byId("services");
    body.textContent = "";
    Object.keys(services || {}).forEach(function (name) {
      var service = services[name];
      var row = document.createElement("tr");
      var cellName = document.createElement("td");
      cellName.textContent = name;
      var cellStatus = document.createElement("td");
      var pill = document.createElement("span");
      var status = String(service.status || "unknown");
      pill.className = "pill " + (status === "up" ? "ok" : status === "pending" ? "warn" : "down");
      pill.textContent = status;
      cellStatus.appendChild(pill);
      var cellLatency = document.createElement("td");
      cellLatency.textContent = typeof service.latencyMs === "number" ? service.latencyMs + " ms" : "—";
      var cellMessage = document.createElement("td");
      cellMessage.className = "muted";
      cellMessage.textContent = service.message || "";
      row.appendChild(cellName);
      row.appendChild(cellStatus);
      row.appendChild(cellLatency);
      row.appendChild(cellMessage);
      body.appendChild(row);
    });
  }
  function refresh() {
    refreshBtn.disabled = true;
    Promise.all([fetchJson("/healthz"), fetchJson("/health/ready")])
      .then(function (results) {
        var alive = results[0];
        var ready = results[1];
        setDot("alive-dot", alive.ok ? "ok" : "down");
        setText("alive-label", alive.ok ? "Vivant" : "Injoignable (" + alive.status + ")");
        setText("alive-time", alive.data && alive.data.timestamp
          ? new Date(alive.data.timestamp).toLocaleString("fr-FR")
          : "—");

        var health = ready.data || {};
        setDot("ready-dot", ready.ok ? "ok" : "down");
        setText("ready-label", health.status || (ready.ok ? "ready" : "unhealthy"));
        setText("uptime", formatUptime(health.uptimeMs));
        setText("version", health.version);
        setText("raw", JSON.stringify(health, null, 2));
        renderServices(health.services);
        setBadge(ready.ok ? "ok" : "down", ready.ok ? "Opérationnel" : "Dégradé");
      })
      .catch(function (error) {
        setDot("alive-dot", "down");
        setDot("ready-dot", "down");
        setBadge("down", "Erreur");
        setText("raw", String(error));
      })
      .then(function () {
        refreshBtn.disabled = false;
        setText("last-refresh", "Actualisé à " + new Date().toLocaleTimeString("fr-FR"));
      });
  }
  function schedule() {
    if (timer) clearInterval(timer);
    timer = auto.checked ? setInterval(refresh, 5000) : null;
  }
  refreshBtn.addEventListener("click", refresh);
  auto.addEventListener("change", schedule);
  refresh();
  schedule();
})();
</script>
</body>
</html>`;
}
