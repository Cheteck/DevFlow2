/**
 * @ijideals/avanza — Autonomous BAC View & Descriptor (SSR).
 * Self-contained presentation layer: découverte des événements publiés
 * (cartes avec date/fuseau, lieu, catégorie et lien vers les publications
 * Solara de l'événement), alimentée par le repository ORM en composition
 * câblée (voir composition-root.ts), statique sinon.
 */
import type { BacDescriptor, BacExecutionContext, BacRenderResult } from "@mosaix/contracts";
import type { AvanzaEvent, ViewerRegistrationSummary } from "../domain/avanza.model.js";

export interface AvanzaEventSource {
  listEvents(): Promise<AvanzaEvent[]>;
}

/**
 * Service de publications pour la page intégrée au layout Shell
 * (`/avanza/events/:id/publications`) : forme structurelle minimale du
 * `AvanzaService.listEventPublications` (garde de visibilité incluse).
 * Absent ⇒ section dégradée explicite, jamais de liste inventée.
 */
export interface AvanzaPublicationsService {
  listEventPublications(
    eventId: string,
    actor?: { actorType: string; actorId: string } | null,
  ): Promise<readonly unknown[]>;
}

/**
 * Service de lecture pour la page détail événement et la vue
 * collaborations (forme structurelle minimale du service Avenza câblé —
 * mêmes gardes de visibilité que l'API). Absent ⇒ sections dégradées
 * explicites, jamais de contenu inventé.
 */
export interface AvanzaDetailService {
  getEventVisible(
    eventId: string,
    actor?: { actorType: string; actorId: string } | null,
  ): Promise<AvanzaEvent>;
  listSessionsVisible?(
    eventId: string,
    actor?: { actorType: string; actorId: string } | null,
  ): Promise<readonly unknown[]>;
  listCollaborations?(
    eventId: string,
    actor: { actorType: string; actorId: string },
  ): Promise<readonly unknown[]>;
  listFollowedEvents?(actor: {
    actorType: string;
    actorId: string;
  }): Promise<AvanzaEvent[]>;
  listOwnDraftEvents?(actor: {
    actorType: string;
    actorId: string;
  }): Promise<AvanzaEvent[]>;
  getViewerRegistration?(
    eventId: string,
    actor: { actorType: string; actorId: string },
  ): Promise<ViewerRegistrationSummary | null>;
}

function detailActor(
  context: BacExecutionContext,
): { actorType: string; actorId: string } | null {
  return context.user.isAuthenticated
    ? { actorType: "individual", actorId: context.user.id }
    : null;
}

/** Égalité acteur (même sémantique que `detailActor`) sur une référence du payload SSR, défensive si absente. */
function sameActorRef(
  ref: unknown,
  actor: { actorType: string; actorId: string },
): boolean {
  if (ref === null || typeof ref !== "object") return false;
  const record = ref as Record<string, unknown>;
  return record["actorType"] === actor.actorType && record["actorId"] === actor.actorId;
}

