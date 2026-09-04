import { expect, test } from "vitest";
import { createApp } from "./app";

test("api answers health and can import domain", async () => {
  await expect(import("@finance-tracker/domain")).resolves.toBeTypeOf("object");
  const { createApp } = await import("./app");
  const response = await createApp().request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect((await createApp().request("/__test__/inbox?email=ada@example.com")).status).toBe(404);
});

test("user can request a one-time code to an email address", async () => {
  const mailer = recordingMailer();
  const { response } = await requestCode(createApp({ mailer }), mailer, "ada@example.com");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(mailer.sent).toEqual([{ to: "ada@example.com", code: expect.stringMatching(/^\d{6}$/) }]);
});

test("a valid code signs them in and keeps a session", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(verify.status).toBe(200);
  const body = (await verify.json()) as { user: { email: string; timezone: string } };
  expect(body.user.email).toBe("ada@example.com");

  const cookie = sessionCookie(verify);
  expect(cookie).toMatch(/^session=/);
  const me = await app.request("/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ user: body.user });
});

test("a session survives a process restart", async () => {
  const mailer = recordingMailer();
  const sessionSecret = "test-session-secret";
  const first = createApp({ mailer, sessionSecret });
  const { code } = await requestCode(first, mailer, "ada@example.com");
  const verify = await first.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code, timezone: "Europe/Berlin" }),
  });
  const cookie = sessionCookie(verify);
  const body = (await verify.json()) as { user: { id: string; email: string; timezone: string } };

  const restarted = createApp({ mailer: recordingMailer(), sessionSecret });
  const me = await restarted.request("/me", { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ user: body.user });
});

test("an invalid code does not sign them in", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  await requestCode(app, mailer, "ada@example.com");
  const invalid = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code: "nope" }),
  });
  expect(invalid.status).toBe(401);
  expect(sessionCookie(invalid)).toBe("");
  expect((await app.request("/me")).status).toBe(401);
});

test("a fifth wrong guess burns the code", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  for (let i = 0; i < 5; i += 1) {
    const wrong = await app.request("/auth/email/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ada@example.com", code: "nope" }),
    });
    expect(wrong.status).toBe(401);
  }
  const late = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(late.status).toBe(401);
  expect(sessionCookie(late)).toBe("");
});

test("a second request within a minute does not send another code", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  await requestCode(app, mailer, "ada@example.com");
  const second = await requestCode(app, mailer, "ada@example.com");
  expect(second.response.status).toBe(200);
  expect(mailer.sent).toHaveLength(1);
});

test("an expired code does not sign them in", async () => {
  const mailer = recordingMailer();
  let now = new Date("2026-09-04T10:00:00Z");
  const app = createApp({ mailer, now: () => now });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  now = new Date("2026-09-04T10:11:00Z");
  const expired = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(expired.status).toBe(401);
  expect(sessionCookie(expired)).toBe("");
});

test("timezone defaults on signup", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", code }),
  });
  expect(verify.status).toBe(200);
  expect(((await verify.json()) as { user: { timezone: string } }).user.timezone).toBe("UTC");
});

test("signup can take the User timezone from the client", async () => {
  const mailer = recordingMailer();
  const app = createApp({ mailer });
  const { code } = await requestCode(app, mailer, "ada@example.com");
  const verify = await app.request("/auth/email/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "ada@example.com",
      code,
      timezone: "Europe/Berlin",
    }),
  });
  expect(((await verify.json()) as { user: { timezone: string } }).user.timezone).toBe(
    "Europe/Berlin",
  );
});

async function requestCode(
  app: ReturnType<typeof createApp>,
  mailer: ReturnType<typeof recordingMailer>,
  email: string,
) {
  const before = mailer.sent.length;
  const response = await app.request("/auth/email/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return { response, code: mailer.sent[before]?.code ?? "" };
}

function sessionCookie(response: Response): string {
  const header = (response.headers.getSetCookie?.() ?? []).find((cookie) => cookie.startsWith("session="));
  return header?.split(";")[0] ?? "";
}

function recordingMailer() {
  const sent: { to: string; code: string }[] = [];
  return {
    sent,
    async sendSignInCode(message: { to: string; code: string }) {
      sent.push(message);
    },
  };
}
