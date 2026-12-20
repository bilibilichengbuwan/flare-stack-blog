import { describe, expect, it } from "vitest";
import {
  OAUTH_REDIRECT_URI,
  parseAuthorizeParams,
  parseScopes,
  verifyPkce,
  type OAuthAppConfig,
} from "./oauth-core";

const APP: OAuthAppConfig = {
  clientId: "yulan-browser",
  name: "欲蓝浏览器",
  iconUrl: null,
  redirectUris: [OAUTH_REDIRECT_URI],
  scopes: "ai profile",
  isPublic: true,
  status: "approved",
  disabled: false,
};

describe("verifyPkce", () => {
  it("accepts the RFC 7636 appendix B vector", async () => {
    await expect(
      verifyPkce(
        "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      ),
    ).resolves.toBe(true);
  });

  it("rejects a wrong verifier and malformed verifiers", async () => {
    await expect(
      verifyPkce(
        "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXx",
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      ),
    ).resolves.toBe(false);
    await expect(verifyPkce("short", "whatever")).resolves.toBe(false);
    await expect(
      verifyPkce(
        "a".repeat(43) + "!",
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      ),
    ).resolves.toBe(false);
  });
});

describe("parseScopes", () => {
  it("canonicalizes order and dedupes", () => {
    expect(parseScopes("profile ai profile")).toBe("ai profile");
    expect(parseScopes("ai")).toBe("ai");
  });

  it("rejects empty and unknown scopes", () => {
    expect(parseScopes(null)).toBeNull();
    expect(parseScopes("")).toBeNull();
    expect(parseScopes("ai admin")).toBeNull();
  });
});

describe("parseAuthorizeParams", () => {
  const valid = () =>
    new URLSearchParams({
      response_type: "code",
      client_id: "yulan-browser",
      redirect_uri: OAUTH_REDIRECT_URI,
      scope: "ai profile",
      state: "xyz",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    });

  it("accepts the contract parameters", () => {
    expect(parseAuthorizeParams(valid(), APP)).toEqual({
      clientId: "yulan-browser",
      redirectUri: OAUTH_REDIRECT_URI,
      scope: "ai profile",
      state: "xyz",
      codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    });
  });

  it("rejects any other redirect URI, however close", () => {
    for (const uri of [
      "https://evil.example/callback",
      "yulanbrowser://oauth/callback/extra",
      "yulanbrowser://oauth/callback?x=1",
      "yulanbrowser://evil/callback",
      "YULANBROWSER://oauth/callback",
    ]) {
      const params = valid();
      params.set("redirect_uri", uri);
      expect(parseAuthorizeParams(params, APP)).toBeNull();
    }
  });

  it("rejects wrong client, response type, scope and PKCE", () => {
    const cases: Array<[string, string]> = [
      ["client_id", "other-app"],
      ["response_type", "token"],
      ["scope", "ai admin"],
      ["code_challenge_method", "plain"],
      ["code_challenge", "too-short"],
    ];
    for (const [key, value] of cases) {
      const params = valid();
      params.set(key, value);
      expect(parseAuthorizeParams(params, APP)).toBeNull();
    }
    const missing = valid();
    missing.delete("code_challenge");
    expect(parseAuthorizeParams(missing, APP)).toBeNull();
  });
});
