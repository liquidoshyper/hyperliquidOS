/** Abstract line illustrations for each module. Decorative only, no data. */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, pathLength: 1 };

export function ModuleArt({ kind }: { kind: "terminal" | "manager" | "vaults" | "optimizer" | "intelligence" | "infra" }) {
  return (
    <svg viewBox="0 0 240 140" className="art" aria-hidden="true">
      {kind === "terminal" && (<g {...S}>
        <path d="M10 120 H230" opacity=".25" />
        {[20, 46, 72, 98, 124, 150, 176, 202].map((x, i) => {
          const h = [40, 62, 30, 78, 54, 90, 66, 100][i]; const y = 120 - h;
          return <g key={x}><path d={`M${x + 8} ${y - 10} V${y + h * 0.7}`} opacity=".45" /><rect x={x} y={y} width="16" height={h * 0.55} rx="3" className={i % 3 === 2 ? "fill-a" : "fill-p"} /></g>;
        })}
      </g>)}
      {kind === "manager" && (<g {...S}>
        <rect x="10" y="44" width="220" height="44" rx="8" className="fill-band" />
        <path d="M10 44 H230 M10 88 H230" className="nodraw" opacity=".6" />
        <path d="M10 96 C40 90 52 60 80 62 S120 84 140 70 180 40 200 52 222 66 230 60" className="stroke-l" strokeWidth="2.2" />
        <circle cx="200" cy="52" r="4.5" className="fill-p" />
      </g>)}
      {kind === "vaults" && (<g {...S}>
        {[0, 1, 2].map((i) => <path key={i} d={`M120 ${30 + i * 26} L200 ${56 + i * 26} L120 ${82 + i * 26} L40 ${56 + i * 26} Z`} className={i === 0 ? "fill-band" : ""} opacity={1 - i * 0.25} />)}
      </g>)}
      {kind === "optimizer" && (<g {...S}>
        <path d="M14 120 C60 118 80 30 120 30 S180 118 226 120" opacity=".35" />
        <path d="M60 92 L104 40" className="stroke-l" strokeWidth="2" /><path d="M96 38 L106 38 L104 48" className="stroke-l" strokeWidth="2" />
        <circle cx="120" cy="30" r="6" className="fill-p" /><circle cx="60" cy="92" r="4" opacity=".6" />
      </g>)}
      {kind === "intelligence" && (<g {...S}>
        {[[40, 40], [40, 100], [120, 24], [120, 70], [120, 116], [200, 50], [200, 96]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === 3 ? 7 : 4.5} className={i === 3 ? "fill-p" : ""} />)}
        <path d="M44 42 L116 26 M44 42 L114 68 M44 98 L114 72 M44 98 L116 114 M126 70 L196 52 M126 72 L196 94 M124 26 L196 48 M124 114 L196 98" opacity=".45" />
      </g>)}
      {kind === "infra" && (<g {...S}>
        <rect x="16" y="48" width="56" height="44" rx="8" /><rect x="92" y="28" width="56" height="84" rx="8" className="fill-band" /><rect x="168" y="48" width="56" height="44" rx="8" />
        <path d="M72 70 H92 M148 70 H168" className="stroke-l" strokeWidth="2" />
        <path d="M104 48 H136 M104 62 H130 M104 76 H136 M104 90 H124" opacity=".55" />
      </g>)}
    </svg>
  );
}
