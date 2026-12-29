import { t } from "@/lib/i18n";
import type { HostOrder } from "@/lib/server-line";
import { Select } from "./ui/select";

export function ListOrder({
  value,
  onChange,
  server,
  label,
  className,
}: {
  value: HostOrder;
  onChange: (key: HostOrder) => void;
  server: boolean;
  label: string;
  className: string;
}) {
  const choices = [
    { value: "default", label: t("默认顺序") },
    { value: "status", label: t("异常优先") },
    { value: "expiry", label: t("到期优先") },
    { value: "name", label: t("名称") },
    ...(server
      ? [
          { value: "cpu", label: t("CPU 从高到低") },
          { value: "memory", label: t("内存从高到低") },
          { value: "disk", label: t("磁盘从高到低") },
        ]
      : []),
  ];
  return (
    <Select
      aria-label={label}
      value={value}
      className={className}
      options={choices}
      onValueChange={(next) => onChange(next as HostOrder)}
    />
  );
}
