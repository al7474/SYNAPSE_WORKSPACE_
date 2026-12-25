import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import test from "node:test";
import {
  clearAuthSessionCookie,
  handleAuthRequest,
  serializeAuthSessionCookie,
  type AuthHttpDependencies,
} from "./auth-http.js";

class MockServerResponse {
  statusCode = 0;
  body = "";
  headers = new Map<string, string>();

  setHeader(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }

  end(body?: string): void {
    this.body = body || "";
  }
}

test("uses cross-site session cookie attributes in production", () => {
  const sessionCookie = serializeAuthSessionCookie("session-token", 3600, true);
  const clearedCookie = clearAuthSessionCookie(true);

  assert.match(sessionCookie, /SameSite=None/);
  assert.match(sessionCookie, /; Secure/);
  assert.match(clearedCookie, /SameSite=None/);
  assert.match(clearedCookie, /; Secure/);
});

test("keeps local session cookies same-site", () => {
  const sessionCookie = serializeAuthSessionCookie("session-token", 3600, false);
  const clearedCookie = clearAuthSessionCookie(false);

  assert.match(sessionCookie, /SameSite=Lax/);
  assert.doesNotMatch(sessionCookie, /; Secure/);
  assert.match(clearedCookie, /SameSite=Lax/);
  assert.doesNotMatch(clearedCookie, /; Secure/);
});

test("rejects duplicate registration with a conflict response", async () => {
  const response = new MockServerResponse();
  const dependencies = {
    authService: { register: async () => null },
    emailService: {},
    isProduction: false,
    rateLimiter: {},
    rateLimitEnabled: false,
    clientIp: "127.0.0.1",
    maxBodyBytes: 16_384,
    csrfEnabled: false,
  } as unknown as AuthHttpDependencies;

  await handleAuthRequest(
    new Request("http://localhost:4000/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Existing User",
        email: "existing@example.com",
        password: "correct-horse-123",
      }),
    }),
    response as unknown as ServerResponse,
    dependencies
  );

  assert.equal(response.statusCode, 202);
  assert.deepEqual(JSON.parse(response.body), {
    message: "If this email can be registered, verification instructions will be sent.",
  });
  assert.equal(response.headers.has("Set-Cookie"), false);
});

test("reports when registration email delivery fails", async () => {
  const response = new MockServerResponse();
  const dependencies = {
    authService: {
      register: async () => ({
        verification: {
          user: {
            id: "1",
            email: "new@example.com",
            name: "New User",
            emailVerifiedAt: null,
          },
          token: "verification-token",
        },
        session: {
          token: "session-token",
          context: { expiresAt: new Date(Date.now() + 60_000) },
        },
      }),
    },
    emailService: { sendVerificationEmail: async () => { throw new Error("Provider unavailable"); } },
    isProduction: false,
    rateLimiter: {},
    rateLimitEnabled: false,
    clientIp: "127.0.0.1",
    maxBodyBytes: 16_384,
    csrfEnabled: false,
  } as unknown as AuthHttpDependencies;

  await handleAuthRequest(
    new Request("http://localhost:4000/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "New User",
        email: "new@example.com",
        password: "correct-horse-123",
      }),
    }),
    response as unknown as ServerResponse,
    dependencies
  );

  assert.equal(response.statusCode, 202);
  assert.equal(JSON.parse(response.body).emailSent, false);
  assert.equal(response.headers.has("Set-Cookie"), true);
});

test("deletes an authenticated account after reauthentication and clears its cookie", async () => {
  const response = new MockServerResponse();
  let deletedWithPassword = "";
  const dependencies = {
    authService: {
      resolveSession: async () => ({ user: { id: "17" } }),
      deleteAccount: async (_token: string, password: string) => {
        deletedWithPassword = password;
      },
    },
    emailService: {},
    isProduction: false,
    rateLimiter: {},
    rateLimitEnabled: false,
    clientIp: "127.0.0.1",
    maxBodyBytes: 16_384,
    csrfEnabled: false,
  } as unknown as AuthHttpDependencies;

  await handleAuthRequest(
    new Request("http://localhost:4000/auth/account/delete", {
      method: "POST",
      headers: {
        cookie: "synapse_auth_session=account-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ password: "correct-horse-123" }),
    }),
    response as unknown as ServerResponse,
    dependencies
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { accountDeleted: true });
  assert.equal(deletedWithPassword, "correct-horse-123");
  assert.match(response.headers.get("Set-Cookie") ?? "", /Max-Age=0/);
});