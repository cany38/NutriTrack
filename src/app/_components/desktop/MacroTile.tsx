import { formatGrams as formatGramsShared } from "@/lib/format";

export function formatGrams(value: number): string {
  return formatGramsShared(value);
}

export function getMacroProgress(consumedG: number, targetG: number) {
  // A zero (or negative) target with consumption is fully over, not 0%: an
  // empty bar with an "over target" label reads as a bug.
  const rawPercent = targetG > 0 ? Math.round((consumedG / targetG) * 100) : consumedG > 0 ? 100 : 0;
  const remaining = Math.round((targetG - consumedG + Number.EPSILON) * 10) / 10;
  return {
    rawPercent,
    fillPercent: Math.min(Math.max(rawPercent, 0), 100),
    remaining,
    isOver: remaining < 0,
  };
}

export function MacroTile({
  name,
  consumedG,
  targetG,
  color,
}: {
  name: string;
  consumedG: number;
  targetG: number;
  color: string;
}) {
  const { rawPercent, fillPercent, remaining, isOver } = getMacroProgress(consumedG, targetG);
  const statusColor = isOver ? "var(--danger)" : color;

  return (
    <div className={`group relative flex flex-col justify-between overflow-hidden rounded-[var(--radius-md)] border p-5 transition-colors ${isOver ? "border-danger/35 bg-gradient-to-br from-danger/10 to-surface hover:border-danger/55" : "border-border bg-gradient-to-br from-surface-raised/80 to-surface hover:border-border-strong"}`}>
      <div className="absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-10 transition-transform duration-300 group-hover:scale-110" style={{ backgroundColor: statusColor }} />
      <div className="relative">
        <div className="flex items-center justify-between text-xs font-medium">
          <div className={`flex items-center gap-2 ${isOver ? "text-danger" : "text-text-secondary"}`}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColor }} />
            <span>{name}</span>
          </div>
          <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${isOver ? "border-danger/35 bg-danger/10 text-danger" : "border-border bg-surface/70 text-text-tertiary"}`}>{rawPercent}%</span>
        </div>
        <div className="mt-3 flex items-end gap-1">
          <span className={`font-mono text-3xl font-bold tracking-tight ${isOver ? "text-danger" : "text-text-primary"}`}>
            {formatGrams(consumedG)}
          </span>
          <span className="mb-1 font-mono text-xs text-text-tertiary">g</span>
        </div>
        <p className={`mt-1 text-[11px] ${isOver ? "text-danger" : "text-text-tertiary"}`}>
          {isOver
            ? `${formatGrams(Math.abs(remaining))} g over target`
            : `${formatGrams(remaining)} g left of ${formatGrams(targetG)} g`}
        </p>
      </div>

      <div className="relative mt-5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay" role="progressbar" aria-label={`${name} target progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fillPercent}>
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${fillPercent}%`, backgroundColor: statusColor }}
          />
        </div>
      </div>
    </div>
  );
}