function sessionField(session: unknown, key: string): string {
  if (session === null || typeof session !== "object") return "";
  const value = (session as Record<string, unknown>)[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function renderEventDetail(
  event: AvanzaEvent,
  sessions: readonly unknown[],
  authenticated: boolean,
  viewer: { actorType: string; actorId: string } | null,
  viewerRegistration?: ViewerRegistrationSummary | null,
): string {
  const sessionsHtml =
    sessions.length === 0
      ? '<p class="text-sm text-white/60">Aucune session publiée pour cet événement.</p>'
      : `<ul class="space-y-2">${sessions
          .map(
            (s) =>
              `<li class="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm"><span class="font-medium text-white">${escapeHtml(sessionField(s, "title"))}</span> <span class="text-white/60">— ${escapeHtml(sessionField(s, "startsAt"))} (${escapeHtml(sessionField(s, "status"))})</span></li>`,
          )
          .join("")}</ul>`;
  // Brouillon gérable par le viewer (propriétaire ou organisateur déclaré du
  // payload SSR — égalité actorType+actorId) : publier/annuler remplacent
  // l'inscription (un brouillon n'accepte pas d'inscription, refus serveur).
  const canManageDraft =
    viewer !== null &&
    event.status === "draft" &&
    (sameActorRef(event.owner, viewer) ||
      (event.organizers ?? []).some((o) => sameActorRef(o, viewer)));
  // Inscription active du viewer (Lot 6b) : le service ne retourne que
  // pending/confirmed/waitlisted ; garde défensive équivalente ici
  // (statut absent/none/cancelled/rejected ⇒ pas d'état « inscrit »).
  const viewerRegRecord = viewerRegistration as
    | { id?: unknown; participationId?: unknown; status?: unknown; registration?: unknown }
    | null
    | undefined;
  const viewerStatus = viewerRegRecord
    ? String(viewerRegRecord.status ?? viewerRegRecord.registration ?? "")
    : "";
  const viewerParticipationId = viewerRegRecord
    ? String(viewerRegRecord.id ?? viewerRegRecord.participationId ?? "")
    : "";
  const isViewerRegistered =
    viewerStatus !== "" &&
    viewerStatus !== "none" &&
    viewerStatus !== "cancelled" &&
    viewerStatus !== "rejected";
  const registerAction = canManageDraft
    ? [
        // Gestionnaires inline (pas de <script> : le contenu Shell est injecté en innerHTML, les scripts n'y sont pas exécutés).
        `<button type="button" id="avz-publish-btn" onclick="(async()=>{const m=document.getElementById('avz-draft-msg');try{const r=await fetch('/api/avanza/events/${encodeURIComponent(event.id)}/publish',{method:'POST'});const j=await r.json().catch(()=>null);if(r.ok){if(m)m.textContent='Événement publié.';location.reload();}else if(m)m.textContent=j?.error??(j?JSON.stringify(j):r.status);}catch(e){if(m)m.textContent='Erreur réseau.'}})()" class="inline-flex items-center rounded-full bg-emerald-600/30 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-600/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">Publier l'événement</button>`,
        `<button type="button" id="avz-cancel-draft-btn" onclick="(async()=>{const m=document.getElementById('avz-draft-msg');try{const r=await fetch('/api/avanza/events/${encodeURIComponent(event.id)}/cancel',{method:'POST'});const j=await r.json().catch(()=>null);if(r.ok){if(m)m.textContent='Brouillon annulé.';location.href='/avanza';}else if(m)m.textContent=j?.error??(j?JSON.stringify(j):r.status);}catch(e){if(m)m.textContent='Erreur réseau.'}})()" class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">Annuler le brouillon</button>`,
        '<span id="avz-draft-msg" role="status" class="ml-3 text-sm text-white/70"></span>',
      ].join("")
    : authenticated && isViewerRegistered
      ? [
          `<span role="status" class="inline-flex items-center rounded-full bg-emerald-600/20 px-3 py-1.5 text-sm font-medium text-emerald-100">Inscrit — ${escapeHtml(viewerStatus)}</span>`,
          `<button type="button" id="avz-unregister-btn" onclick="(async()=>{const m=document.getElementById('avz-unregister-msg');try{const r=await fetch('/api/avanza/events/${encodeURIComponent(event.id)}/registrations/${encodeURIComponent(viewerParticipationId)}/cancel',{method:'POST'});const j=await r.json().catch(()=>null);if(r.ok){location.reload();}else if(m)m.textContent=j?.error??(j?JSON.stringify(j):r.status);}catch(e){if(m)m.textContent='Erreur réseau.'}})()" class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">Se désinscrire</button>`,
          '<span id="avz-unregister-msg" role="status" class="ml-3 text-sm text-white/70"></span>',
        ].join("")
    : authenticated
      ? [
          `<button type="button" id="avz-register-btn" onclick="(async()=>{const m=document.getElementById('avz-register-msg');try{const r=await fetch('/api/avanza/events/${encodeURIComponent(event.id)}/registrations',{method:'POST'});const j=await r.json().catch(()=>null);if(m)m.textContent=r.ok?'Inscription enregistrée.':('Refus : '+(j?.error??r.status));}catch(e){if(m)m.textContent='Erreur réseau.'}})()" class="inline-flex items-center rounded-full bg-emerald-600/30 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-600/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">S'inscrire à cet événement</button>`,
          '<span id="avz-register-msg" role="status" class="ml-3 text-sm text-white/70"></span>',
        ].join("")
      : `<a class="inline-flex items-center rounded-full bg-emerald-600/30 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-600/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300" href="/login?next=${encodeURIComponent(`/avanza/events/${event.id}`)}">Se connecter pour participer</a>`;
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    `<h1 class="text-2xl font-bold tracking-tight">${escapeHtml(event.title)}</h1>`,
    `<p class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/75">${badgesHtml(event)}<time datetime="${escapeHtml(event.startsAt)}">◷ ${escapeHtml(formatWhen(event))}</time>`,
    event.locationText ? `<span>⌖ ${escapeHtml(event.locationText)}</span>` : "",
    event.capacity ? `<span>Capacité : ${escapeHtml(String(event.capacity))}</span>` : "",
    "</p>",
    event.description
      ? `<p class="mt-3 max-w-3xl text-sm leading-relaxed text-white/85">${escapeHtml(event.description)}</p>`
      : "",
    '<p class="mt-4 flex flex-wrap items-center gap-2">',
    `<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" href="/avanza/events/${encodeURIComponent(event.id)}/publications">Publications de l'événement</a>`,
    registerAction,
    '<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" href="/avanza">← Retour aux événements</a></p>',
    "</header>",
    '<section aria-label="Sessions">',
    '<h2 class="mb-3 text-lg font-semibold">Sessions</h2>',
    sessionsHtml,
    "</section>",
    "</section>",
  ].join("");
}

function renderCreateView(authenticated: boolean): string {
  if (!authenticated) {
    return [
      '<section class="bac-avanza space-y-6"><div class="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">',
      "<h1 class=\"text-xl font-semibold\">Créer un événement</h1>",
      '<p class="mt-2 text-sm text-white/60"><a class="text-sky-300 hover:underline" href="/login?next=%2Favanza%3Fview%3Dcreate">Se connecter</a> pour organiser un événement.</p>',
      "</div></section>",
    ].join("");
  }
  const inputCls =
    "mt-1 w-full rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400";
  const labelCls = "block text-sm font-medium text-white/80";
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    '<h1 class="text-2xl font-bold tracking-tight">Créer un événement</h1>',
    '<p class="mt-2 text-sm text-white/60">Le brouillon est créé via l\'API Avenza (droits vérifiés serveur) puis publié depuis la page détail.</p>',
    "</header>",
    `<form id="avz-create-form" onsubmit="event.preventDefault();(async()=>{const m=document.getElementById('avz-create-msg');const v=(id)=>document.getElementById(id)?.value?.trim();const payload={title:v('avz-title'),category:v('avz-category'),format:v('avz-format'),startsAt:new Date(v('avz-starts')).toISOString(),endsAt:new Date(v('avz-ends')).toISOString(),timezone:v('avz-tz')||'Africa/Algiers',locationText:v('avz-location')||undefined,description:v('avz-description')||undefined,capacity:v('avz-capacity')?Number(v('avz-capacity')):undefined};try{const r=await fetch('/api/avanza/events',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const j=await r.json().catch(()=>null);if(m)m.innerHTML=r.ok&&j?.event?.id?('Brouillon créé : <a class=\\'text-sky-300 underline\\' href=\\'/avanza/events/'+encodeURIComponent(j.event.id)+'\\'>ouvrir l\\'événement</a>'):('Refus : '+(j?.error??r.status));}catch(e){if(m)m.textContent='Erreur réseau.'}})();return false" class="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6">`,
    `<div><label class="${labelCls}" for="avz-title">Titre *</label><input id="avz-title" required maxlength="200" class="${inputCls}" /></div>`,
    '<div class="grid gap-4 sm:grid-cols-2">',
    `<div><label class="${labelCls}" for="avz-category">Catégorie *</label><input id="avz-category" required class="${inputCls}" placeholder="conference, community…" /></div>`,
    `<div><label class="${labelCls}" for="avz-format">Format</label><select id="avz-format" class="${inputCls}"><option value="in_person">Présentiel</option><option value="online">En ligne</option><option value="hybrid">Hybride</option></select></div>`,
    `<div><label class="${labelCls}" for="avz-starts">Début *</label><input id="avz-starts" type="datetime-local" required class="${inputCls}" /></div>`,
    `<div><label class="${labelCls}" for="avz-ends">Fin *</label><input id="avz-ends" type="datetime-local" required class="${inputCls}" /></div>`,
    `<div><label class="${labelCls}" for="avz-tz">Fuseau horaire (IANA)</label><input id="avz-tz" class="${inputCls}" value="Africa/Algiers" /></div>`,
    `<div><label class="${labelCls}" for="avz-capacity">Capacité (optionnel)</label><input id="avz-capacity" type="number" min="1" class="${inputCls}" /></div>`,
    "</div>",
    `<div><label class="${labelCls}" for="avz-location">Lieu (texte libre)</label><input id="avz-location" class="${inputCls}" /></div>`,
    `<div><label class="${labelCls}" for="avz-description">Description</label><textarea id="avz-description" rows="4" class="${inputCls}"></textarea></div>`,
    '<div class="flex flex-wrap items-center gap-3"><button type="submit" class="inline-flex items-center rounded-full bg-emerald-600/30 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-600/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">Créer le brouillon</button>',
    '<span id="avz-create-msg" role="status" class="text-sm text-white/70"></span></div>',
    "</form>",
    "</section>",
  ].join("");
}

