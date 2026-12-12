/**
 * Home page honesty guard (Lot 5 / B-06 / B-07) : aucun contrôle factice
 * sur la page d'accueil servie.
 * - Média : vrai sélecteur de fichier + upload `/api/solara/media/upload`,
 *   `mediaUrls` joint à la publication (patron du composer Solara).
 * - Sondage : désactivé explicite (« Bientôt disponible »), jamais cliquable.
 * - Message : focus réel sur le textarea du composer.
 * - Tendances : liens réels `/search?q=…`, aucun compteur fabriqué.
 * - Fil : publications SSR rendues en lecture seule (lien /solara, aucun
 *   bouton mort) ou état vide explicite + chargement client du fil Solara.
 */

import { describe, it, expect } from "vitest";
import { renderHomePage } from "./home-page.js";
import { USER_PROFILES } from "../profiles.js";
import type { FeedPost } from "../feed-store.js";

const MEMBER = USER_PROFILES.member;

function renderWith(feedPosts: FeedPost[]): string {
  return renderHomePage({
    activeMode: "dark",
    sharedStyles: ".x{}",
    currentUser: MEMBER,
    currentSpace: null,
    feedPosts,
    widgetsHtml: "",
  });
}

function makePost(overrides: Partial<FeedPost> = {}): FeedPost {
  return {
    id: "post-1",
    author: "Awa Diallo",
    authorRole: "Membre",
    authorAvatar: "A",
    bacSource: "Solara",
    content: "Bonjour le réseau, première publication.",
    timestamp: "12/12/2026, 10:00",
    likes: 3,
    ...overrides,
  };
}

describe("home page — composer honnête (B-06)", () => {
  const html = renderWith([]);

  it("Média : sélecteur de fichier réel borné + upload immédiat", () => {
    expect(html).toContain('type="file" id="composer-file"');
    expect(html).toContain(
      'accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,application/pdf"',
    );
    expect(html).toMatch(/id="composer-media-btn"[^>]*title="Joindre un média"/);
    expect(html).not.toMatch(/id="composer-media-btn"[^>]*disabled/);
    expect(html).toContain("homeFileInput.click()");
    expect(html).toContain("fetch('/api/solara/media/upload'");
    expect(html).toContain("payload.mediaUrls = [homeAttachedMedia.url]");
    // Aperçu + retrait + erreur affichée, nettoyage orphelin.
    expect(html).toContain('id="composer-attachment-img"');
    expect(html).toContain('aria-label="Retirer la pièce jointe"');
    expect(html).toContain("Échec de l'envoi du média");
    expect(html).toContain("'/api/solara/media/' + encodeURIComponent(assetId)");
    expect(html).toContain("{ method: 'DELETE' }");
    expect(html).toContain("homeClearAttachment(true)");
  });

  it("Sondage : désactivé explicite, aucune fausse interactivité", () => {
    expect(html).toContain(
      '<button type="button" disabled aria-disabled="true" title="Bientôt disponible"',
    );
    expect(html).toContain("cursor-not-allowed opacity-50");
    expect(html).not.toContain('title="Créer un sondage"');
  });

  it("Message : focus réel sur le textarea du composer", () => {
    expect(html).toMatch(
      /id="composer-message-btn"[^>]*onclick="[^"]*getElementById\('composer-text'\)[^"]*\.focus\(\)/,
    );
  });

  it("le script client émis est du JavaScript syntaxiquement valide", () => {
    const start = html.indexOf("// Theme switcher buttons");
    const end = html.indexOf("</script>", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const script = html.slice(start, end);
    expect(() => new Function(script)).not.toThrow();
  });

  it("Publication : carte insérée en tête du fil, sans rechargement", () => {
    const script = html.slice(html.indexOf("async function publishPost"));
    expect(script).toContain("fetch('/api/solara/posts'");
    expect(script).toContain("prependHomeFeedCard(");
    expect(script).not.toContain("location.reload");
  });
});

describe("home page — actions rapides réelles (B-15)", () => {
  const html = renderWith([]);

  it("le sheet de création mobile pointe vers des surfaces réelles, jamais les anciens paramètres morts", () => {
    expect(html).toContain('href="/spaces?view=new"');
    expect(html).toContain('href="/portfolio?view=all"');
    expect(html).toContain('href="/beam?view=channels"');
    expect(html).toContain('href="/booking"');
    expect(html).toContain('href="/imperia?tab=policies"');
    // Les anciens hrefs morts (?action=/?admin= ignorés par les BAC) ne reviennent pas.
    expect(html).not.toContain("action=create");
    expect(html).not.toContain("admin=new");
    expect(html).not.toContain("action=book");
    expect(html).not.toContain("imperia?action=new");
    // Libellés honnêtes : aucune création Portfolio ni vote Imperia promis.
    expect(html).not.toContain("Ajouter une Création");
    expect(html).not.toContain("Proposer un Vote");
  });
});

describe("home page — tendances honnêtes", () => {
  const html = renderWith([]);

  it("rend les tendances comme liens de recherche réels", () => {
    expect(html).toContain('<a href="/search?q=ImperiaVote"');
    expect(html).toContain('<a href="/search?q=Solara"');
  });

  it("ne montre aucun compteur fabriqué", () => {
    expect(html).not.toContain("pulses");
    expect(html).not.toContain("12.5k");
    expect(html).not.toContain("8.2k");
  });
});

describe("home page — fil récent (B-07)", () => {
  it("sans publication fournie : état vide explicite + lecture du fil Solara", () => {
    const html = renderWith([]);
    expect(html).toContain('id="home-feed-empty"');
    expect(html).toContain(
      "Aucun message pour le moment — publiez le premier",
    );
    // Le pipeline passe feedPosts: [] : le fil réel est chargé côté client.
    expect(html).toContain(
      "fetch('/api/solara/feed?mode=chronological&limit=5&sponsored=false')",
    );
    expect(html).toContain('href="/solara" id="home-feed-view-all" hidden');
    expect(html).toContain("Voir tout le fil");
  });

  it("avec publications : 5 cartes lecture seule, lien /solara, aucun bouton mort", () => {
    const posts = Array.from({ length: 6 }, (_, i) =>
      makePost({ id: `post-${i + 1}`, content: `Publication numéro ${i + 1}` }),
    );
    const html = renderWith(posts);

    // `data-home-feed-post>` : l'attribut SSR nu (le JS client contient
    // aussi la chaîne dans querySelector/setAttribute, hors comptage).
    expect(html.match(/data-home-feed-post>/g)?.length).toBe(5);
    expect(html).toContain("Awa Diallo");
    expect(html).toContain("Publication numéro 1");
    expect(html).not.toContain("Publication numéro 6");
    expect(html).toContain('href="/solara" id="home-feed-view-all"');
    expect(html).toContain("Voir tout le fil");
    expect(html).toContain("Voir sur Solara");
    // Aucun des anciens contrôles factices du fil.
    expect(html).not.toContain("likePost(");
    expect(html).not.toContain(">Commenter<");
    expect(html).not.toContain(">Partager<");
    expect(html).not.toContain('id="home-feed-empty"');
  });

  it("échappe le contenu et l'auteur des publications", () => {
    const html = renderWith([
      makePost({
        author: "<script>alert(1)</script>",
        content: "<img src=x onerror=alert(2)> texte",
      }),
    ]);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x onerror=alert(2)>");
    expect(html).toContain("&lt;script&gt;");
  });
});
