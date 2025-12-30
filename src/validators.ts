import type { FormFieldSchema } from "./models";

export type FieldErrorMap = Record<string, any>;

export function controlKey(field: Pick<FormFieldSchema, "name" | "id">): string {
  return (field as any).name ?? (field as any).id;
}

export function isRequired(field: FormFieldSchema): boolean {
  const v: any = field.validations ?? {};
  return field.required === true || field.required === "true" || v.required === true;
}

export function normalizeAccept(a?: string): string | undefined {
  if (!a) return undefined;
  const s = String(a).trim().toLowerCase();
  if (!s) return undefined;

  if (s === "pdf") return ".pdf,application/pdf";
  if (s.startsWith(".") || s.includes("/") || s.includes(",")) return a;
  return `.${s}`;
}

function normalizeFiles(value: any): File[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof FileList !== "undefined" && value instanceof FileList) return Array.from(value);
  if (typeof File !== "undefined" && value instanceof File) return [value];
  return [];
}

function isAcceptedFile(file: File, tokens: string[]): boolean {
  const name = (file?.name || "").toLowerCase();
  const type = (file?.type || "").toLowerCase();

  return tokens.some((t) => {
    const tok = t.toLowerCase();
    if (!tok) return true;

    // extension
    if (tok.startsWith(".")) return name.endsWith(tok);

    // wildcard mime, e.g. image/*
    if (tok.endsWith("/*")) {
      const prefix = tok.slice(0, tok.length - 1); // keep trailing '/'
      return type.startsWith(prefix);
    }

    // exact mime
    if (tok.includes("/")) {
      if (type) return type === tok;
      if (tok === "application/pdf") return name.endsWith(".pdf");
      return false;
    }

    return false;
  });
}

export function validateField(field: FormFieldSchema, value: any): FieldErrorMap | null {
  // cards are non-input
  if (field.type === "card" || field.type === "info-card") return null;

  const v: any = field.validations ?? {};
  const required = isRequired(field);

  const errors: FieldErrorMap = {};

  // required
  if (required) {
    if (field.type === "checkbox") {
      if (value !== true) errors.required = true;
    } else if (field.type === "file") {
      const files = normalizeFiles(value);
      if (!files.length) errors.required = true;
    } else {
      const empty = value === undefined || value === null || String(value).trim() === "";
      if (empty) errors.required = true;
    }
  }

  // length validators
  if (typeof v.minLength === "number" && value != null && String(value).length < v.minLength) {
    errors.minlength = { requiredLength: v.minLength, actualLength: String(value).length };
  }
  if (typeof v.maxLength === "number" && value != null && String(value).length > v.maxLength) {
    errors.maxlength = { requiredLength: v.maxLength, actualLength: String(value).length };
  }

  // min/max numeric
  if (typeof v.min === "number" && value !== "" && value != null) {
    const n = Number(value);
    if (Number.isFinite(n) && n < v.min) errors.min = { min: v.min, actual: n };
  }
  if (typeof v.max === "number" && value !== "" && value != null) {
    const n = Number(value);
    if (Number.isFinite(n) && n > v.max) errors.max = { max: v.max, actual: n };
  }

  // pattern
  if (v.pattern && value != null && String(value).length) {
    try {
      const r = new RegExp(v.pattern);
      if (!r.test(String(value))) errors.pattern = true;
    } catch {
      // ignore invalid regex
    }
  }

  // email
  if (field.type === "email" && value != null && String(value).length) {
    const emailRe =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(String(value))) errors.email = true;
  }

  // file validators
  if (field.type === "file") {
    const files = normalizeFiles(value);

    const maxFiles = typeof field.maxFiles === "number" ? field.maxFiles : field.multiple ? undefined : 1;
    if (maxFiles !== undefined && files.length > maxFiles) {
      errors.maxFiles = { max: maxFiles, actual: files.length };
    }

    const maxSizeMB = typeof field.maxSizeMB === "number" ? field.maxSizeMB : undefined;
    if (maxSizeMB !== undefined) {
      const maxBytes = maxSizeMB * 1024 * 1024;
      const tooBig = files.find((f) => (f?.size ?? 0) > maxBytes);
      if (tooBig) {
        errors.maxSizeMB = { max: maxSizeMB, file: tooBig.name, actualBytes: tooBig.size };
      }
    }

    const accept = normalizeAccept(field.accept);
    if (accept) {
      const tokens = accept
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const bad = files.find((f) => !isAcceptedFile(f, tokens));
      if (bad) errors.accept = { accept, file: bad.name, type: bad.type };
    }
  }

  return Object.keys(errors).length ? errors : null;
}

export function fileNames(value: any): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((f: File) => f?.name).filter(Boolean);
  if (typeof File !== "undefined" && value instanceof File) return [value.name];
  if (typeof FileList !== "undefined" && value instanceof FileList)
    return Array.from(value).map((f) => f?.name).filter(Boolean);
  return [];
}

export function isBootstrapIcon(icon: string | undefined | null): boolean {
  const v = (icon || "").trim();
  if (!v) return false;
  return v.startsWith("bi ") || v.startsWith("bi-") || v.includes(" bi-");
}