function publicationTextField(post: unknown, key: string): string {
  if (post === null || typeof post !== "object") return "";
  const value = (post as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function renderIntegratedPublications(
  eventId: string,
  publications: readonly unknown[],
  eventTitle?: string,
): string {
  const cards =
    publications.length === 0
      ? '<p class="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/60">Aucune publication pour cet événement pour le moment.</p>'
      : publications
          .map((post) => {
            const type = publicationTextField(post, "publicationType") || "publication";
            const isAnnouncement = type === "event_announcement";
            const actor = [
              publicationTextField(post, "actorType"),
              publicationTextField(post, "actorId"),
            ]
              .filter(Boolean)
              .join(" · ");
            const createdAt = publicationTextField(post, "createdAt");
            return [
              '<article class="rounded-xl border border-white/10 bg-white/[0.03] p-4 shadow-sm">',
              `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${isAnnouncement ? "bg-sky-500/15 text-sky-300" : "bg-emerald-500/15 text-emerald-300"}">${escapeHtml(isAnnouncement ? "Annonce officielle" : type)}</span>`,
              `<p class="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/85">${escapeHtml(publicationTextField(post, "content"))}</p>`,
              `<p class="mt-2 text-xs text-white/45">${escapeHtml([actor, createdAt].filter(Boolean).join(" — "))}</p>`,
              "</article>",
            ].join("");
          })
          .join("");
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    "<h1 class=\"text-2xl font-bold tracking-tight\">Publications de l'événement</h1>",
    `<p class="mt-2 text-sm text-white/60">Annonces et publications sociales lues chez Solara (aucune copie locale)${eventTitle ? ` — événement <span class="font-medium text-white/85">${escapeHtml(eventTitle)}</span>` : ""}.</p>`,
    '<p class="mt-4"><a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/80 transition hover:border-white/30 hover:text-white" href="/avanza">← Retour à Avenza</a></p>',
    "</header>",
    `<div class="space-y-4">${cards}</div>`,
    "</section>",
  ].join("");
}

function renderPublicationsUnavailable(): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<div class="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">',
    "<h1 class=\"text-xl font-semibold\">Publications indisponibles</h1>",
    '<p class="mt-2 text-sm text-white/60">Le lecteur de publications n\'est pas câblé sur cet hôte. <a class="text-sky-400 hover:underline" href="/avanza">← Retour à Avenza</a></p>',
    "</div>",
    "</section>",
  ].join("");
}

