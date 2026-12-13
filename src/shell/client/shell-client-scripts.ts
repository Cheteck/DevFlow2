/**
 * @shell/client — Central Client-Side Shell Scripts
 * Provides unified toast, dialogs, localization, theme, user/space switcher, search, command palette & dev inspector.
 */

import {
  renderMobileNavStyles,
  renderMobileNavigationClientScript,
} from "../navigation/mobile.js";
import {
  THEME_SWITCH_CSS,
  renderThemeSwitchClientScript,
} from "../navigation/theme-switch.js";

export function renderShellToastContainer(): string {
  return `<div id="shell-toast-container" class="fixed bottom-4 right-4 z-[300] flex flex-col gap-2 max-w-sm w-full pointer-events-auto"></div>`;
}

export function renderShellConfirmModal(): string {
  return `
    <div id="shell-confirm-modal" class="fixed inset-0 z-[350] bg-black/60 backdrop-blur-sm hidden items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in">
      <div class="w-full sm:max-w-md bg-surface-container-high rounded-t-3xl sm:rounded-2xl p-6 border-t sm:border border-outline-variant/30 shadow-2xl space-y-4 animate-slide-up-mobile pb-8 sm:pb-6" onclick="event.stopPropagation()">
        <!-- Mobile Bottom Sheet Handle -->
        <div class="bottom-sheet-handle sm:hidden"></div>
        <h3 id="shell-confirm-title" class="font-bold text-base text-on-surface">Confirmation</h3>
        <p id="shell-confirm-message" class="text-xs text-on-surface-variant leading-relaxed"></p>
        <div class="flex items-center justify-end gap-3 pt-2">
          <button id="shell-confirm-cancel" class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-outline-variant/30 hover:bg-surface-variant/40 text-xs font-semibold text-on-surface transition cursor-pointer">
            Annuler
          </button>
          <button id="shell-confirm-ok" class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-primary-solid hover:bg-primary/90 text-on-primary text-xs font-bold transition shadow-md shadow-primary/20 cursor-pointer">
            Confirmer
          </button>
        </div>
      </div>
    </div>
  `;
}

