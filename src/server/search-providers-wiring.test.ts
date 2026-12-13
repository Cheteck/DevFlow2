/**
 * Validation défensive des hits providers : un kernel déviant ne peut ni
 * injecter d'URL externe, ni livrer des hits d'un autre BAC, ni casser la page.
 */
import { describe, expect, it } from "vitest";
import { validateSearchHits } from "./search-providers-wiring.js";

describe("validateSearchHits", () => {
  it("garde les hits valides du BAC et rejette le reste", () => {
    const hits = validateSearchHits(
      [
        { id: "s1", kind: "spaces.space", label: "Atelier", href: "/spaces?view=profile&space=atelier" },
        { id: "s2", kind: "solara.profile", label: "Mauvais BAC" },
        { id: "", kind: "spaces.space", label: "Sans id" },
        { id: "s3", kind: "spaces.space", label: "   " },
        { id: "s4", kind: "spaces.space", label: "Externe", href: "https://evil.example/x" },
        { id: "s5", kind: "spaces.space", label: "Proto-relatif", href: "//evil.example/x" },
        "pas un objet",
        null,
      ],
      "spaces",
    );

    expect(hits).toEqual([
      { id: "s1", kind: "spaces.space", label: "Atelier", href: "/spaces?view=profile&space=atelier" },
      { id: "s4", kind: "spaces.space", label: "Externe" },
      { id: "s5", kind: "spaces.space", label: "Proto-relatif" },
    ]);
  });

  it("non-tableau → tableau vide", () => {
    expect(validateSearchHits(undefined, "solara")).toEqual([]);
    expect(validateSearchHits({ hits: [] }, "solara")).toEqual([]);
    expect(validateSearchHits("oops", "solara")).toEqual([]);
  });
});
