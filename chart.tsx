import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
use([
  LineChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  CanvasRenderer,
]);
export function Chart({ data }: { data: number[][] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let chart = init(el.current!),
      observer = new ResizeObserver(() => chart.resize());
    observer.observe(el.current!);
    chart.setOption({
      animation: false,
      grid: { left: 52, right: 35, top: 15, bottom: 25 },
      tooltip: { trigger: "axis" },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: data.map((v) => v[0].toLocaleString()),
        axisLabel: { color: "#74839b", interval: 3 },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      yAxis: {
        type: "value",
        splitNumber: 2,
        axisLabel: { color: "#74839b" },
        splitLine: { lineStyle: { color: "#e9eef4" } },
      },
      series: ["P95 (ms)", "평균 (ms)"].map((name, i) => ({
        type: "line",
        name,
        symbol: "none",
        smooth: false,
        data: data.map((v) => v[i + 1]),
        color: i ? "#14ac96" : "#3369ef",
        lineStyle: { width: 2 },

        markLine: i
          ? undefined
          : { symbol: "none", data: [{ xAxis: 10 }], label: { show: false } },
      })),
    });
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [data]);
  return <div ref={el} style={{ height: 105 }} />;
}