export function getShellClientScripts(): string {
  return `
    <script>
      (function() {
        // Safe Client HTML Escaping
        window.escapeShellHtml = function(str) {
          if (!str) return '';
          return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
        };

        // Custom Toast Notification System
        window.showToast = function(message, type = 'info', duration = 4000) {
          const container = document.getElementById('shell-toast-container');
          if (!container) return;
          
          const toast = document.createElement('div');
          const borderClass = type === 'error' ? 'border-red-500/50 bg-red-950/90 text-red-200' :
                              type === 'success' ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-200' :
                              type === 'warning' ? 'border-amber-500/50 bg-amber-950/90 text-amber-200' :
                              'border-primary/50 bg-surface-container-high/90 text-on-surface';
          
          const icon = type === 'error' ? 'error' :
                       type === 'success' ? 'check_circle' :
                       type === 'warning' ? 'warning' : 'info';
          
          toast.className = 'flex items-center gap-3 px-4 py-3 rounded-xl border backdrop-blur-xl shadow-2xl transition-all transform duration-300 translate-y-2 opacity-0 ' + borderClass;
          toast.innerHTML = '<span class="material-symbols-outlined text-lg">' + icon + '</span>' +
                            '<span class="text-xs font-semibold flex-1 leading-snug">' + window.escapeShellHtml(message) + '</span>' +
                            '<button onclick="this.parentElement.remove()" class="p-1 hover:bg-surface-variant/30 rounded-lg text-xs opacity-70 hover:opacity-100 cursor-pointer">' +
                              '<span class="material-symbols-outlined text-sm">close</span>' +
                            '</button>';
          
          container.appendChild(toast);
          
          // Animate in
          requestAnimationFrame(() => {
            toast.classList.remove('translate-y-2', 'opacity-0');
          });
          
          // Auto dismiss
          setTimeout(() => {
            toast.classList.add('opacity-0', 'translate-x-4');
            setTimeout(() => toast.remove(), 300);
          }, duration);
        };

        // Custom Async Confirm Dialog
        window.promiseConfirm = function(title, message) {
          return new Promise((resolve) => {
            const modal = document.getElementById('shell-confirm-modal');
            const titleEl = document.getElementById('shell-confirm-title');
            const msgEl = document.getElementById('shell-confirm-message');
            const okBtn = document.getElementById('shell-confirm-ok');
            const cancelBtn = document.getElementById('shell-confirm-cancel');
            
            if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn) {
              // Modale absente (page dégradée) : refuser la confirmation
              // plutôt que retomber sur le confirm natif bloquant (fail-closed).
              resolve(false);
              return;
            }
            
            titleEl.textContent = title;
            msgEl.textContent = message;
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            
            const handleOk = () => {
              cleanup();
              resolve(true);
            };
            
            const handleCancel = () => {
              cleanup();
              resolve(false);
            };
            
            const cleanup = () => {
              modal.classList.add('hidden');
              modal.classList.remove('flex');
              okBtn.removeEventListener('click', handleOk);
              cancelBtn.removeEventListener('click', handleCancel);
            };
            
            okBtn.addEventListener('click', handleOk);
            cancelBtn.addEventListener('click', handleCancel);
          });
        };

        // Dynamic Localisation & RTL system
        window.setLocale = function(locale) {
          localStorage.setItem('mosaix_active_locale', locale);
          document.documentElement.lang = locale;
          
          if (locale === 'ar') {
            document.documentElement.dir = 'rtl';
            document.documentElement.classList.add('rtl-mode');
          } else {
            document.documentElement.removeAttribute('dir');
            document.documentElement.classList.remove('rtl-mode');
          }
          
          ['fr', 'en', 'ar'].forEach(l => {
            const btn = document.getElementById('lang-btn-' + l);
            if (btn) {
              if (l === locale) {
                btn.className = 'px-2.5 py-1 rounded-lg transition bg-primary-solid text-on-primary font-bold';
              } else {
                btn.className = 'px-2.5 py-1 rounded-lg transition text-on-surface-variant hover:bg-surface-variant/30';
              }
            }
          });
        };

        // Role & Space Switching
        window.switchRole = async function(role) {
          try {
            const res = await fetch('/api/user/switch?role=' + encodeURIComponent(role), { method: 'POST' });
            if (res.ok) {
              window.showToast('Rôle basculé vers : ' + role, 'success');
              setTimeout(() => window.location.reload(), 300);
            } else {
              const data = await res.json().catch(() => ({}));
              window.showToast(data.error || 'Basculement de rôle non autorisé.', 'warning');
            }
          } catch {
            window.location.reload();
          }
        };
        window.switchUserRole = window.switchRole;

        window.switchActiveSpace = async function(spaceId) {
          try {
            const res = await fetch('/api/space/switch?spaceId=' + encodeURIComponent(spaceId || ''), { method: 'POST' });
            if (!res.ok) {
              window.showToast('Cet espace est inaccessible ou la session a expiré', 'warning');
            } else {
              window.showToast(spaceId ? 'Espace actif sélectionné' : 'Retour au compte personnel', 'info');
            }
            setTimeout(() => window.location.reload(), 300);
          } catch {
            window.location.reload();
          }
        };

        // Presence Status Management
        // The presence selector (and its toast) only exists on authenticated
        // pages where renderUserSwitcherWidget() rendered the user menu.
        // On anonymous pages (login, register, public BAC) the element is
        // absent - never fire a presence toast for unauthenticated visitors.
        window.updatePresenceStatus = function(status) {
          localStorage.setItem('mosaix_presence_status', status);
          const dots = document.querySelectorAll('.user-presence-dot');
          const labels = {
            online: { text: 'En ligne', color: 'bg-emerald-500', ring: 'ring-emerald-400/30' },
            busy: { text: 'Occupé', color: 'bg-amber-500', ring: 'ring-amber-400/30' },
            away: { text: 'Absent', color: 'bg-slate-400', ring: 'ring-slate-400/30' },
            dnd: { text: 'Ne pas déranger', color: 'bg-rose-500', ring: 'ring-rose-400/30' }
          };
          const current = labels[status] || labels.online;
          dots.forEach(dot => {
            dot.className = 'user-presence-dot absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-surface ' + current.color + ' ' + (status === 'online' ? 'animate-pulse' : '');
          });
          const textEl = document.getElementById('usermenu-presence-text');
          if (textEl) textEl.textContent = current.text;
          // Only announce presence changes when the authenticated user menu
          // is actually rendered. Anonymous visitors have no presence UI.
          if (textEl) {
            window.showToast('Statut de présence : ' + current.text, 'info', 2000);
          }
        };

        // Tenant Context Switcher
        window.switchTenant = function(tenantId) {
          localStorage.setItem('mosaix_active_tenant', tenantId);
          const names = {
            'tenant-main': 'MosaiX Global Workspace',
            'tenant-solara': 'Solara Social Org',
            'tenant-imperia': 'Imperia Council Org'
          };
          window.showToast('Organisation active : ' + (names[tenantId] || tenantId), 'info');
        };

        // Overlay visibility helper: 'hidden' and 'flex' must never
        // coexist (same-breakpoint display conflict). JS owns both.
        window.setOverlayOpen = function(menu, btn, open) {
          if (!menu) return;
          if (open) {
            menu.classList.remove('hidden');
            menu.classList.add('flex');
          } else {
            menu.classList.add('hidden');
            menu.classList.remove('flex');
          }
          if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        };

        // Right user-menu drawer (Citadelle IAM mockup). The trigger is the
        // header pill and the mobile "Compte" item. The drawer is rendered at
        // page level, outside the header's backdrop-filter containing block.
        window.openUserMenuDrawer = function() {
          const drawer = document.getElementById('user-menu-drawer');
          const backdrop = document.getElementById('user-menu-backdrop');
          const btn = document.getElementById('user-menu-button');
          if (!drawer) return;
          drawer.classList.remove('translate-x-full', 'pointer-events-none');
          drawer.removeAttribute('inert');
          drawer.setAttribute('aria-hidden', 'false');
          if (backdrop) {
            backdrop.classList.remove('opacity-0', 'pointer-events-none');
            backdrop.classList.add('opacity-100');
          }
          if (btn) btn.setAttribute('aria-expanded', 'true');
        };

        window.closeUserMenuDrawer = function() {
          const drawer = document.getElementById('user-menu-drawer');
          const backdrop = document.getElementById('user-menu-backdrop');
          const btn = document.getElementById('user-menu-button');
          if (!drawer) return;
          drawer.classList.add('translate-x-full', 'pointer-events-none');
          drawer.setAttribute('inert', '');
          drawer.setAttribute('aria-hidden', 'true');
          if (backdrop) {
            backdrop.classList.add('opacity-0', 'pointer-events-none');
            backdrop.classList.remove('opacity-100');
          }
          if (btn) btn.setAttribute('aria-expanded', 'false');
        };

        window.toggleUserMenuDrawer = function(e) {
          if (e) e.stopPropagation();
          const drawer = document.getElementById('user-menu-drawer');
          if (!drawer) return window.toggleUserDropdown(e);
          if (drawer.getAttribute('aria-hidden') === 'true') window.openUserMenuDrawer();
          else window.closeUserMenuDrawer();
        };

        window.toggleUserMenuSpaces = function(btn) {
          const list = document.getElementById('user-menu-spaces-list');
          if (!list) return;
          const expanded = btn ? btn.getAttribute('aria-expanded') === 'true' : !list.classList.contains('hidden');
          list.classList.toggle('hidden', expanded);
          list.classList.toggle('flex', !expanded);
          if (btn) {
            btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
            const icon = btn.querySelector('.material-symbols-outlined');
            if (icon) icon.textContent = expanded ? 'expand_more' : 'expand_less';
          }
        };

        // Safe User Dropdown Toggle (legacy alias, kept for pages without the
        // right drawer; delegates to the drawer when it is mounted).
        window.toggleUserDropdown = function(e) {
          if (e) e.stopPropagation();
          const drawer = document.getElementById('user-menu-drawer');
          if (drawer) {
            if (drawer.getAttribute('aria-hidden') === 'true') window.openUserMenuDrawer();
            else window.closeUserMenuDrawer();
            return;
          }
          const menu = document.getElementById('user-menu-dropdown');
          const btn = document.getElementById('user-menu-button');
          if (menu) {
            window.setOverlayOpen(menu, btn, menu.classList.contains('hidden'));
          }
        };

        // Une seule implémentation : le contrôleur LIFO partagé prend le
        // relais dès qu'il est monté ; le repli historique reste pour les
        // pages qui n'incluent pas le panneau mobile.
        window.toggleMobileDrawer = function(e) {
          if (e) e.stopPropagation();
          if (window.__mosaixNavOverlay) return window.__mosaixNavOverlay.toggle('mobile-drawer');
          const drawer = document.getElementById('mobile-drawer');
          if (drawer) window.setOverlayOpen(drawer, null, drawer.classList.contains('hidden'));
        };

        // Navigation contextuelle mobile (sidebar secondaire du BAC actif).
        // Le rail secondaire n'est visible qu'a partir de lg : sur telephone,
        // ce panneau donne acces aux memes actions, filtrees cote serveur.
        window.toggleSecondaryNavMobile = function(open, trigger) {
          const panel = document.getElementById('secondary-nav-mobile');
          if (!panel) return;
          const shouldOpen = typeof open === 'boolean' ? open : panel.classList.contains('hidden');
          const triggerBtn = trigger || document.querySelector('[aria-controls="secondary-nav-mobile"]');
          window.setOverlayOpen(panel, triggerBtn || null, shouldOpen);
          if (shouldOpen) panel.removeAttribute('inert');
          else panel.setAttribute('inert', '');
          panel.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
        };

        // Lanceur d'applications (grille des BAC visibles, façon Google).
        window.toggleAppsLauncher = function(e) {
          if (e) e.stopPropagation();
          const panel = document.getElementById('apps-launcher-panel');
          const btn = document.querySelector('#apps-launcher > button');
          if (!panel) return;
          window.setOverlayOpen(panel, btn, panel.classList.contains('hidden'));
        };

        window.toggleMobileCreateSheet = function(e) {
          if (e) e.stopPropagation();
          if (window.__mosaixNavOverlay) return window.__mosaixNavOverlay.toggle('mobile-create-sheet');
          const sheet = document.getElementById('mobile-create-sheet');
          if (sheet) window.setOverlayOpen(sheet, null, sheet.classList.contains('hidden'));
        };

        window.toggleMobileNotificationsSheet = function(e) {
          if (e) e.stopPropagation();
          if (window.__mosaixNavOverlay) return window.__mosaixNavOverlay.toggle('mobile-notifications-sheet');
          const sheet = document.getElementById('mobile-notifications-sheet');
          if (sheet) window.setOverlayOpen(sheet, null, sheet.classList.contains('hidden'));
        };

        // Command Palette & Dev Inspector Wiring — IDs canoniques (T1/D09).
        window.openCommandPalette = function() {
          const modal = document.getElementById('mosaix-cmd-palette');
          // La palette peut ne pas être rendue sur certaines pages : dans ce
          // cas on ne verrouille surtout pas le document.
          if (!modal) return;
          if (window.__mosaixNavPalette) return window.__mosaixNavPalette.open();
          window.setOverlayOpen(modal, null, true);
          const input = document.getElementById('mosaix-cmd-input');
          if (input) setTimeout(function () { input.focus(); }, 50);
        };

        window.closeCommandPalette = function() {
          if (window.__mosaixNavPalette) return window.__mosaixNavPalette.close();
          const modal = document.getElementById('mosaix-cmd-palette');
          if (modal) window.setOverlayOpen(modal, null, false);
        };

        // Filtrage de la palette : les entrées sont rendues côté serveur,
        // aucune donnée n'est inventée côté client.
        window.filterCommandPalette = function(value) {
          const query = String(value || '').trim().toLowerCase();
          const items = Array.prototype.slice.call(
            document.querySelectorAll('#mosaix-cmd-results .cmd-item')
          );
          let visible = 0;
          items.forEach(function (item) {
            const match = !query || item.textContent.toLowerCase().indexOf(query) !== -1;
            item.classList.toggle('hidden', !match);
            if (match) visible++;
          });
          const sections = Array.prototype.slice.call(
            document.querySelectorAll('#mosaix-cmd-results [data-cmd-section]')
          );
          sections.forEach(function (section) {
            const hasVisible = section.querySelector('.cmd-item:not(.hidden)') !== null;
            section.classList.toggle('hidden', !hasVisible);
          });
          const count = document.getElementById('mosaix-cmd-count');
          if (count) count.textContent = visible + (visible > 1 ? ' résultats' : ' résultat');
          const empty = document.getElementById('mosaix-cmd-empty');
          if (empty) empty.classList.toggle('hidden', visible !== 0);
        };

        window.handleCommandPaletteKeydown = function(event) {
          const items = Array.prototype.slice.call(
            document.querySelectorAll('#mosaix-cmd-results .cmd-item:not(.hidden)')
          );
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!items.length) return;
            const current = items.indexOf(document.activeElement);
            const next = event.key === 'ArrowDown'
              ? (current + 1) % items.length
              : (current - 1 + items.length) % items.length;
            items[next].focus();
          } else if (event.key === 'Enter') {
            const active = document.activeElement;
            if (active && active.classList && active.classList.contains('cmd-item')) {
              event.preventDefault();
              active.click();
            }
          } else if (event.key === 'Escape') {
            event.preventDefault();
            window.closeCommandPalette();
          }
        };

        window.closeDevInspector = function() {
          const drawer = document.getElementById('dev-inspector-drawer');
          if (drawer) window.setOverlayOpen(drawer, null, false);
        };

        window.toggleDevInspector = function() {
          const drawer = document.getElementById('dev-inspector-drawer');
          if (drawer) window.setOverlayOpen(drawer, null, drawer.classList.contains('hidden'));
        };

        window.openFeedComposer = function() {
          window.toggleMobileCreateSheet();
          if (window.location.pathname === '/') {
            const composer = document.getElementById('composer-text');
            if (composer) {
              composer.focus();
              composer.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          } else {
            window.location.href = '/?focus=composer';
          }
        };

        // Handle Logout with confirmation
        window.handleLogout = async function() {
          const confirmed = await window.promiseConfirm(
            'Déconnexion de MosaiX',
            'Voulez-vous vraiment clore votre session de travail actuelle ?'
          );
          if (!confirmed) return;

          try {
            // Real sign-out: revokes the server session and clears the
            // __Host-mosaix_session cookie. Never the demo role switcher
            // (/api/user/switch is 403 outside demo mode and does not log out).
            await fetch('/api/auth/logout', {
              method: 'POST',
              credentials: 'same-origin',
            });
          } catch (e) {
            // Network failure: redirect anyway, the cookie may already be gone.
          }

          window.showToast('Déconnexion réussie. Redirection...', 'success');
          setTimeout(() => {
            window.location.href = '/login';
          }, 600);
        };

        // Theme Mode Engine (Light / Dark / System) with hot switching & cross-tab sync
        window.setTheme = function(mode) {
          const validMode = (mode === "light" || mode === "dark" || mode === "system") ? mode : "system";
          const html = document.documentElement;

          let effectiveMode = validMode;
          if (validMode === "system") {
            effectiveMode = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
          }

          html.setAttribute("data-theme-mode", validMode);
          html.setAttribute("data-resolved-mode", effectiveMode);

          if (effectiveMode === "dark") {
            html.classList.add("dark");
            html.classList.remove("light");
          } else {
            html.classList.remove("dark");
            html.classList.add("light");
          }

          try {
            localStorage.setItem("mosaix_theme_mode", validMode);
          } catch (e) { /* storage unavailable (private mode/quota): theme already applied above, persistence is best-effort */ }

          try {
            fetch("/api/theme?mode=" + validMode, { method: "POST" });
          } catch (e) { /* best-effort server persist: local theme + localStorage already applied, retried on next toggle */ }

          window.dispatchEvent(new CustomEvent("mosaix:theme-changed", {
            detail: { mode: validMode, effectiveMode: effectiveMode }
          }));
        };

        window.toggleThemeMode = function() {
          const current = document.documentElement.getAttribute("data-theme-mode") || "system";
          const nextMode = current === "dark" ? "light" : current === "light" ? "system" : "dark";
          window.setTheme(nextMode);
        };

        // TEMPORARY theme palette switch (preview any themes/ entry in real time).
        // Remove together with /api/theme/palette, the header selector and the
        // cookie override in start.ts.
        window.setThemePalette = function(themeId) {
          if (!themeId) return;
          fetch('/api/theme/palette?themeId=' + encodeURIComponent(themeId), {
            method: 'POST',
            credentials: 'same-origin',
          }).then(function(res) {
            if (!res.ok) throw new Error('palette switch failed');
            return res.json();
          }).then(function(data) {
            if (data && data.success && data.styleTag) {
              // Swap the full SSR theme tag (light + dark blocks + --color-*
              // mappings). Replacing only --mx-* would drop the --color-*
              // mappings that Tailwind actually consumes.
              var existing = document.getElementById('mosaix-compiled-theme');
              var holder = document.createElement('div');
              holder.innerHTML = data.styleTag;
              var next = holder.firstElementChild;
              if (next && next.textContent) {
                if (existing) {
                  existing.textContent = next.textContent;
                } else {
                  document.head.appendChild(next);
                }
              }
              // Update the selector to reflect the new active theme
              var sel = document.getElementById('mosaix-theme-palette');
              if (sel) sel.value = themeId;
              if (window.showToast) {
                window.showToast('Thème ' + themeId + ' appliqué', 'success', 2000);
              }
            } else {
              // Fallback to reload if dynamic application failed
              window.location.reload();
            }
          }).catch(function() {
            if (window.showToast) {
              window.showToast('Impossible de changer de thème', 'error');
            }
          });
        };

        (function populateThemePalette() {
          function fill() {
            var sel = document.getElementById('mosaix-theme-palette');
            if (!sel) return;
            fetch('/api/theme/palette', { credentials: 'same-origin' })
              .then(function(r) { return r.json(); })
              .then(function(data) {
                if (!data || !Array.isArray(data.themes)) return;
                sel.innerHTML = '';
                data.themes.forEach(function(t) {
                  var opt = document.createElement('option');
                  opt.value = t.id;
                  opt.textContent = t.name || t.id;
                  if (t.id === data.activeThemeId) opt.selected = true;
                  sel.appendChild(opt);
                });
              })
              .catch(function() { /* best-effort: palette list stays unpopulated, current theme unaffected */ });
          }
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', fill);
          } else {
            fill();
          }
        })();

        // System OS Dark Preference Change Listener
        if (window.matchMedia) {
          try {
            window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function() {
              const currentMode = document.documentElement.getAttribute("data-theme-mode") || localStorage.getItem("mosaix_theme_mode") || "system";
              if (currentMode === "system") {
                window.setTheme("system");
              }
            });
          } catch (e) { /* older engine without MediaQueryList.addEventListener: OS theme changes just won't re-apply live */ }
        }

        // Cross-tab theme sync
        window.addEventListener("storage", function(e) {
          if (e.key === "mosaix_theme_mode" && e.newValue) {
            window.setTheme(e.newValue);
          }
        });

        // Close dropdowns, drawer and modals on click outside or keydown
        document.addEventListener('click', function(e) {
          const drawer = document.getElementById('user-menu-drawer');
          const drawerBtn = document.getElementById('user-menu-button');
          if (drawer && drawer.getAttribute('aria-hidden') === 'false') {
            if (!drawer.contains(e.target) && (!drawerBtn || !drawerBtn.contains(e.target))) {
              window.closeUserMenuDrawer();
            }
          }
          const menu = document.getElementById('user-menu-dropdown');
          const btn = document.getElementById('user-menu-button');
          if (menu && !menu.classList.contains('hidden')) {
            if (!menu.contains(e.target) && (!btn || !btn.contains(e.target))) {
              window.setOverlayOpen(menu, btn, false);
            }
          }
          const appsPanel = document.getElementById('apps-launcher-panel');
          const appsRoot = document.getElementById('apps-launcher');
          if (appsPanel && !appsPanel.classList.contains('hidden')) {
            if (!appsRoot || !appsRoot.contains(e.target)) {
              const appsBtn = appsRoot ? appsRoot.querySelector('button') : null;
              window.setOverlayOpen(appsPanel, appsBtn, false);
            }
          }
        });

        document.addEventListener('keydown', function(e) {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            const modal = document.getElementById('mosaix-cmd-palette');
            if (modal && !modal.classList.contains('hidden')) {
              window.closeCommandPalette();
            } else {
              window.openCommandPalette();
            }
          } else if (e.key === 'Escape') {
            window.closeUserMenuDrawer();
            const menu = document.getElementById('user-menu-dropdown');
            const btn = document.getElementById('user-menu-button');
            if (menu && !menu.classList.contains('hidden')) {
              window.setOverlayOpen(menu, btn, false);
            }
            window.closeCommandPalette();
            window.closeDevInspector();
            if (typeof window.toggleAppsLauncher === 'function') {
              const appsPanel = document.getElementById('apps-launcher-panel');
              if (appsPanel && !appsPanel.classList.contains('hidden')) {
                window.toggleAppsLauncher();
              }
            }
            if (typeof window.toggleSecondaryNavMobile === 'function') {
              window.toggleSecondaryNavMobile(false);
            }
          }
        });

        // Secondary sidebar live filter
        window.filterSecondarySidebar = function(query) {
          const q = (query || '').toLowerCase().trim();
          const clearBtns = document.querySelectorAll('#secondary-sidebar-filter-clear');
          clearBtns.forEach((clearBtn) => {
            if (q) {
              clearBtn.classList.remove('hidden');
              clearBtn.classList.add('flex');
            } else {
              clearBtn.classList.add('hidden');
              clearBtn.classList.remove('flex');
            }
          });
          const container = document.getElementById('mosaix-slot-shell-sidebar-secondary');
          if (!container) return;
          const items = container.querySelectorAll('.sidebar-nav-item');
          let visibleCount = 0;
          items.forEach(item => {
            const text = (item.getAttribute('data-search') || item.textContent || '').toLowerCase();
            if (!q || text.includes(q)) {
              item.classList.remove('hidden');
              visibleCount++;
            } else {
              item.classList.add('hidden');
            }
          });
          // Sections : masquer celles sans résultat, déplier celles qui en ont.
          const groups = container.querySelectorAll('details[data-nav-group]');
          groups.forEach(group => {
            const matches = group.querySelectorAll('.sidebar-nav-item:not(.hidden)').length;
            if (q && matches === 0) {
              group.classList.add('hidden');
              return;
            }
            group.classList.remove('hidden');
            if (q) group.setAttribute('open', '');
          });
          const emptyMsg = document.getElementById('secondary-sidebar-empty-state');
          if (emptyMsg) {
            if (visibleCount === 0 && q) {
              emptyMsg.classList.remove('hidden');
            } else {
              emptyMsg.classList.add('hidden');
            }
          }
        };

        // Sections pliables de la sidebar secondaire : l'état est mémorisé par
        // groupe, et la section contenant la page courante reste toujours
        // dépliée. Sans JavaScript, les sections restent ouvertes (attribut SSR open).
        window.initSecondaryNavGroups = function() {
          const container = document.getElementById('mosaix-slot-shell-sidebar-secondary');
          if (!container) return;
          const prefix = 'mosaix_nav_group_';
          container.querySelectorAll('details[data-nav-group]').forEach(function(group) {
            const id = group.getAttribute('data-nav-group') || '';
            let collapsed = false;
            try { collapsed = window.localStorage.getItem(prefix + id) === '0'; } catch (e) { /* stockage indisponible (navigation privée) : repli déplié, état SSR conservé */ }
            if (group.querySelector('[aria-current="page"]')) collapsed = false;
            if (collapsed) group.removeAttribute('open');
            // Seul un clic utilisateur mémorise l'état : les basculements
            // programmatiques (recherche, restauration) ne polluent pas la
            // préférence.
            const summary = group.querySelector('summary');
            if (!summary) return;
            summary.addEventListener('click', function() {
              window.setTimeout(function() {
                try { window.localStorage.setItem(prefix + id, group.open ? '1' : '0'); } catch (e) { /* stockage indisponible : bascule affichée à l'écran, préférence non mémorisée */ }
              }, 0);
            });
          });
        };
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', window.initSecondaryNavGroups);
        } else {
          window.initSecondaryNavGroups();
        }

        window.clearSecondarySidebarFilter = function() {
          const input = document.getElementById('secondary-sidebar-filter');
          if (input) {
            input.value = '';
            window.filterSecondarySidebar('');
            input.focus();
          }
        };

        // Primary rail floating tooltip: single fixed container (#rail-tooltip,
        // SSR-rendered by renderPrimarySidebar). Per-item absolute tooltips
        // were removed — they overflowed the 76px rail (positioned past its
        // right edge) and produced the horizontal scroll + empty gutter. Content comes from
        // [data-rail-tip]/[data-rail-sub] via textContent (XSS-safe).
        (function initRailTooltip() {
          function hideRailTip() {
            const tip = document.getElementById('rail-tooltip');
            if (tip) {
              tip.classList.remove('rail-tip-visible');
              tip.setAttribute('aria-hidden', 'true');
            }
          }
          window.hideRailTip = hideRailTip;

          function showRailTip(anchor) {
            if (!anchor || typeof anchor.getAttribute !== 'function') return;
            const title = anchor.getAttribute('data-rail-tip');
            if (!title) return;
            // Rail masqué (mobile <md) : aucun tooltip.
            if (anchor.offsetParent === null && !anchor.getBoundingClientRect().width) return;
            const tip = document.getElementById('rail-tooltip');
            if (!tip) return;
            const sub = anchor.getAttribute('data-rail-sub') || '';
            
            requestAnimationFrame(() => {
              tip.innerHTML = '';
              const titleEl = document.createElement('span');
              titleEl.className = 'rail-tip-title';
              titleEl.textContent = title;
              tip.appendChild(titleEl);
              if (sub) {
                const subEl = document.createElement('span');
                subEl.className = 'rail-tip-sub';
                subEl.textContent = sub;
                tip.appendChild(subEl);
              }
              const rect = anchor.getBoundingClientRect();
              if (!rect.width && !rect.height) return;
              const maxLeft = Math.max(88, window.innerWidth - 232);
              tip.style.left = Math.min(rect.right + 12, maxLeft) + 'px';
              const half = 28;
              tip.style.top = Math.max(half, Math.min(rect.top + rect.height / 2, window.innerHeight - half)) + 'px';
              tip.classList.add('rail-tip-visible');
              tip.setAttribute('aria-hidden', 'false');
            });
          }

          const onMouseOver = function(e) {
            const anchor = e.target && e.target.closest ? e.target.closest('[data-rail-tip]') : null;
            if (anchor) showRailTip(anchor);
            else hideRailTip();
          };
          const onFocusIn = function(e) {
            const anchor = e.target && e.target.closest ? e.target.closest('[data-rail-tip]') : null;
            if (anchor) showRailTip(anchor);
          };
          const onKeyDown = function(e) {
            if (e.key === 'Escape') hideRailTip();
          };

          document.addEventListener('mouseover', onMouseOver, { passive: true });
          document.addEventListener('focusin', onFocusIn);
          document.addEventListener('focusout', hideRailTip);
          document.addEventListener('scroll', hideRailTip, { passive: true, capture: true });
          window.addEventListener('resize', hideRailTip, { passive: true });
          document.addEventListener('keydown', onKeyDown);

          if (!window.__mosaixCleanups) window.__mosaixCleanups = [];
          window.__mosaixCleanups.push(function() {
            document.removeEventListener('mouseover', onMouseOver);
            document.removeEventListener('focusin', onFocusIn);
            document.removeEventListener('focusout', hideRailTip);
            document.removeEventListener('scroll', hideRailTip, true);
            window.removeEventListener('resize', hideRailTip);
            document.removeEventListener('keydown', onKeyDown);
          });
        })();

        // UX-03 : le raccourci de la palette est « ⌘K » sur macOS et
        // « Ctrl+K » ailleurs. Le SSR rend « Ctrl+K » (majorité des postes) ;
        // ce normaliseur ne fait que l'adapter sur Mac.
        window.normalizeShortcutLabels = function() {
          const platform = (navigator.platform || navigator.userAgent || '');
          const isMac = /Mac|iPhone|iPad|iPod/.test(platform);
          document.querySelectorAll('[data-mosaix-shortcut="command"]').forEach(function(el) {
            el.textContent = isMac ? '⌘K' : 'Ctrl+K';
          });
        };
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', window.normalizeShortcutLabels);
        } else {
          window.normalizeShortcutLabels();
        }

        // Initialize active locale, presence status, and theme mode
        setTimeout(() => {
          const activeLocale = localStorage.getItem('mosaix_active_locale') || 'fr';
          window.setLocale(activeLocale);

          const savedStatus = localStorage.getItem('mosaix_presence_status') || 'online';
          const presenceSelect = document.getElementById('usermenu-presence-select');
          if (presenceSelect) presenceSelect.value = savedStatus;
          window.updatePresenceStatus(savedStatus);

          const savedTheme = localStorage.getItem('mosaix_theme_mode') || 'system';
          window.setTheme(savedTheme);
        }, 50);
      })();
    </script>
    ${renderMobileNavStyles()}
    <style data-mx-theme-switch>${THEME_SWITCH_CSS}</style>
    ${renderThemeSwitchClientScript()}
    ${renderMobileNavigationClientScript()}
  `;
}