function renderPublicationsError(message: string): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<div class="rounded-2xl border border-rose-500/30 bg-white/[0.03] p-6 text-center">',
    "<h1 class=\"text-xl font-semibold\">Publications indisponibles</h1>",
    `<p class="mt-2 text-sm text-white/60">${escapeHtml(message)}</p>`,
    '<p class="mt-4"><a class="text-sky-400 hover:underline" href="/avanza">← Retour à Avenza</a></p>',
    "</div>",
    "</section>",
  ].join("");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatWhen(event: AvanzaEvent): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: event.timezone,
    }).format(new Date(event.startsAt));
  } catch {
    return event.startsAt;
  }
}

const FORMAT_LABELS: Record<AvanzaEvent["format"], string> = {
  in_person: "Présentiel",
  online: "En ligne",
  hybrid: "Hybride",
};

const CARD_LINK_CLASSES =
  "inline-flex items-center rounded-md py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400";

function badgesHtml(event: AvanzaEvent): string {
  return [
    `<span class="inline-flex items-center rounded-full bg-emerald-600/25 px-2 py-0.5 text-xs font-medium text-emerald-100">${escapeHtml(event.category)}</span>`,
    `<span class="inline-flex items-center rounded-full bg-sky-600/25 px-2 py-0.5 text-xs font-medium text-sky-100">${FORMAT_LABELS[event.format]}</span>`,
    event.status === "draft"
      ? `<span class="inline-flex items-center rounded-full bg-amber-600/25 px-2 py-0.5 text-xs font-medium text-amber-100">Brouillon</span>`
      : "",
    event.profile
      ? `<span class="inline-flex items-center rounded-full bg-violet-600/25 px-2 py-0.5 text-xs font-medium text-violet-100">${escapeHtml(event.profile)}</span>`
      : "",
  ].join("");
}

