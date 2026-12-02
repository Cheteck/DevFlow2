import { describe, it, expect } from "vitest";
import type * as http from "node:http";
import { URL } from "node:url";
import { getActiveUserProfile, USER_PROFILES, LOCAL_USER_PROFILE } from "./profiles.js";

describe("getActiveUserProfile", () => {
  it("always resolves to the neutral local profile", () => {
    const req = { headers: { cookie: "" } } as unknown as http.IncomingMessage;
    const url = new URL("http://localhost/?role=admin");
    expect(getActiveUserProfile(req, url)).toBe(LOCAL_USER_PROFILE);
  });

  it("ignores the role cookie", () => {
    const req = {
      headers: { cookie: "mosaix_role=moderator" },
    } as unknown as http.IncomingMessage;
    const url = new URL("http://localhost/");
    expect(getActiveUserProfile(req, url)).toBe(LOCAL_USER_PROFILE);
  });

  it("neutral local profile carries member-level access without a persona", () => {
    expect(LOCAL_USER_PROFILE.name).not.toMatch(/Alex|Sarah|Imperia/);
    expect(LOCAL_USER_PROFILE.role).toBe("member");
    expect(LOCAL_USER_PROFILE.allowedBacs).toEqual(
      USER_PROFILES.member.allowedBacs,
    );
    expect(LOCAL_USER_PROFILE.permissions).toEqual(
      USER_PROFILES.member.permissions,
    );
  });
});