import { expiryStatus } from "./status.ts";
import { parseTags } from "./tags.ts";
import type { Billing, Certificate, Domain } from "./types.ts";

type Form = Record<string, string>;
const hostKey = (host: string) => host.trim().toLowerCase().replace(/\.$/, "");

function commonFields(id: string, form: Form) {
  return {
    id,
    imageDataUrl: form.imageDataUrl || "",
    expiresAt: form.expiresAt,
    tags: parseTags(form.tags ?? ""),
    notes: form.notes,
  };
}

/** Preserve registry observations across metadata edits, never copy them to a new target. */
export function domainFromForm(
  id: string,
  form: Form,
  previous: Domain | null,
  billing?: Billing,
): Domain {
  const observed = previous && hostKey(previous.name) === hostKey(form.name) ? previous : null;
  return {
    ...observed,
    ...commonFields(id, form),
    integration: previous?.integration,
    demo: previous?.demo,
    name: form.name.trim(),
    registrar: form.registrar,
    dns: form.dns,
    nameservers: observed?.nameservers ?? [],
    autoRenew:
      form.autoRenew === undefined ? (previous?.autoRenew ?? false) : form.autoRenew === "true",
    billing,
    status:
      observed && observed.expiresAt === form.expiresAt
        ? observed.status
        : expiryStatus(form.expiresAt),
  };
}

/** The certificate's trust result belongs to one host and port. */
export function certificateFromForm(
  id: string,
  form: Form,
  previous: Certificate | null,
): Certificate {
  const host = form.host?.trim() || undefined;
  const port = Number(form.port) || undefined;
  const cn = form.cn.trim();
  const observed =
    previous &&
    hostKey(previous.host || previous.cn) === hostKey(host || cn) &&
    (previous.port ?? 443) === (port ?? 443) &&
    hostKey(previous.cn) === hostKey(cn)
      ? previous
      : null;
  return {
    ...observed,
    ...commonFields(id, form),
    demo: previous?.demo,
    host,
    port,
    cn,
    issuer: form.issuer,
    sans: (form.sans ?? "")
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean),
    status: observed?.trusted === false ? "offline" : expiryStatus(form.expiresAt),
  };
}
