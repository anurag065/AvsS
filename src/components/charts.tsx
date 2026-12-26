// Small inline SVG charts, rendered on the server from plain numbers. Colours are the app tokens:
// primary for the single measured series, correct / wrong / muted for state. Text uses ink tokens.
// Every mark carries a <title> so hovering reads the value; a table always sits next to the chart.

export type LinePoint = { label: string; value: number; title: string };

// Score over attempts: one series, 2px line, 8px markers, recessive grid. Values are percentages.
export function ScoreLine({ points, width = 640, height = 200 }: { points: LinePoint[]; width?: number; height?: number }) {
  const pad = { l: 40, r: 16, t: 14, b: 30 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;
  const n = points.length;
  const x = (i: number) => pad.l + (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => pad.t + h - (Math.max(0, Math.min(100, v)) / 100) * h;
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const ticks = [0, 25, 50, 75, 100];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Score as a percentage of the maximum, per attempt" className="h-auto w-full max-w-[640px]">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line-soft)" strokeWidth={1} />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--color-muted-2)">
            {t}%
          </text>
        </g>
      ))}
      <line x1={pad.l} x2={width - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-line)" strokeWidth={1} />
      {n > 1 ? <path d={d} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null}
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.value)} r={5} fill="var(--color-primary)" stroke="var(--color-surface)" strokeWidth={2}>
            <title>{p.title}</title>
          </circle>
          <circle cx={x(i)} cy={y(p.value)} r={14} fill="transparent">
            <title>{p.title}</title>
          </circle>
          <text x={x(i)} y={height - 10} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
            {p.label}
          </text>
          {n <= 8 || i === n - 1 ? (
            <text x={x(i)} y={y(p.value) - 10} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-ink)">
              {Math.round(p.value)}%
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}

// Correct / wrong / skipped share of a topic as one thin bar with 2px gaps between segments.
export function OutcomeBar({ correct, wrong, skipped, label }: { correct: number; wrong: number; skipped: number; label: string }) {
  const total = correct + wrong + skipped;
  if (!total) return null;
  const segs = [
    { n: correct, fill: "var(--color-correct)", name: "correct" },
    { n: wrong, fill: "var(--color-wrong)", name: "wrong" },
    { n: skipped, fill: "var(--color-muted-3)", name: "skipped" },
  ].filter((s) => s.n > 0);
  let acc = 0;
  return (
    <svg viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={`${label}: ${correct} correct, ${wrong} wrong, ${skipped} skipped`} className="h-2 w-full">
      {segs.map((s, i) => {
        const x0 = (acc / total) * 100;
        acc += s.n;
        const x1 = (acc / total) * 100;
        const gap = i < segs.length - 1 ? 0.6 : 0;
        return (
          <rect key={s.name} x={x0} y={0} width={Math.max(0, x1 - x0 - gap)} height={8} fill={s.fill}>
            <title>{`${s.n} ${s.name}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

// A single magnitude from 0 to 100 as a thin primary bar on a track.
export function PercentBar({ pct, label }: { pct: number; label: string }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <svg viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={`${label}: ${Math.round(v)}%`} className="h-2 w-full">
      <rect x={0} y={0} width={100} height={8} fill="var(--color-field)" />
      <rect x={0} y={0} width={v} height={8} fill="var(--color-primary)">
        <title>{`${label}: ${Math.round(v)}%`}</title>
      </rect>
    </svg>
  );
}

// ---- compare charts ------------------------------------------------------------------------------

export type PairPoint = { label: string; title: string; a: number | null; b: number | null; aLeads: boolean | null };

// Two bars per paper, side by side: series A and B as percentages of the paper's maximum. The bar
// that leads is drawn in the rank-1 colour and the other in rank-2; the names are printed as a
// legend and inside the tooltip, so colour alone never carries identity.
export function PairedBars({ points, names, width = 640, height = 220 }: { points: PairPoint[]; names: [string, string]; width?: number; height?: number }) {
  const pad = { l: 36, r: 12, t: 16, b: 34 };
  const n = Math.max(1, points.length);
  const innerW = width - pad.l - pad.r;
  const group = innerW / n;
  const barW = Math.max(6, Math.min(28, group * 0.32));
  const gap = 2;
  const y = (v: number) => pad.t + (1 - Math.max(0, Math.min(100, v)) / 100) * (height - pad.t - pad.b);
  const base = y(0);
  const fill = (lead: boolean | null, isA: boolean) => (lead === null ? "var(--color-muted-2)" : lead === isA ? "var(--color-rank1)" : "var(--color-rank2)");
  const bar = (x: number, v: number | null, lead: boolean | null, isA: boolean, title: string) => {
    if (v === null) return <rect key={isA ? "a" : "b"} x={x} y={base - 3} width={barW} height={3} fill="var(--color-line)" rx={1.5} />;
    const top = y(v);
    return (
      <g key={isA ? "a" : "b"}>
        <rect x={x} y={top} width={barW} height={Math.max(2, base - top)} fill={fill(lead, isA)} rx={3} />
        <text x={x + barW / 2} y={top - 5} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-ink)">
          {Math.round(v)}%
        </text>
        <title>{title}</title>
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Score per paper for ${names[0]} and ${names[1]}`} className="h-auto w-full">
      {[0, 25, 50, 75, 100].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line-soft)" strokeWidth={1} />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--color-muted-2)">
            {t}%
          </text>
        </g>
      ))}
      <line x1={pad.l} x2={width - pad.r} y1={base} y2={base} stroke="var(--color-line)" strokeWidth={1} />
      {points.map((p, i) => {
        const cx = pad.l + group * i + group / 2;
        const xa = cx - barW - gap / 2;
        const xb = cx + gap / 2;
        return (
          <g key={p.label}>
            {bar(xa, p.a, p.aLeads, true, `${names[0]} · ${p.title}`)}
            {bar(xb, p.b, p.aLeads, false, `${names[1]} · ${p.title}`)}
            <text x={cx} y={height - 12} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
              {p.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// Two horizontal bars for one metric, the better one in the rank-1 colour.
export function DuelBar({ a, b, max, aBetter, label }: { a: number | null; b: number | null; max: number; aBetter: boolean | null; label: string }) {
  const w = (v: number | null) => (v === null || max <= 0 ? 0 : Math.max(1.5, (Math.max(0, v) / max) * 100));
  const fill = (isA: boolean) => (aBetter === null ? "var(--color-muted-2)" : aBetter === isA ? "var(--color-rank1)" : "var(--color-rank2)");
  return (
    <svg viewBox="0 0 100 22" preserveAspectRatio="none" role="img" aria-label={label} className="h-6 w-full">
      <rect x={0} y={1} width={100} height={8} fill="var(--color-field)" rx={2} />
      <rect x={0} y={1} width={w(a)} height={8} fill={fill(true)} rx={2} />
      <rect x={0} y={13} width={100} height={8} fill="var(--color-field)" rx={2} />
      <rect x={0} y={13} width={w(b)} height={8} fill={fill(false)} rx={2} />
    </svg>
  );
}
