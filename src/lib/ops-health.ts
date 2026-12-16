import { hasServerObservation } from "./server-observation.mjs";
import type { Server, Certificate, Domain, Status } from "./types";

export type Infrastructure = Server | Certificate | Domain;
export function operationalStatus(asset: Infrastructure): Status | "pending" | "paused" {
  if ("username" in asset) {
    if (asset.collect === false) return "paused";
    if (!hasServerObservation(asset)) return "pending";
  }
  if (asset.probeError || ("trusted" in asset && asset.trusted === false)) return "offline";
  return asset.status;
}
export function incidentChange(previous: Infrastructure | undefined, next: Infrastructure) {
  if (!previous || !next.probedAt || previous.probedAt === next.probedAt) return;
  const before = operationalStatus(previous);
  const after = operationalStatus(next);
  if (before === after || after === "paused" || after === "pending") return;
  if (after === "online")
    return before === "offline" || before === "warning" ? "recovered" : undefined;
  return after;
}