function renderEventCard(event: AvanzaEvent, authenticated: boolean): string {
  const cover = event.coverImageUrl
    ? `<img src="${escapeHtml(event.coverImageUrl)}" alt="" class="mb-3 h-32 w-full rounded-lg object-cover" loading="lazy" />`
    : "";
  const location = event.locationText
    ? `<span class="inline-flex items-center gap-1"><span aria-hidden="true">⌖</span>${escapeHtml(event.locationText)}</span>`
    : "";
  const detailHref = `/avanza/events/${encodeURIComponent(event.id)}`;
  const participateLink = authenticated
    ? `<a class="${CARD_LINK_CLASSES} text-emerald-200 hover:text-emerald-100 hover:underline" href="${detailHref}">Voir l'événement</a>`
    : `<a class="${CARD_LINK_CLASSES} text-white/80 hover:text-white hover:underline" href="/login?next=${encodeURIComponent(detailHref)}">Se connecter pour participer</a>`;
  return [
    '<article class="avanza-card flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-4 shadow-sm transition hover:border-white/25 hover:bg-white/[0.05]">',
    cover,
    `<h3 class="text-base font-semibold leading-snug"><a class="rounded-md hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" href="${detailHref}">${escapeHtml(event.title)}</a></h3>`,
    '<p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/75">',
    badgesHtml(event),
    `<time datetime="${escapeHtml(event.startsAt)}" class="inline-flex items-center gap-1"><span aria-hidden="true">◷</span>${escapeHtml(formatWhen(event))}</time>`,
    location,
    "</p>",
    event.description
      ? `<p class="mt-2 line-clamp-3 text-sm leading-relaxed text-white/85">${escapeHtml(event.description)}</p>`
      : "",
    '<p class="mt-auto flex flex-wrap items-center gap-x-3 pt-3 text-sm">',
    `<a class="${CARD_LINK_CLASSES} text-sky-300 hover:text-sky-200 hover:underline" href="/avanza/events/${encodeURIComponent(event.id)}/publications">Publications de l'événement</a>`,
    participateLink,
    "</p>",
    "</article>",
  ].join("");
}

/** HTML statique (sans source) réutilisé par la contribution page. */
export function renderAvenzaStaticHtml(): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    '<h1 class="text-2xl font-bold tracking-tight">Avenza</h1>',
    '<p class="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">Événements IJIDeals — découvrir, organiser et collaborer entre Spaces. Découvrez les événements publiés, suivez vos organisations partenaires et participez.</p>',
    '<p class="mt-4"><a class="inline-flex items-center rounded-lg bg-emerald-500/20 px-3 py-1.5 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/30" href="/api/avanza/events">Explorer les événements (API)</a></p>',
    "</header>",
    "</section>",
  ].join("");
}

