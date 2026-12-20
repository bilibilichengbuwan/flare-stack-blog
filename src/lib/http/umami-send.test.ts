import { expect, it } from "vitest";
import { UMAMI_SEND_MAX_BODY_BYTES, umamiSendRequest } from "./umami-send";

const SEND_URL = "https://stats.example.com/api/send";
const WEBSITE_ID = "site-id";

function send(
  body: string,
  headers: Record<string, string> = {},
  method = "POST",
) {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json", ...headers },
  };
  if (method !== "GET" && method !== "HEAD") init.body = body;
  return new Request("https://blog.example.com/api/send", init);
}

function event(payload: Record<string, unknown>) {
  return JSON.stringify({ type: "event", payload });
}

it("forwards an event body unchanged, keeping the Cloudflare headers", async () => {
  const body = event({ website: WEBSITE_ID, url: "/posts/a" });
  const forwarded = await umamiSendRequest(
    send(body, {
      "cf-connecting-ip": "203.0.113.7",
      "cf-ipcountry": "CN",
      "user-agent": "Firefox",
    }),
    SEND_URL,
    WEBSITE_ID,
  );

  expect(forwarded).toBeInstanceOf(Request);
  const request = forwarded as Request;
  expect(request.url).toBe(SEND_URL);
  expect(request.method).toBe("POST");
  expect(request.headers.get("user-agent")).toBe("Firefox");
  expect(request.headers.get("cf-connecting-ip")).toBe("203.0.113.7");
  expect(request.headers.get("cf-ipcountry")).toBe("CN");
  // Byte for byte, and no ip is added to the payload (Umami would 500).
  expect(await request.text()).toBe(body);
});

it("strips credentials and client-supplied forwarding headers", async () => {
  const forwarded = await umamiSendRequest(
    send(event({ website: WEBSITE_ID, url: "/" }), {
      cookie: "session=secret",
      authorization: "Bearer secret",
      "x-forwarded-for": "198.51.100.9",
      "x-real-ip": "198.51.100.9",
      "cf-connecting-ip": "203.0.113.7",
    }),
    SEND_URL,
    WEBSITE_ID,
  );

  const request = forwarded as Request;
  expect(request.headers.get("cookie")).toBeNull();
  expect(request.headers.get("authorization")).toBeNull();
  expect(request.headers.get("x-forwarded-for")).toBeNull();
  expect(request.headers.get("x-real-ip")).toBeNull();
  expect(request.headers.get("cf-connecting-ip")).toBe("203.0.113.7");
});

it("refuses methods other than POST", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    const refused = await umamiSendRequest(
      send(event({ website: WEBSITE_ID }), {}, method),
      SEND_URL,
      WEBSITE_ID,
    );
    expect(refused).toBeInstanceOf(Response);
    expect((refused as Response).status).toBe(405);
    expect((refused as Response).headers.get("allow")).toBe("POST");
  }
});

it("refuses an event for another website, or with no website at all", async () => {
  for (const body of [
    event({ website: "someone-elses-site", url: "/" }),
    event({ url: "/" }),
    event({ website: 42, url: "/" }),
  ]) {
    const refused = await umamiSendRequest(send(body), SEND_URL, WEBSITE_ID);
    expect(refused).toBeInstanceOf(Response);
    expect((refused as Response).status).toBe(400);
  }
});

it("refuses a body that is not an Umami event", async () => {
  for (const body of ["not json", "[1,2]", '{"type":"event"}', ""]) {
    const refused = await umamiSendRequest(send(body), SEND_URL, WEBSITE_ID);
    expect(refused).toBeInstanceOf(Response);
    expect((refused as Response).status).toBe(400);
  }
});

it("refuses a client-supplied payload ip instead of forwarding it", async () => {
  const refused = await umamiSendRequest(
    send(event({ website: WEBSITE_ID, url: "/", ip: "198.51.100.9" })),
    SEND_URL,
    WEBSITE_ID,
  );
  expect(refused).toBeInstanceOf(Response);
  expect((refused as Response).status).toBe(400);
});

it("refuses a body over the cap", async () => {
  const body = event({
    website: WEBSITE_ID,
    url: `/${"a".repeat(UMAMI_SEND_MAX_BODY_BYTES)}`,
  });
  const refused = await umamiSendRequest(send(body), SEND_URL, WEBSITE_ID);
  expect(refused).toBeInstanceOf(Response);
  expect((refused as Response).status).toBe(413);
});

it("forwards untouched when there is no visitor IP", async () => {
  const body = event({ website: WEBSITE_ID, url: "/" });
  const forwarded = await umamiSendRequest(send(body), SEND_URL, WEBSITE_ID);

  expect(forwarded).toBeInstanceOf(Request);
  expect((forwarded as Request).url).toBe(SEND_URL);
  expect(await (forwarded as Request).text()).toBe(body);
});
