import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { compactMoney, number } from "~/lib/format";

/**
 * Chart colours.
 *
 * Slots 1–3 of a validated categorical order, with a separate set of steps for
 * the dark surface rather than an automatic flip. Both sets were checked for
 * the colourblind-separation and contrast floors against the surfaces this app
 * actually renders on. Charts here use at most two series, so slot 3 is only
 * ever a fallback.
 */
const PALETTE = {
  light: {
    series: ["#2a78d6", "#eb6834", "#1baf7a"],
    grid: "#e2e5ea",
    ink: "#14181f",
    ink2: "#5b6472",
    surface: "#ffffff",
  },
  dark: {
    series: ["#3987e5", "#d95926", "#199e70"],
    grid: "#2c333d",
    ink: "#eef1f5",
    ink2: "#a2abb8",
    surface: "#14181f",
  },
};

function useTheme() {
  const [dark, setDark] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    if (!query) return;
    setDark(query.matches);
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);

  return dark ? PALETTE.dark : PALETTE.light;
}

export interface Series {
  key: string;
  label: string;
}

const AXIS_PROPS = {
  tickLine: false,
  axisLine: false,
  fontSize: 11,
} as const;

function useTooltipStyle() {
  const theme = useTheme();
  return {
    contentStyle: {
      background: theme.surface,
      border: `1px solid ${theme.grid}`,
      borderRadius: 6,
      fontSize: 12,
      // Values wear ink, never the series colour -- the swatch beside them
      // already carries identity.
      color: theme.ink,
    },
    labelStyle: { color: theme.ink2, fontSize: 11 },
    cursor: { fill: theme.grid, fillOpacity: 0.35 },
  };
}

/**
 * Vertical bars over a time axis.
 *
 * One y-scale only. Two measures of different magnitude belong in two charts,
 * never on a second axis.
 */
export function BarSeries({
  data,
  xKey,
  series,
  valueFormat = "money",
  height = 260,
}: {
  data: Record<string, string | number>[];
  xKey: string;
  series: Series[];
  valueFormat?: "money" | "number";
  height?: number;
}) {
  const theme = useTheme();
  const tooltip = useTooltipStyle();
  const format = valueFormat === "money" ? compactMoney : number;
  const exact = valueFormat === "money" ? compactMoney : number;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={theme.grid} />
        <XAxis dataKey={xKey} stroke={theme.ink2} {...AXIS_PROPS} />
        <YAxis
          stroke={theme.ink2}
          width={64}
          tickFormatter={(v) => format(v as number)}
          {...AXIS_PROPS}
        />
        <Tooltip {...tooltip} formatter={(v) => exact(v as number)} />
        {/* A single series needs no legend -- the card title names it. */}
        {series.length > 1 ? (
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: 12, color: theme.ink2 }}
          />
        ) : null}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={theme.series[i % theme.series.length]}
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Horizontal bars, for categories whose names need room to be read. */
export function RankedBars({
  data,
  height = 240,
  valueFormat = "money",
}: {
  data: { label: string; value: number }[];
  height?: number;
  valueFormat?: "money" | "number";
}) {
  const theme = useTheme();
  const tooltip = useTooltipStyle();
  const format = valueFormat === "money" ? compactMoney : number;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 16, left: 0, bottom: 4 }}
      >
        <CartesianGrid horizontal={false} stroke={theme.grid} />
        <XAxis
          type="number"
          stroke={theme.ink2}
          tickFormatter={(v) => format(v as number)}
          {...AXIS_PROPS}
        />
        <YAxis
          type="category"
          dataKey="label"
          stroke={theme.ink2}
          width={104}
          {...AXIS_PROPS}
        />
        <Tooltip {...tooltip} formatter={(v) => format(v as number)} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22}>
          {data.map((_, i) => (
            // One hue: these are steps of one measure, not separate entities.
            <Cell key={i} fill={theme.series[0]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendLine({
  data,
  xKey,
  series,
  height = 260,
  valueFormat = "money",
}: {
  data: Record<string, string | number>[];
  xKey: string;
  series: Series[];
  height?: number;
  valueFormat?: "money" | "number";
}) {
  const theme = useTheme();
  const tooltip = useTooltipStyle();
  const format = valueFormat === "money" ? compactMoney : number;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={theme.grid} />
        <XAxis dataKey={xKey} stroke={theme.ink2} {...AXIS_PROPS} />
        <YAxis
          stroke={theme.ink2}
          width={64}
          tickFormatter={(v) => format(v as number)}
          {...AXIS_PROPS}
        />
        <Tooltip {...tooltip} formatter={(v) => format(v as number)} />
        {series.length > 1 ? (
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: 12, color: theme.ink2 }}
          />
        ) : null}
        {series.map((s, i) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={theme.series[i % theme.series.length]}
            strokeWidth={2}
            dot={{ r: 3 }}
            activeDot={{ r: 5 }}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/**
 * The table behind a chart.
 *
 * Always available, so the figures are readable without relying on colour or
 * on being able to hover.
 */
export function ChartTable({
  rows,
  columns,
}: {
  rows: Record<string, unknown>[];
  columns: { key: string; label: string; format?: (v: unknown) => string }[];
}) {
  if (rows.length === 0) return null;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-line text-left">
            {columns.map((c, i) => (
              <th
                key={c.key}
                scope="col"
                className={`px-3 py-1.5 font-medium text-ink-2 ${i > 0 ? "text-right" : ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {columns.map((c, j) => (
                <td key={c.key} className={`px-3 py-1.5 ${j > 0 ? "text-right" : ""}`}>
                  {c.format ? c.format(row[c.key]) : String(row[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Chart on top, its numbers underneath on request. */
export function ChartWithTable({
  children,
  tableRows,
  tableColumns,
}: {
  children: React.ReactNode;
  tableRows: Record<string, unknown>[];
  tableColumns: { key: string; label: string; format?: (v: unknown) => string }[];
}) {
  const [showTable, setShowTable] = React.useState(false);

  return (
    <div>
      {children}
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          className="text-xs text-ink-2 underline hover:text-ink"
          onClick={() => setShowTable((v) => !v)}
        >
          {showTable ? "Hide figures" : "Show figures"}
        </button>
      </div>
      {showTable ? (
        <div className="mt-2 border-t border-line pt-2">
          <ChartTable rows={tableRows} columns={tableColumns} />
        </div>
      ) : null}
    </div>
  );
}
