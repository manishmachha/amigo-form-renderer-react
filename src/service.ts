import type { AmigoAuthTokenProvider, AmigoFormConfig } from "./config";
import type { FormActionSchema, FormSchema } from "./models";

export interface RequestContext {
  config: AmigoFormConfig;
  tokenProvider?: AmigoAuthTokenProvider;
}

function isAbsoluteUrl(url: string) {
  return /^https?:\/\//i.test(url);
}

export function resolveUrl(cfg: AmigoFormConfig, submitApiUrl: string): string {
  if (isAbsoluteUrl(submitApiUrl)) return submitApiUrl;
  const base = (cfg.apiBaseUrl || "").replace(/\/+$/, "");
  const path = submitApiUrl.startsWith("/") ? submitApiUrl : `/${submitApiUrl}`;
  return `${base}${path}`;
}

function shouldAttachToken(reqUrl: string, apiBaseUrl?: string) {
  if (!apiBaseUrl) return true;
  const base = apiBaseUrl.replace(/\/+$/, "");
  return reqUrl.startsWith(base);
}

async function amigoFetch(ctx: RequestContext, url: string, init: RequestInit) {
  const headers = new Headers(init.headers || {});
  const token = ctx.tokenProvider?.();
  if (token && shouldAttachToken(url, ctx.config.apiBaseUrl)) {
    // standard bearer token; if your backend expects something else, override via fetch options from your app
    headers.set("Authorization", token.startsWith("Bearer ") ? token : `Bearer ${token}`);
  }

  const res = await fetch(url, { ...init, headers });

  // try parse json; fall back to text
  const contentType = res.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await res.json().catch(() => null) : await res.text().catch(() => "");
  if (!res.ok) {
    const msg = (body && (body.message || body.error?.message)) || res.statusText || "Request failed";
    const err: any = new Error(msg);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export async function getFormSchemaById(ctx: RequestContext, id: string): Promise<FormSchema> {
  const pathBuilder = ctx.config.endpoints?.getFormById;
  const url = pathBuilder ? `${ctx.config.apiBaseUrl}${pathBuilder(id)}` : `${ctx.config.apiBaseUrl}/${id}`;
  return (await amigoFetch(ctx, url, { method: "GET" })) as any;
}

/**
 * Calls submit API based on FormActionSchema.
 * - Auto uses FormData if any file exists in payload (or contentType='multipart')
 * - GET uses query params
 */
export async function submitByAction(
  ctx: RequestContext,
  action: FormActionSchema,
  payload: Record<string, any>,
  schema?: FormSchema
): Promise<any> {
  const method = (action?.method ?? "POST").toUpperCase() as "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

  const submitApiUrl = (action?.submitApiUrl || "").trim();
  if (!submitApiUrl) throw new Error("No submitApiUrl provided in schema.actions");

  const url = resolveUrl(ctx.config, submitApiUrl);

  const finalPayload =
    action.payloadKey && action.payloadKey.trim() ? { [action.payloadKey.trim()]: payload } : payload;

  const mode = action.contentType ?? "auto";
  const hasFiles = payloadHasFiles(finalPayload);
  const useMultipart = mode === "multipart" || (mode === "auto" && hasFiles);

  if (method === "GET") {
    const qs = toQueryString(finalPayload);
    const urlWithParams = qs ? `${url}?${qs}` : url;
    return amigoFetch(ctx, urlWithParams, { method });
  }

  if (useMultipart) {
    const formData = toFormData(finalPayload);
    return amigoFetch(ctx, url, { method, body: formData });
  }

  return amigoFetch(ctx, url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(finalPayload),
  });
}

function payloadHasFiles(obj: any): boolean {
  if (!obj) return false;

  const isFile = (v: any) => typeof File !== "undefined" && v instanceof File;
  const isFileList = (v: any) => typeof FileList !== "undefined" && v instanceof FileList;

  if (isFile(obj) || isFileList(obj)) return true;
  if (Array.isArray(obj)) return obj.some((x) => payloadHasFiles(x));
  if (typeof obj === "object") return Object.values(obj).some((v) => payloadHasFiles(v));
  return false;
}

function toFormData(obj: any): FormData {
  const fd = new FormData();

  const appendValue = (key: string, value: any) => {
    if (value === undefined || value === null) return;

    // File
    if (typeof File !== "undefined" && value instanceof File) {
      fd.append(key, value, value.name);
      return;
    }

    // FileList
    if (typeof FileList !== "undefined" && value instanceof FileList) {
      Array.from(value).forEach((f) => fd.append(key, f, f.name));
      return;
    }

    // Array
    if (Array.isArray(value)) {
      value.forEach((v) => appendValue(key, v));
      return;
    }

    // object
    if (typeof value === "object") {
      fd.append(key, JSON.stringify(value));
      return;
    }

    fd.append(key, String(value));
  };

  Object.entries(obj || {}).forEach(([k, v]) => appendValue(k, v));
  return fd;
}

function toQueryString(obj: any): string {
  const params = new URLSearchParams();

  const add = (key: string, value: any) => {
    if (value === undefined || value === null) return;

    // Arrays => repeat keys
    if (Array.isArray(value)) {
      value.forEach((v) => add(key, v));
      return;
    }

    // objects => stringify
    if (typeof value === "object") {
      params.append(key, JSON.stringify(value));
      return;
    }

    params.append(key, String(value));
  };

  Object.entries(obj || {}).forEach(([k, v]) => add(k, v));
  return params.toString();
}
