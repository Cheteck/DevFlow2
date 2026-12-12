/**
 * Console Imperia Avenza — supervision des événements.
 *
 * Source : `GET /api/avanza/admin/events` (gardé
 * `avanza:event:manage:tenant`, la permission déclarée de la page) —
 * tous les événements en projections légères, brouillons inclus.
 * La modération des publications passe par Solara, jamais par Avenza.
 */
export function renderAvenzaAdminConsole(): string {
  return `
    <div class="space-y-6" id="avanza-admin-console">
      <div class="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Avenza — Administration des événements</h3>
          <p class="text-xs text-on-surface-variant mt-1">Cycle de vie, inscriptions, invitations et collaborations entre Spaces. Modération des publications : via Solara, jamais dans Avenza.</p>
        </div>
        <div class="flex items-center gap-2">
          <a href="/avanza" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary-solid text-on-primary text-xs font-semibold transition hover:opacity-90 cursor-pointer">
            <span aria-hidden="true" class="material-symbols-outlined text-sm">open_in_new</span>Page publique Avenza
          </a>
          <button type="button" data-action="refresh-avanza-admin"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant/20 hover:bg-surface-variant text-xs font-bold text-on-surface transition-colors cursor-pointer disabled:opacity-40">
            <span aria-hidden="true" class="material-symbols-outlined text-sm">refresh</span>Rafraîchir
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bac-kpi-card"><span class="bac-kpi-label">Événements</span><span class="bac-kpi-value" id="av-total-events">—</span></div>
        <div class="bac-kpi-card"><span class="bac-kpi-label">Publiés</span><span class="bac-kpi-value" id="av-published-events">—</span></div>
        <div class="bac-kpi-card"><span class="bac-kpi-label">Brouillons</span><span class="bac-kpi-value" id="av-draft-events">—</span></div>
        <div class="bac-kpi-card"><span class="bac-kpi-label">En cours</span><span class="bac-kpi-value" id="av-ongoing-events">—</span></div>
      </div>

      <div id="avanza-admin-events">
        <p class="p-4 text-center text-xs text-on-surface-variant italic">Chargement des événements…</p>
      </div>
    </div>

    <script>
      (function () {
        if (window.__avanza_admin_initialized) return;
        window.__avanza_admin_initialized = true;

        function mxEsc(value) {
          if (value === null || value === undefined) return "";
          return String(value).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
          });
        }
        function mxDate(iso) {
          if (!iso) return "—";
          var raw = String(iso);
          // Repli défensif : sans fuseau explicite (Z/offset), l'instant
          // dépendrait de l'hôte — conserver la valeur d'origine.
          if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw.trim())) return raw;
          var date = new Date(raw);
          if (Number.isNaN(date.getTime())) return raw;
          try {
            return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
          } catch (e) {
            return raw;
          }
        }
        function mxShortId(value) {
          if (!value) return "—";
          var s = String(value);
          return s.length > 8 ? s.slice(0, 8) + "…" : s;
        }
        function mxEmpty(msg) {
          return '<p class="p-4 text-center text-xs text-on-surface-variant italic border border-dashed border-outline-variant/20 rounded-xl">' + mxEsc(msg) + "</p>";
        }
        function mxError(err) {
          return '<p class="p-4 text-xs text-error italic">' + mxEsc(err && err.message ? err.message : err) + "</p>";
        }
        async function mxRequest(url) {
          var res = await fetch(url, { credentials: "same-origin", headers: { "Accept": "application/json" } });
          var data = null;
          try { data = await res.json(); } catch (e) { data = null; }
          if (!res.ok) {
            var msg = (data && (data.error || data.message)) || ("HTTP " + res.status);
            throw new Error(msg);
          }
          return data;
        }
        function mxSetText(id, value) {
          var el = document.getElementById(id);
          if (el) el.textContent = value === undefined || value === null ? "—" : String(value);
        }

        async function loadEvents() {
          var el = document.getElementById("avanza-admin-events");
          if (!el) return;
          try {
            var data = await mxRequest("/api/avanza/admin/events");
            var events = Array.isArray(data.events) ? data.events : [];
            mxSetText("av-total-events", typeof data.total === "number" ? data.total : events.length);
            mxSetText("av-published-events", events.filter(function (e) { return e.status === "published"; }).length);
            mxSetText("av-draft-events", events.filter(function (e) { return e.status === "draft"; }).length);
            mxSetText("av-ongoing-events", events.filter(function (e) { return e.status === "ongoing"; }).length);
            if (!events.length) {
              el.innerHTML = mxEmpty("Aucun événement enregistré : les événements supervisés apparaîtront ici dès leur création.");
              return;
            }
            el.innerHTML =
              '<div class="overflow-x-auto border border-outline-variant/20 rounded-xl">' +
                '<table class="w-full text-left border-collapse">' +
                  '<thead class="bg-surface-container-low border-b border-outline-variant/20"><tr>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Événement</th>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Statut</th>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Début</th>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Catégorie</th>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Propriétaire</th>' +
                    '<th class="px-3 py-2.5 text-[10px] uppercase tracking-wider text-on-surface-variant font-bold">Capacité</th>' +
                  "</tr></thead><tbody>" +
                  events.map(function (e) {
                    return '<tr class="border-b border-outline-variant/10">' +
                      '<td class="px-3 py-2.5 text-xs font-semibold text-on-surface">' + mxEsc(e.title || mxShortId(e.id)) +
                        '<span class="block font-mono text-[10px] text-on-surface-variant"' + (e.id ? ' title="' + mxEsc(e.id) + '"' : "") + ">" + (e.id ? mxEsc(mxShortId(e.id)) : "") + (e.seriesId ? " · série" : "") + "</span></td>" +
                      '<td class="px-3 py-2.5 text-xs text-on-surface-variant">' + mxEsc(e.status || "—") + "</td>" +
                      '<td class="px-3 py-2.5 text-[11px] text-on-surface-variant whitespace-nowrap">' + mxEsc(mxDate(e.startsAt)) + "</td>" +
                      '<td class="px-3 py-2.5 text-xs text-on-surface-variant">' + mxEsc(e.category || "—") + " · " + mxEsc(e.format || "") + "</td>" +
                      '<td class="px-3 py-2.5 text-[11px] font-mono text-on-surface-variant"' + (e.ownerId ? ' title="' + mxEsc(e.ownerId) + '"' : "") + ">" + mxEsc(mxShortId(e.ownerId)) + "</td>" +
                      '<td class="px-3 py-2.5 text-xs text-on-surface-variant">' + mxEsc(e.capacity === null || e.capacity === undefined ? "Illimitée" : e.capacity) + "</td>" +
                    "</tr>";
                  }).join("") +
                "</tbody></table></div>";
          } catch (err) {
            mxSetText("av-total-events", "—");
            mxSetText("av-published-events", "—");
            mxSetText("av-draft-events", "—");
            mxSetText("av-ongoing-events", "—");
            el.innerHTML = mxError(err);
          }
        }

        var root = document.getElementById("avanza-admin-console");
        if (root) {
          root.addEventListener("click", function (event) {
            var refresh = event.target.closest('[data-action="refresh-avanza-admin"]');
            if (refresh) { refresh.disabled = true; loadEvents().finally(function () { refresh.disabled = false; }); }
          });
        }
        loadEvents();
      })();
    </script>
  `;
}
