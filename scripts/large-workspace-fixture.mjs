import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";

function generate(count, makeRow) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    demo: true,
    notes: "",
    status: i % 4 ? "online" : "warning",
    expiresAt: "2026-10-" + String(1 + (i % 28)).padStart(2, "0"),
    tags: ["QA", i % 2 ? "east" : "west"],
    ...makeRow(i),
  }));
}
export function largeWorkspace() {
  return {
    ...EMPTY_SNAPSHOT,
    domains: generate(5000, (i) => ({
      name: `edge-${i}.example.test`,
      registrar: "QA",
      nameservers: [],
      autoRenew: false,
      dns: "ns.example.test",
    })),
    assetTypes: [
      {
        id: "storage",
        name: "存储",
        icon: "database",
        fields: [
          { id: "location", label: "位置", kind: "text" },
          { id: "tier", label: "级别", kind: "text" },
        ],
      },
    ],
    services: generate(4000, (i) => ({
      name: `应用 ${i}`,
      provider: "Local",
      category: "custom",
      url: "",
      typeId: "storage",
      fields: { location: "区域 " + i, tier: "Pro" },
    })),
    phoneNumbers: generate(1000, (i) => ({
      label: "",
      provider: "QA",
      subscriptionIds: [],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      number: "+0 (000) 000-" + String(i).padStart(4, "0"),
    })),
  };
}
