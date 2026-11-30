import { invoke as invokeTauri } from '@tauri-apps/api/core';
import { hasDirectChatInput } from '../remote-chat/uploadMode';

export const isHostedWebApp = typeof document !== 'undefined' && document
  .querySelector('meta[name="codex-switch-runtime"]')
  ?.getAttribute("content") === "hosted";
// Older embedded browsers expose Tauri globals to web pages without granting native permissions.
// The serving client's explicit marker must win over the browser container's injected bridge.
export const isDesktopApp = !isHostedWebApp && typeof window !== 'undefined' && "__TAURI_INTERNALS__" in window;
export const hasLocalBackend = isDesktopApp || isHostedWebApp;

interface HostedInvokeResponse<T> {
  ok: boolean;
  result?: T;
  error?: string;
}

const HOSTED_WEB_API_KEY_STORAGE_KEY = "codex-switch:hosted-web-api-key";
let memoryApiKey: string | undefined;

function readHostedWebApiKey() {
  if (memoryApiKey !== undefined) return memoryApiKey;
  try {
    return window.sessionStorage.getItem(HOSTED_WEB_API_KEY_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function writeHostedWebApiKey(value: string) {
  memoryApiKey = value;
  try {
    if (value) window.sessionStorage.setItem(HOSTED_WEB_API_KEY_STORAGE_KEY, value);
    else window.sessionStorage.removeItem(HOSTED_WEB_API_KEY_STORAGE_KEY);
  } catch {
    // Private browsing may disable session storage; the key remains in memory
    // for the current request flow instead.
  }
}

export interface HostedWebApiKeyRequest {
  resolve: (value: string | null) => void;
}

const hostedWebApiKeyRequestListeners = new Set<(request: HostedWebApiKeyRequest) => void>();
let pendingHostedWebApiKeyRequest: HostedWebApiKeyRequest | null = null;

export function subscribeToHostedWebApiKeyRequests(
  listener: (request: HostedWebApiKeyRequest) => void,
) {
  hostedWebApiKeyRequestListeners.add(listener);
  if (pendingHostedWebApiKeyRequest) listener(pendingHostedWebApiKeyRequest);
  return () => hostedWebApiKeyRequestListeners.delete(listener);
}

let hostedWebApiKeyPrompt: Promise<string | null> | null = null;
let hostedWebApiKeyRejected = false;

function requestHostedWebApiKey() {
  if (!hostedWebApiKeyPrompt) {
    let resolvePrompt: (value: string | null) => void = () => undefined;
    const request: HostedWebApiKeyRequest = {
      resolve: (value) => {
        if (pendingHostedWebApiKeyRequest === request) pendingHostedWebApiKeyRequest = null;
        resolvePrompt(value);
      },
    };
    hostedWebApiKeyPrompt = new Promise<string | null>((resolve) => {
      resolvePrompt = resolve;
      pendingHostedWebApiKeyRequest = request;
      hostedWebApiKeyRequestListeners.forEach((listener) => listener(request));
    }).finally(() => {
      hostedWebApiKeyPrompt = null;
    });
  }
  return hostedWebApiKeyPrompt;
}

/** Authenticated browser transport. Credentials never follow redirects or leave the serving client. */
export async function hostedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isHostedWebApp) throw new Error("Hosted requests require a local web backend");
  const url = new URL(path, window.location.href);
  if (!path.startsWith("/__codex_switch__/") || url.origin !== window.location.origin
    || !url.pathname.startsWith("/__codex_switch__/")) {
    throw new Error("Hosted requests must use the serving client's API");
  }
  // Streams cannot be replayed after authentication; callers upload bounded Blob/ArrayBuffer chunks.
  if (typeof ReadableStream !== "undefined" && init.body instanceof ReadableStream) {
    throw new Error("Hosted uploads require a replayable request body");
  }
  const headers = new Headers(init.headers);
  headers.delete("X-API-Key");
  headers.delete("Authorization");
  const request = (apiKey: string) => fetch(path, {
    ...init,
    headers: { ...Object.fromEntries(headers), ...(apiKey ? { "X-API-Key": apiKey } : {}) },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
  const initialKey = readHostedWebApiKey();
  let response = await request(initialKey);
  if (response.status === 401 && readHostedWebApiKey() && readHostedWebApiKey() !== initialKey) {
    response = await request(readHostedWebApiKey());
  }
  if (response.status === 401) {
    if (hostedWebApiKeyRejected) {
      throw new Error("The LAN access key was rejected. Check the key in Remote AI and reload the page.");
    }
    writeHostedWebApiKey("");
    const suppliedKey = (await waitForApiKey(init.signal))?.trim() || "";
    if (suppliedKey) {
      writeHostedWebApiKey(suppliedKey);
      response = await request(suppliedKey);
      if (response.status === 401) {
        writeHostedWebApiKey("");
        hostedWebApiKeyRejected = true;
      } else {
        hostedWebApiKeyRejected = false;
      }
    } else {
      hostedWebApiKeyRejected = true;
    }
  }
  return response;
}

function waitForApiKey(signal?: AbortSignal | null): Promise<string | null> {
  signal?.throwIfAborted();
  const prompt = requestHostedWebApiKey();
  if (!signal) return prompt;
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", aborted, { once: true });
    void prompt.then(resolve, reject).finally(() => signal.removeEventListener("abort", aborted));
  });
}

export async function invoke<T = void>(
  command: string,
  args: Record<string, unknown> = {},
  options: Pick<RequestInit, "signal"> = {},
): Promise<T> {
  if (isDesktopApp) return invokeTauri<T>(command, args);
  if (!isHostedWebApp) throw new Error(`Native command is unavailable in browser preview: ${command}`);
  const response = await hostedFetch("/__codex_switch__/api/invoke", {
    ...options,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(command === 'codex_gui_request' && hasDirectChatInput(args.request)
        ? { "X-Codex-Chat-Transfer": "direct" } : {}),
    },
    body: JSON.stringify({ command, args }),
  });
  if (!response.ok) {
    throw new Error((await response.text().catch(() => "")) || `Web command failed with HTTP ${response.status}`);
  }
  const payload = await response.json() as HostedInvokeResponse<T>;
  if (!payload.ok) throw new Error(payload.error || `Web command failed: ${command}`);
  return payload.result as T;
}
