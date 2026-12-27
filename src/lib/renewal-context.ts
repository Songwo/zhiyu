import { createContext, useContext } from "react";
import type { createRenewalModel } from "./renewal-model";

export const RenewalContext = createContext<ReturnType<typeof createRenewalModel> | null>(null);

export function useRenewalModel() {
  const model = useContext(RenewalContext);
  if (!model) throw new Error("RenewalProvider missing");
  return model;
}
