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
