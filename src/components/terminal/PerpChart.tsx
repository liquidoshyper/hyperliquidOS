"use client";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
const INTERVALS = ["5m", "15m", "1h", "4h", "1d"] as const;
const UP = "#00E5A8", DOWN = "#FF6B81", MA_FAST = "#E8C468", MA_SLOW = "#7AA7FF";

/** Levels the order ticket asks the chart to draw. */
export type PerpLevels = { entry?: number; tp?: number; sl?: number; liq?: number };

function sma(c: Candle[], n: number) {
  const out: { time: UTCTimestamp; value: number }[] = []; let sum = 0;
  for (let i = 0; i < c.length; i++) { sum += c[i].close; if (i >= n) sum -= c[i - n].close; if (i >= n - 1) out.push({ time: c[i].time as UTCTimestamp, value: sum / n }); }
  return out;
}

export function PerpChart({ coin, szDecimals }: { coin: string; szDecimals: number }) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; candles: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; fast: ISeriesApi<"Line">; slow: ISeriesApi<"Line">; lines: IPriceLine[] } | null>(null);
  const [interval, setIntervalKey] = useState<(typeof INTERVALS)[number]>("15m");
  const [ma, setMa] = useState(true);
  const [state, setState] = useState<"loading" | "ok" | "empty" | "error">("loading");
  const [last, setLast] = useState<Candle | null>(null);
  const [hover, setHover] = useState<Candle | null>(null);
  const data = useRef<Candle[]>([]);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#9AA7A3", fontFamily: "inherit", attributionLogo: true, panes: { separatorColor: "rgba(255,255,255,.08)", enableResize: false } },
      grid: { vertLines: { color: "rgba(255,255,255,.04)" }, horzLines: { color: "rgba(255,255,255,.04)" } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "rgba(255,255,255,.08)" },
      timeScale: { borderColor: "rgba(255,255,255,.08)", timeVisible: true, secondsVisible: false, rightOffset: 6 },
    });
    const precision = Math.max(0, Math.min(6, 6 - szDecimals - 1));
    const priceFormat = { type: "price" as const, precision, minMove: 1 / 10 ** precision };
    const candles = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceFormat });
    const fast = chart.addSeries(LineSeries, { color: MA_FAST, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat });
    const slow = chart.addSeries(LineSeries, { color: MA_SLOW, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat });
    const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
    chart.panes()[1]?.setHeight(90);
    chart.subscribeCrosshairMove((p) => {
      const t = p.time as number | undefined;
      setHover(t === undefined ? null : data.current.find((k) => k.time === t) ?? null);
    });
    api.current = { chart, candles, volume, fast, slow, lines: [] };
    return () => { chart.remove(); api.current = null; };
  }, [szDecimals]);

  useEffect(() => {
    let stop = false, first = true;
    async function load() {
      try {
        const res = await fetch(`/api/terminal/perps/candles?coin=${encodeURIComponent(coin)}&interval=${interval}`);
        if (!res.ok) throw new Error(String(res.status));
        const c = ((await res.json()) as { candles: Candle[] }).candles;
        if (stop || !api.current) return;
        data.current = c;
        const a = api.current;
        a.candles.setData(c.map((k) => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
        a.volume.setData(c.map((k) => ({ time: k.time as UTCTimestamp, value: k.volume, color: k.close >= k.open ? "rgba(0,229,168,.45)" : "rgba(255,107,129,.45)" })));
        a.fast.setData(sma(c, 20)); a.slow.setData(sma(c, 50));
        if (first) { a.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, c.length - 120), to: c.length + 6 }); first = false; }
        setLast(c[c.length - 1] ?? null); setState(c.length ? "ok" : "empty");
      } catch { if (!stop) setState((s) => (s === "ok" ? "ok" : "error")); }
    }
    setState("loading"); load();
    const id = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 10_000);
    return () => { stop = true; window.clearInterval(id); };
  }, [coin, interval]);

  useEffect(() => { api.current?.fast.applyOptions({ visible: ma }); api.current?.slow.applyOptions({ visible: ma }); }, [ma]);

  useEffect(() => {
    function onLevels(e: Event) {
      const a = api.current; if (!a) return;
      const l = (e as CustomEvent<PerpLevels>).detail ?? {};
      a.lines.forEach((x) => a.candles.removePriceLine(x)); a.lines = [];
      const add = (price: number | undefined, title: string, color: string, style: LineStyle) => { if (price && Number.isFinite(price) && price > 0) a.lines.push(a.candles.createPriceLine({ price, title, color, lineStyle: style, lineWidth: 1, axisLabelVisible: true })); };
      add(l.entry, "Entry", "#FFFFFF", LineStyle.Dotted); add(l.tp, "Take profit", UP, LineStyle.Dashed); add(l.sl, "Stop loss", DOWN, LineStyle.Dashed); add(l.liq, "Liquidation", "#F5B800", LineStyle.SparseDotted);
    }
    window.addEventListener("hylq:perp-levels", onLevels);
    return () => window.removeEventListener("hylq:perp-levels", onLevels);
  }, []);

  const k = hover ?? last;
  const f = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
  return (
    <div className="pc">
      <div className="pc-bar">
        <div className="nx-seg" role="group" aria-label="Candle length">{INTERVALS.map((i) => <button key={i} type="button" aria-pressed={interval === i} onClick={() => setIntervalKey(i)}>{i}</button>)}</div>
        <button type="button" className="pc-toggle" aria-pressed={ma} onClick={() => setMa((v) => !v)}>Averages</button>
        {ma && <span className="pc-legend"><i style={{ background: MA_FAST }} />MA 20<i style={{ background: MA_SLOW }} />MA 50</span>}
      </div>
      <div className="pc-ohlc" aria-live="off">{k ? <><span>O <b>{f(k.open)}</b></span><span>H <b>{f(k.high)}</b></span><span>L <b>{f(k.low)}</b></span><span>C <b>{f(k.close)}</b></span><span>Vol <b>{k.volume.toLocaleString("en-US", { maximumFractionDigits: 4 })}</b></span></> : <span>&nbsp;</span>}</div>
      <div className="pc-plot" ref={box} role="img" aria-label={`${coin} candlestick chart, ${interval} candles, Hyperliquid testnet`} />
      {state !== "ok" && <p className="pc-state">{state === "loading" ? "Loading candles" : state === "empty" ? "No candles for this market yet." : "Hyperliquid testnet did not answer. Retrying."}</p>}
      <p className="pc-hint">Drag to move, scroll or pinch to zoom. Take profit, stop loss and liquidation lines follow the order ticket.</p>
    </div>
  );
}
