import type { IChartApi } from "lightweight-charts";
import type { ChartTimeframe } from "@/core/finance";

export interface ChartSeriesHandle {
  applyOptions: (options: object) => void;
  setData: (data: object[]) => void;
}

export function publishSeriesData(
  series: ChartSeriesHandle,
  data: object[],
  signatureRef: { current: string },
): void {
  const signature = JSON.stringify(data);
  if (signature === signatureRef.current) return;
  try {
    series.setData(data);
    signatureRef.current = signature;
  } catch {
    /* lightweight-charts setData hatası uygulamayı düşürmesin */
  }
}

export function fitChartContent(chart: IChartApi, timeframe: ChartTimeframe, bars = 0): void {
  const scale = chart.timeScale();
  if (timeframe === "TÜMÜ" && bars > 0) {
    scale.setVisibleLogicalRange({
      from: -1,
      to: bars - 1 + chart.options().timeScale.rightOffset,
    });
  } else {
    scale.fitContent();
  }
}
