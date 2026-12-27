import {
  AlertTriangle,
  Bot,
  Boxes,
  Globe,
  KeyRound,
  Mail,
  Phone,
  Server,
  Shield,
  type LucideIcon,
} from "lucide-react";
import type { AssetKind } from "@/lib/types";

export const KIND_ICON: Record<AssetKind | "system" | "phone", LucideIcon> = {
  server: Server,
  domain: Globe,
  mail: Mail,
  ai: Bot,
  secret: KeyRound,
  cert: Shield,
  service: Boxes,
  system: AlertTriangle,
  phone: Phone,
};
