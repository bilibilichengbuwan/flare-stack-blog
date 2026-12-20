import { describe, expect, it } from "vitest";
import {
  REQUEST_COUNTRY_HEADER,
  requestCountry,
  stampRequestCountry,
} from "./request-country";

function withCfCountry(request: Request, country: string): Request {
  Object.defineProperty(request, "cf", { value: { country } });
  return request;
}

describe("requestCountry", () => {
  it("stamps the edge country so it survives the entrypoint hop", () => {
    const incoming = withCfCountry(
      new Request("https://www.chengbuwan.com/api/billing/plans"),
      "CN",
    );
    // The forwarded request has no `cf` object, only headers.
    const forwarded = stampRequestCountry(incoming);
    expect(
      (forwarded as Request & { cf?: unknown }).cf?.country,
    ).toBeUndefined();
    expect(forwarded.headers.get(REQUEST_COUNTRY_HEADER)).toBe("CN");
    expect(requestCountry(forwarded)).toBe("CN");
  });

  it("overwrites a client-spoofed country header", () => {
    const incoming = withCfCountry(
      new Request("https://www.chengbuwan.com/pricing", {
        headers: { [REQUEST_COUNTRY_HEADER]: "US" },
      }),
      "CN",
    );
    expect(requestCountry(stampRequestCountry(incoming))).toBe("CN");
  });

  it("drops the header when the edge has no country", () => {
    const incoming = new Request("https://www.chengbuwan.com/pricing", {
      headers: { [REQUEST_COUNTRY_HEADER]: "CN" },
    });
    const forwarded = stampRequestCountry(incoming);
    expect(forwarded.headers.get(REQUEST_COUNTRY_HEADER)).toBeNull();
    expect(requestCountry(forwarded)).toBeNull();
  });

  it("keeps non-mainland visitors unblocked", () => {
    const incoming = withCfCountry(
      new Request("https://www.chengbuwan.com/api/billing/plans"),
      "HK",
    );
    expect(requestCountry(stampRequestCountry(incoming))).toBe("HK");
  });

  it("falls back to cf.country and CF-IPCountry", () => {
    expect(
      requestCountry(withCfCountry(new Request("https://example.com/"), "CN")),
    ).toBe("CN");
    expect(
      requestCountry(
        new Request("https://example.com/", {
          headers: { "cf-ipcountry": "cn" },
        }),
      ),
    ).toBe("CN");
    expect(requestCountry(new Request("https://example.com/"))).toBeNull();
  });

  it("preserves method, body and other headers when stamping", async () => {
    const incoming = withCfCountry(
      new Request("https://www.chengbuwan.com/api/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: "a=b" },
        body: JSON.stringify({ plan: "plus" }),
      }),
      "CN",
    );
    const forwarded = stampRequestCountry(incoming);
    expect(forwarded.method).toBe("POST");
    expect(forwarded.headers.get("cookie")).toBe("a=b");
    expect(await forwarded.json()).toEqual({ plan: "plus" });
  });
});
