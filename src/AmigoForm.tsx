import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AmigoAuthTokenProvider, AmigoFormConfig } from "./config";
import type {
  FormActionSchema,
  FormFieldSchema,
  FormSchema,
  FormType,
} from "./models";
import { getFormSchemaById, submitByAction } from "./service";
import {
  controlKey,
  fileNames,
  isBootstrapIcon,
  normalizeAccept,
  validateField,
} from "./validators";
import { useAmigoFormRuntime } from "./provider";

export type SubmittedEvent =
  | Record<string, any>
  | {
      payload: Record<string, any>;
      response: any;
      action?: FormActionSchema;
    };

export interface AmigoFormProps {
  schema?: FormSchema | string;
  formId?: string;
  initialValue?: Record<string, any>;
  config?: AmigoFormConfig;
  tokenProvider?: AmigoAuthTokenProvider;

  onSubmitted?: (data: SubmittedEvent) => void;
  onSubmitFailed?: (error: any) => void;
  onCancelled?: () => void;

  className?: string;
}

function px(v: any): string | undefined {
  if (v === undefined || v === null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? `${n}px` : undefined;
}

export function AmigoForm(props: AmigoFormProps) {
  const runtime = useAmigoFormRuntime();

  const cfg = props.config ?? runtime?.config;
  const tokenProvider = props.tokenProvider ?? runtime?.tokenProvider;

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [resolvedSchema, setResolvedSchema] = useState<FormSchema | null>(null);

  const [values, setValues] = useState<Record<string, any>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, any>>({});

  const [activeStepIndex, setActiveStepIndex] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [isCancelHovered, setIsCancelHovered] = useState(false);

  // keep refs to clear file inputs
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const ctx = useMemo(() => {
    if (!cfg) return null;
    return { config: cfg, tokenProvider };
  }, [cfg, tokenProvider]);

  useEffect(() => {
    let cancelled = false;

    const applySchema = (raw: any) => {
      const s: any = typeof raw === "string" ? JSON.parse(raw) : raw;
      const formType: FormType = (s?.formType ?? "single") as FormType;

      const fields: FormFieldSchema[] = (s?.fields ?? []).map((f: any) => {
        if (f?.type === "file")
          return { ...f, accept: normalizeAccept(f.accept) };
        return f;
      });

      const schema: FormSchema = {
        ...s,
        formType,
        layout: s?.layout ?? { rows: 1, columns: 1 },
        fields,
        steps: s?.steps ?? [],
        sections: s?.sections ?? [],
      };

      // init values
      const init: Record<string, any> = {};
      for (const f of fields) {
        if (f.type === "card" || f.type === "info-card") continue;
        const key = controlKey(f);
        const defaultValue =
          f.type === "checkbox"
            ? false
            : f.type === "select" || f.type === "radio"
            ? null
            : f.type === "file"
            ? null
            : "";
        init[key] = defaultValue;
      }

      const merged = { ...init, ...(props.initialValue ?? {}) };

      setResolvedSchema(schema);
      setActiveStepIndex(0);
      setValues(merged);
      setTouched({});
      setErrors({});
      setSubmitError(null);
    };

    async function init() {
      setLoadError(null);

      if (props.schema) {
        applySchema(props.schema);
        return;
      }

      if (!props.formId) {
        setResolvedSchema(null);
        setValues({});
        setTouched({});
        setErrors({});
        setLoadError("No schema or formId provided.");
        return;
      }

      if (!ctx?.config?.apiBaseUrl) {
        setResolvedSchema(null);
        setLoadError(
          "No apiBaseUrl provided. Use AmigoFormProvider or pass `config` prop."
        );
        return;
      }

      setIsLoading(true);

      try {
        const res: any = await getFormSchemaById(ctx, props.formId);
        if (cancelled) return;
        applySchema(res?.form_data ?? res);
      } catch (e: any) {
        if (cancelled) return;
        setLoadError(e?.message ?? "Failed to load form schema");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    init();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.schema, props.formId, ctx?.config?.apiBaseUrl]);

  const baseButtonStyle = useMemo(() => {
    const st: any = resolvedSchema?.style ?? {};
    const bg = st.buttonBackgroundColor ?? "#2563EB";
    const fg = st.buttonTextColor ?? "#FFFFFF";
    const hbg = st.buttonHoverBackgroundColor ?? "#1D4ED8";
    const hfg = st.buttonHoverTextColor ?? "#FFFFFF";
    return { bg, fg, hbg, hfg };
  }, [resolvedSchema]);

  const orderedSteps = useMemo(() => {
    return [...(resolvedSchema?.steps ?? [])].sort(
      (a, b) => (a?.order ?? 0) - (b?.order ?? 0)
    );
  }, [resolvedSchema]);

  const totalSteps = orderedSteps.length;
  const isMultiStep = resolvedSchema?.formType === "multi" && totalSteps > 0;

  const visibleFields = useMemo<FormFieldSchema[]>(() => {
    const s = resolvedSchema;
    if (!s) return [];

    if (s.formType === "multi" && totalSteps > 0) {
      const step = orderedSteps[activeStepIndex];
      const ids = new Set(step?.fieldIds ?? []);
      if (!ids.size) return [];
      return (s.fields ?? []).filter((f: any) => ids.has(f.id));
    }

    return s.fields ?? [];
  }, [resolvedSchema, totalSteps, orderedSteps, activeStepIndex]);

  const orderedSections = useMemo(() => {
    const s = resolvedSchema;
    if (!s || s.formType !== "single-sectional") return [];
    return [...(s.sections ?? [])].sort(
      (a, b) => (a?.order ?? 0) - (b?.order ?? 0)
    );
  }, [resolvedSchema]);

  const isSectional =
    resolvedSchema?.formType === "single-sectional" &&
    orderedSections.length > 0;

  const fieldsForSection = (sectionId: string): FormFieldSchema[] => {
    const s = resolvedSchema;
    if (!s) return [];
    const section = (s.sections ?? []).find((x: any) => x.id === sectionId);
    const ids = new Set(section?.fieldIds ?? []);
    return (s.fields ?? []).filter((f: any) => ids.has(f.id));
  };

  const getFormStyle = (): React.CSSProperties => {
    const sp: any = resolvedSchema?.spacing ?? {};
    const st: any = resolvedSchema?.style ?? {};
    return {
      marginTop: px(sp.marginTop),
      marginRight: px(sp.marginRight),
      marginBottom: px(sp.marginBottom),
      marginLeft: px(sp.marginLeft),
      paddingTop: px(sp.paddingTop),
      paddingRight: px(sp.paddingRight),
      paddingBottom: px(sp.paddingBottom),
      paddingLeft: px(sp.paddingLeft),
      backgroundColor: st.backgroundColor ?? undefined,
      color: st.textColor ?? undefined,
      borderStyle: st.borderWidth ? "solid" : undefined,
      borderWidth: st.borderWidth ? `${st.borderWidth}px` : undefined,
      borderColor: st.borderColor ?? undefined,
      borderRadius: st.borderRadius ? `${st.borderRadius}px` : undefined,

      // ✅ allow CSS to use your schema button color for circles/focus etc.
      ["--amigo-primary" as any]: baseButtonStyle.bg,
    } as React.CSSProperties;
  };

  const submitButtonStyle: React.CSSProperties = {
    backgroundColor: isSubmitHovered ? baseButtonStyle.hbg : baseButtonStyle.bg,
    color: isSubmitHovered ? baseButtonStyle.hfg : baseButtonStyle.fg,
  };

  const cancelButtonStyle: React.CSSProperties = {
    backgroundColor: isCancelHovered ? "#E5E7EB" : "#F3F4F6",
    color: "#111827",
    border: "1px solid #D1D5DB",
  };

  const num = (v: any, fallback: number) => {
    if (v === undefined || v === null || v === "") return fallback;
    // supports 12, "12", "12px"
    const n =
      typeof v === "number" ? v : parseFloat(String(v).replace("px", ""));
    return Number.isFinite(n) ? n : fallback;
  };

  const gridStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: `repeat(${
      resolvedSchema?.layout?.columns || 1
    }, minmax(0, 1fr))`,
    columnGap: `${num((resolvedSchema?.spacing as any)?.gapX, 12)}px`,
    rowGap: `${num((resolvedSchema?.spacing as any)?.gapY, 12)}px`,
  };


  const setFieldTouched = (key: string) =>
    setTouched((t) => ({ ...t, [key]: true }));

  const validateAndSet = (field: FormFieldSchema, value: any) => {
    const key = controlKey(field);
    const err = validateField(field, value);
    setErrors((e) => {
      const next = { ...e };
      if (err) next[key] = err;
      else delete next[key];
      return next;
    });
    return err;
  };

  const setFieldValue = (field: FormFieldSchema, value: any) => {
    const key = controlKey(field);
    setValues((v) => ({ ...v, [key]: value }));
    setFieldTouched(key);
    validateAndSet(field, value);
  };

  const showError = (field: FormFieldSchema) => {
    const key = controlKey(field);
    return !!touched[key] && !!errors[key];
  };

  const touchFields = (fields: FormFieldSchema[]) => {
    const nextTouched: Record<string, boolean> = { ...touched };
    for (const f of fields) {
      if (f.type === "card" || f.type === "info-card") continue;
      nextTouched[controlKey(f)] = true;
    }
    setTouched(nextTouched);
  };

  const validateFields = (fields: FormFieldSchema[]) => {
    const nextErrors: Record<string, any> = { ...errors };
    for (const f of fields) {
      if (f.type === "card" || f.type === "info-card") continue;
      const key = controlKey(f);
      const err = validateField(f, values[key]);
      if (err) nextErrors[key] = err;
      else delete nextErrors[key];
    }
    setErrors(nextErrors);
    return nextErrors;
  };

  const hasErrors = (fields: FormFieldSchema[]) => {
    for (const f of fields) {
      if (f.type === "card" || f.type === "info-card") continue;
      const key = controlKey(f);
      if (errors[key]) return true;
      const err = validateField(f, values[key]);
      if (err) return true;
    }
    return false;
  };

  const prevStep = () => setActiveStepIndex((i) => Math.max(0, i - 1));

  const nextStep = () => {
    if (!resolvedSchema || resolvedSchema.formType !== "multi") return;
    const current = visibleFields;
    touchFields(current);
    validateFields(current);
    if (hasErrors(current)) return;
    setActiveStepIndex((i) => Math.min(totalSteps - 1, i + 1));
  };

  const onCancel = () => props.onCancelled?.();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedSchema) return;

    setSubmitError(null);

    const allFields = resolvedSchema.fields ?? [];
    touchFields(allFields);
    const nextErrors = validateFields(allFields);

    if (Object.keys(nextErrors).length) return;

    const payload = { ...values };
    const action = resolvedSchema.actions;

    const hasApi = !!(action?.submitApiUrl && (action?.method || "POST"));
    if (!hasApi) {
      props.onSubmitted?.(payload);
      return;
    }

    if (!ctx) {
      const err = new Error(
        "No runtime config found. Use AmigoFormProvider or pass `config` prop."
      );
      props.onSubmitFailed?.(err);
      setSubmitError(err.message);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitByAction(ctx, action!, payload, resolvedSchema);
      props.onSubmitted?.({ payload, response: res, action });
    } catch (err: any) {
      setSubmitError(
        err?.body?.message ??
          err?.message ??
          "Failed to submit. Please try again."
      );
      props.onSubmitFailed?.(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------- info cards ----------
  const isCard = (field: FormFieldSchema | any): boolean => {
    const t = (field as any)?.type;
    return t === "card" || t === "info-card";
  };

  const cardIcon = (field: any): string => field?.card?.icon || "";
  const cardTitle = (field: any): string =>
    field?.card?.title || field?.label || "Info";
  const cardBody = (field: any): string => field?.card?.body || "";

  const cardStyle = (field: any): React.CSSProperties => {
    const cs = field?.card?.style ?? {};
    const borderWidth = cs.borderWidth ?? 1;
    const borderRadius = cs.borderRadius ?? 12;
    const borderColor = cs.borderColor ?? "#BBF7D0";
    const backgroundColor = cs.backgroundColor ?? "#F0FDF4";
    const textColor = cs.textColor ?? "#166534";

    return {
      borderStyle: "solid",
      borderWidth: `${borderWidth}px`,
      borderColor,
      borderRadius: `${borderRadius}px`,
      backgroundColor,
      color: textColor,
      padding: "12px",
      display: "flex",
      alignItems: "flex-start",
      gap: "12px",
    };
  };

  const cardIconStyle = (field: any): React.CSSProperties => {
    const cs = field?.card?.style ?? {};
    return {
      color: cs.iconColor ?? cs.textColor ?? "#166534",
    };
  };

  if (isLoading) {
    return (
      <div className={`amigo-loading ${props.className || ""}`.trim()}>
        Loading form…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={`amigo-error ${props.className || ""}`.trim()}>
        {loadError}
      </div>
    );
  }

  if (
    !resolvedSchema ||
    !resolvedSchema.fields ||
    resolvedSchema.fields.length === 0
  ) {
    return (
      <div className={`amigo-form-root ${props.className || ""}`.trim()}>
        <div style={{ padding: 12, opacity: 0.8 }}>
          No fields found for this form schema.
        </div>
      </div>
    );
  }

  const st: any = resolvedSchema.style ?? {};
  const formClass = st.formClass || "";
  const labelClass = st.labelClass || "";
  const inputClass = st.inputClass || "";
  const fieldWrapperClass = st.fieldWrapperClass || "mb-3";
  const errorClass = st.errorClass || "amigo-err";
  const buttonClass = st.buttonClass || "amigo-btn";

  const showCancelButton =
    (resolvedSchema.actions as any)?.showCancel !== false;

  const renderField = (field: FormFieldSchema) => {
    if (isCard(field)) {
      const icon = cardIcon(field);
      return (
        <div style={cardStyle(field)} className="w-full">
          <div
            className="amigo-card-icon shrink-0 mt-0.5"
            style={cardIconStyle(field)}
          >
            {isBootstrapIcon(icon) ? (
              <i className={icon} />
            ) : (
              <span>{icon}</span>
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.2 }}>
              {cardTitle(field)}
            </div>
            {!!cardBody(field) && (
              <div style={{ marginTop: 4, fontSize: 12, opacity: 0.9 }}>
                {cardBody(field)}
              </div>
            )}
          </div>
        </div>
      );
    }

    const key = controlKey(field);
    const val = values[key];
    const err = errors[key];

    const required =
      field.required === true ||
      field.required === "true" ||
      field.validations?.required;

    const commonErr = showError(field) ? (
      <div className={errorClass}>
        {err?.required && <div>This field is required.</div>}
        {err?.email && <div>Please enter a valid email address.</div>}
        {err?.minlength && (
          <div>Minimum {field.validations?.minLength} characters required.</div>
        )}
        {err?.maxlength && (
          <div>Maximum {field.validations?.maxLength} characters allowed.</div>
        )}
        {err?.pattern && <div>Value does not match the required pattern.</div>}
        {err?.min && <div>Minimum value is {field.validations?.min}.</div>}
        {err?.max && <div>Maximum value is {field.validations?.max}.</div>}
      </div>
    ) : null;

    const fileErr = showError(field) ? (
      <div className={errorClass}>
        {err?.required && <div>This field is required.</div>}
        {err?.maxFiles && (
          <div>You can upload up to {err?.maxFiles?.max} file(s).</div>
        )}
        {err?.maxSizeMB && (
          <div>
            {err?.maxSizeMB?.file} is too large. Max {err?.maxSizeMB?.max}MB.
          </div>
        )}
        {err?.accept && (
          <div>{err?.accept?.file} is not an allowed file type.</div>
        )}
      </div>
    ) : null;

    return (
      <div className="amigo-field">
        <label className={`${labelClass} amigo-label`.trim()}>
          {field.label} {required && <span className="amigo-required">*</span>}
        </label>

        {field.type === "text" && (
          <>
            <input
              type="text"
              placeholder={field.placeholder}
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
            />
            {commonErr}
          </>
        )}

        {field.type === "email" && (
          <>
            <input
              type="email"
              placeholder={field.placeholder}
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
            />
            {commonErr}
          </>
        )}

        {field.type === "number" && (
          <>
            <input
              type="number"
              placeholder={field.placeholder}
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
            />
            {commonErr}
          </>
        )}

        {field.type === "date" && (
          <>
            <input
              type="date"
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
            />
            {commonErr}
          </>
        )}

        {field.type === "textarea" && (
          <>
            <textarea
              placeholder={field.placeholder}
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
              rows={4}
            />
            {commonErr}
          </>
        )}

        {field.type === "select" && (
          <>
            <select
              className={`${inputClass} amigo-input`.trim()}
              value={val ?? ""}
              onChange={(e) => setFieldValue(field, e.target.value)}
            >
              <option value="">Select</option>
              {(field.options ?? []).map((o, idx) => (
                <option key={idx} value={o.value as any}>
                  {o.label}
                </option>
              ))}
            </select>
            {commonErr}
          </>
        )}

        {field.type === "radio" && (
          <>
            <div
              style={{
                display: "flex",
                flexDirection:
                  field.optionDirection === "horizontal" ? "row" : "column",
                gap: 10,
              }}
            >
              {(field.options ?? []).map((o, idx) => (
                <label
                  key={idx}
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="radio"
                    name={key}
                    value={String(o.value)}
                    checked={String(val) === String(o.value)}
                    onChange={() => setFieldValue(field, o.value)}
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            {commonErr}
          </>
        )}

        {field.type === "checkbox" && (
          <>
            <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <input
                type="checkbox"
                checked={!!val}
                onChange={(e) => setFieldValue(field, e.target.checked)}
              />
              <span>{field.placeholder || "Yes"}</span>
            </label>
            {commonErr}
          </>
        )}

        {field.type === "file" && (
          <>
            <input
              ref={(el) => {
                fileInputRefs.current[key] = el;
              }}
              type="file"
              className={`${inputClass} amigo-input`.trim()}
              accept={normalizeAccept(field.accept)}
              multiple={!!field.multiple}
              onChange={(e) => {
                const files = (e.target as HTMLInputElement).files;
                const normalized = files ? Array.from(files) : [];
                setFieldValue(
                  field,
                  field.multiple ? normalized : normalized[0] ?? null
                );
              }}
            />

            <div className="amigo-file-meta" style={{ marginTop: 6 }}>
              {fileNames(val).length > 0 ? (
                <span>Selected: {fileNames(val).join(", ")}</span>
              ) : (
                <span>No file selected</span>
              )}

              {fileNames(val).length > 0 && (
                <button
                  type="button"
                  className={buttonClass}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 10,
                    background: "#F3F4F6",
                    color: "#111827",
                  }}
                  onClick={() => {
                    setFieldValue(field, null);
                    const el = fileInputRefs.current[key];
                    if (el) el.value = "";
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {fileErr}
          </>
        )}
      </div>
    );
  };


  return (
    <div className={`amigo-form-root ${props.className || ""}`.trim()}>
      <form onSubmit={submit} style={getFormStyle()} className={formClass}>
        <h2 className="amigo-title">{resolvedSchema.name}</h2>

        {!!resolvedSchema.description && (
          <p className="amigo-desc">{resolvedSchema.description}</p>
        )}

        {/* Multi step progress */}
        {isMultiStep && (
          <div
            style={{
              width: "100%",
              marginBottom: 18,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <div
              style={{
                width: "100%",
                height: 4,
                background: "#e5e7eb",
                borderRadius: 999,
                position: "relative",
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  height: 4,
                  borderRadius: 999,
                  width: `${((activeStepIndex + 1) / totalSteps) * 100}%`,
                  backgroundColor: baseButtonStyle.bg,
                  transition: "width 200ms ease",
                }}
              />
            </div>

            {/* ✅ circle stepper */}
            <div className="amigo-stepper">
              {orderedSteps.map((s, idx) => {
                const active = idx === activeStepIndex;
                return (
                  <button
                    key={s.id || idx}
                    type="button"
                    className="amigo-step-btn"
                    onClick={() => setActiveStepIndex(idx)}
                    aria-current={active}
                  >
                    <div
                      className={`amigo-step-circle ${
                        active ? "active" : ""
                      }`.trim()}
                    >
                      {!!s.icon ? (
                        isBootstrapIcon(s.icon) ? (
                          <i className={s.icon} />
                        ) : (
                          <span>{s.icon}</span>
                        )
                      ) : (
                        idx + 1
                      )}
                    </div>

                    <div className="amigo-step-label" style={{ color: "#000" }}>
                      {s.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Sections */}
        {isSectional ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {orderedSections.map((sec) => (
              <div
                key={sec.id}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: 12,
                  background: "white",
                  padding: 12,
                }}
              >
                <div
                  style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}
                >
                  {sec.label}
                </div>

                <div style={gridStyle}>
                  {fieldsForSection(sec.id).map((field) => (
                    <div
                      key={field.id}
                      style={{ gridColumn: `span ${field.colSpan || 1}` }}
                      className={fieldWrapperClass}
                    >
                      {renderField(field)}
                    </div>
                  ))}
                </div>

                {fieldsForSection(sec.id).length === 0 && (
                  <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>
                    No fields in this section yet.
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div style={gridStyle}>
            {visibleFields.map((field) => (
              <div
                key={field.id}
                style={{ gridColumn: `span ${field.colSpan || 1}` }}
                className={fieldWrapperClass}
              >
                {renderField(field)}
              </div>
            ))}
          </div>
        )}

        {/* Multi-step nav */}
        {isMultiStep && (
          <div
            style={{
              marginTop: 14,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: 12,
            }}
          >
            <button
              type="button"
              onClick={prevStep}
              disabled={activeStepIndex === 0}
              className={buttonClass}
              style={{
                background: "#F3F4F6",
                color: "#111827",
                border: "1px solid #D1D5DB",
              }}
            >
              ← Previous step
            </button>

            <div style={{ opacity: 0.8 }}>
              Step {activeStepIndex + 1} of {totalSteps}
            </div>

            <button
              type="button"
              onClick={nextStep}
              disabled={activeStepIndex >= totalSteps - 1}
              className={buttonClass}
              style={{
                background: "#F3F4F6",
                color: "#111827",
                border: "1px solid #D1D5DB",
              }}
            >
              Next step →
            </button>
          </div>
        )}

        {submitError && (
          <div
            style={{
              marginTop: 10,
              padding: 10,
              borderRadius: 10,
              background: "#FEF2F2",
              border: "1px solid #FECACA",
              color: "#B91C1C",
              fontSize: 12,
            }}
          >
            {submitError}
          </div>
        )}

        {/* Actions */}
        <div
          style={{
            marginTop: 16,
            display: "flex",
            gap: 10,
            alignItems: "center",
          }}
        >
          <button
            type="submit"
            onMouseEnter={() => setIsSubmitHovered(true)}
            onMouseLeave={() => setIsSubmitHovered(false)}
            style={submitButtonStyle}
            disabled={isSubmitting}
            className={buttonClass}
          >
            {isSubmitting
              ? "Submitting..."
              : resolvedSchema.actions?.submitLabel || "Submit"}
          </button>

          {showCancelButton && (
            <button
              type="button"
              onClick={onCancel}
              onMouseEnter={() => setIsCancelHovered(true)}
              onMouseLeave={() => setIsCancelHovered(false)}
              disabled={isSubmitting}
              style={cancelButtonStyle}
              className={buttonClass}
            >
              {resolvedSchema.actions?.cancelLabel || "Cancel"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