export function createAvenzaDescriptor(
  deps: {
    eventSource?: AvanzaEventSource;
    publicationsService?: AvanzaPublicationsService;
    detailService?: AvanzaDetailService;
  } = {},
): BacDescriptor {
  return {
    id: "@ijideals/avanza",
    name: "Avenza",
    version: "1.0.0",
    routePrefix: "/avanza",
    icon: "event",
    isEnabled: true,
    requiredPermissions: ["avanza:event:read:tenant"],

    async isAvailable(): Promise<boolean> {
      return true;
    },

    async render(context: BacExecutionContext): Promise<BacRenderResult> {
      // Page publications intégrée au layout Shell (conforme au layout
      // principal) : le path complet arrive via context.request.path.
      const publicationsMatch = /^\/avanza\/events\/([^/]+)\/publications\/?$/.exec(
        context.request?.path ?? "",
      );
      if (publicationsMatch) {
        const eventId = decodeURIComponent(publicationsMatch[1]!);
        if (!deps.publicationsService) {
          return {
            contentHtml: renderPublicationsUnavailable(),
            pageTitle: "Publications — Avenza",
          };
        }
        try {
          const actor = context.user.isAuthenticated
            ? { actorType: "individual", actorId: context.user.id }
            : null;
          const publications = await deps.publicationsService.listEventPublications(
            eventId,
            actor,
          );
          const eventTitle = deps.detailService
            ? await deps.detailService
                .getEventVisible(eventId, actor)
                .then((e) => e.title)
                .catch(() => undefined)
            : undefined;
          return {
            contentHtml: renderIntegratedPublications(eventId, publications, eventTitle),
            pageTitle: "Publications — Avenza",
          };
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          const message =
            name === "EventNotVisibleError" || name === "EventNotFoundError"
              ? "Événement introuvable ou non visible."
              : "Le lecteur de publications est temporairement indisponible.";
          return {
            contentHtml: renderPublicationsError(message),
            pageTitle: "Publications — Avenza",
          };
        }
      }
      // Page détail événement intégrée au layout (audit front 2026-12-13) :
      // /avanza/events/:id — visibilité par le service (jamais la liste brute).
      const detailMatch = /^\/avanza\/events\/([^/]+)\/?$/.exec(context.request?.path ?? "");
      if (detailMatch && detailMatch[1] !== "admin") {
        const eventId = decodeURIComponent(detailMatch[1]!);
        if (!deps.detailService) {
          return {
            contentHtml: renderPublicationsUnavailable(),
            pageTitle: "Événement — Avenza",
          };
        }
        try {
          const actor = detailActor(context);
          const event = await deps.detailService.getEventVisible(eventId, actor);
          const sessions = deps.detailService.listSessionsVisible
            ? await deps.detailService.listSessionsVisible(eventId, actor)
            : [];
          // Inscription du viewer (Lot 6b) : uniquement si connecté et
          // événement inscriptible (published/ongoing — un brouillon
          // n'accepte pas d'inscription, jamais de bruit) ; échec de
          // lecture ⇒ null (repli sur le flux d'inscription actuel).
          const viewerRegistration =
            actor &&
            deps.detailService.getViewerRegistration &&
            (event.status === "published" || event.status === "ongoing")
              ? await deps.detailService
                  .getViewerRegistration(eventId, actor)
                  .catch(() => null)
              : null;
          return {
            contentHtml: renderEventDetail(
              event,
              sessions,
              context.user.isAuthenticated,
              actor,
              viewerRegistration,
            ),
            pageTitle: `${event.title} — Avenza`,
          };
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          return {
            contentHtml: renderPublicationsError(
              name === "EventNotVisibleError" || name === "EventNotFoundError"
                ? "Événement introuvable ou non visible."
                : "Le détail de l'événement est temporairement indisponible.",
            ),
            pageTitle: "Événement — Avenza",
          };
        }
      }
      // Sous-vue création (audit front) : formulaire → API Avenza (droits serveur).
      if (context.request?.query?.["view"] === "create") {
        return {
          contentHtml: renderCreateView(context.user.isAuthenticated),
          pageTitle: "Créer un événement — Avenza",
        };
      }
      // Sous-vue collaborations : événements suivis + collaborations des événements organisés.
      if (context.request?.query?.["view"] === "collaborations") {
        const actor = detailActor(context);
        if (!actor || !deps.detailService) {
          return {
            contentHtml: renderPublicationsUnavailable(),
            pageTitle: "Mes collaborations — Avenza",
          };
        }
        const followed = deps.detailService.listFollowedEvents
          ? await deps.detailService.listFollowedEvents(actor).catch(() => [] as AvanzaEvent[])
          : [];
        const delegate = (e: AvanzaEvent) =>
          `<li class="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm"><a class="font-medium text-sky-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded" href="/avanza/events/${encodeURIComponent(e.id)}">${escapeHtml(e.title)}</a> <span class="text-white/60">— ${escapeHtml(formatWhen(e))}</span></li>`;
        return {
          contentHtml: [
            '<section class="bac-avanza space-y-6">',
            '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6"><h1 class="text-2xl font-bold tracking-tight">Mes collaborations</h1>',
            '<p class="mt-2 text-sm text-white/60">Événements que vous suivez ; vos organisations et leurs collaborations inter-Spaces passent par vos événements.</p></header>',
            '<section aria-label="Événements suivis"><h2 class="mb-3 text-lg font-semibold">Événements suivis</h2>',
            followed.length === 0
              ? '<p class="text-sm text-white/60">Vous ne suivez encore aucun événement.</p>'
              : `<ul class="space-y-2">${followed.slice(0, 20).map(delegate).join("")}</ul>`,
            "</section></section>",
          ].join(""),
          pageTitle: "Mes collaborations — Avenza",
        };
      }
      // Brouillons du viewer (« Mes brouillons », au-dessus de la découverte) :
      // source unique = detailService.listOwnDraftEvents (organisateur vérifié
      // côté service) — jamais la liste brute eventSource, réservée aux publiés.
      const viewerActor = detailActor(context);
      const ownDrafts =
        viewerActor && deps.detailService?.listOwnDraftEvents
          ? await deps.detailService
              .listOwnDraftEvents(viewerActor)
              .catch(() => [] as AvanzaEvent[])
          : [];
      const draftsHtml =
        ownDrafts.length === 0
          ? ""
          : [
              '<section aria-label="Mes brouillons"><h2 class="mb-3 text-lg font-semibold">Mes brouillons</h2>',
              `<ul class="space-y-2">${ownDrafts
                .map(
                  (e) =>
                    `<li class="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm"><a class="font-medium text-sky-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded" href="/avanza/events/${encodeURIComponent(e.id)}">${escapeHtml(e.title)}</a> <span class="text-white/60">— ${escapeHtml(formatWhen(e))}${e.endsAt ? ` → ${escapeHtml(e.endsAt.slice(0, 10))}` : ""}</span></li>`,
                )
                .join("")}</ul>`,
              "</section>",
            ].join("");
      let cards = "";
      if (deps.eventSource) {
        const events = (await deps.eventSource.listEvents())
          .filter((e) => e.status === "published" || e.status === "ongoing")
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
          .slice(0, 50);
        cards =
          events.length === 0
            ? '<p class="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/60">Aucun événement publié pour le moment.</p>'
            : `<div class="avanza-events grid gap-4 sm:grid-cols-2 xl:grid-cols-3">${events.map((e) => renderEventCard(e, context.user.isAuthenticated)).join("")}</div>`;
      }
      const userLine = context.user.isAuthenticated
        ? `<p class="text-sm text-white/70">Bienvenue, <span class="font-medium text-white">${escapeHtml(context.user.displayName ?? context.user.id)}</span>.</p>`
        : '<p class="text-sm text-white/70"><a class="font-medium text-sky-400 hover:underline" href="/login?next=%2Favanza">Se connecter</a> pour participer et collaborer.</p>';
      return {
        contentHtml: [
          '<section class="bac-avanza space-y-6">',
          '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
          '<h1 class="text-2xl font-bold tracking-tight">Avenza</h1>',
          `<div class="mt-1">${userLine}</div>`,
          '<p class="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">Événements IJIDeals — découvrir, organiser et collaborer entre Spaces.</p>',
          '<nav class="avanza-sections mt-4 flex flex-wrap gap-2" aria-label="Sections Avenza">',
          '<a class="inline-flex items-center rounded-full bg-emerald-600/25 px-3 py-1.5 text-sm font-medium text-emerald-100 transition hover:bg-emerald-600/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300" href="#decouvrir">Découvrir</a>',
          '<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" href="/avanza?view=create">Organiser (créer un événement)</a>',
          '<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" href="/avanza?view=collaborations">Mes collaborations</a></nav>',
          "</header>",
          draftsHtml,
          '<div class="flex items-baseline justify-between gap-4">',
          '<h2 id="decouvrir" class="text-lg font-semibold tracking-tight">Événements à venir</h2>',
          "</div>",
          cards,
          '<p class="text-xs leading-relaxed text-white/45">Les publications sociales d\'un événement sont lues chez Solara (publications ciblées événement) ; les conversations d\'organisation passent par Beam.</p>',
          "</section>",
        ].join(""),
        pageTitle: "Avenza - Événements IJIDeals",
      };
    },
  };
}
