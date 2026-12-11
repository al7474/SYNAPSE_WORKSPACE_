import { BACKEND_API_BASE } from "./graphql-endpoint";

const CSRF_TOKEN_TIMEOUT_MS = 15_000;

let csrfToken: string | null = null;
let csrfRequest: Promise<string> | null = null;

async function requestCsrfToken(): Promise<string> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CSRF_TOKEN_TIMEOUT_MS);

  try {
    const response = await fetch(`${BACKEND_API_BASE}/auth/csrf`, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error("Unable to initialize secure session");
    }

    const payload = (await response.json()) as { csrfToken?: string };

    if (!payload.csrfToken) {
      throw new Error("Unable to initialize secure session");
    }

    csrfToken = payload.csrfToken;
    return payload.csrfToken;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function getCsrfToken(): Promise<string> {
  if (csrfToken) {
    return csrfToken;
  }

  if (!csrfRequest) {
    csrfRequest = requestCsrfToken().finally(() => {
      csrfRequest = null;
    });
  }

  return csrfRequest;
}

/**
 * Sends a state-changing request with the CSRF token. The backend rejects expired
 * tokens with 403 before any handler runs, so a single refresh and retry is safe.
 */
export async function sendWithCsrf(
  send: (token: string) => Promise<Response>
): Promise<Response> {
  const response = await send(await getCsrfToken());

  if (response.status !== 403) {
    return response;
  }

  csrfToken = null;
  return send(await getCsrfToken());
}
