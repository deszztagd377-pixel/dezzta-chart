import React, { useEffect, useRef, useState } from 'react';
import {
createChart,
CandlestickSeries,
} from 'lightweight-charts';
import type {
IChartApi,
ISeriesApi,
CandlestickData,
DeepPartial,
ChartOptions,
} from 'lightweight-charts';
import type { Timeframe } from '../types';

interface CandlestickChartProps {
timeframe: Timeframe;
}

const EMPTY_CANDLES: CandlestickData[] = [];

interface CandlestickChartProps {
  timeframe: Timeframe;
  candles?: CandlestickData[];
  feedStatus?: "connecting" | "live" | "offline";
}

const CandlestickChart: React.FC<CandlestickChartProps> = ({
  timeframe,
  candles = EMPTY_CANDLES,
  feedStatus = "offline",
}) => {
const chartContainerRef = useRef<HTMLDivElement>(null);
const chartRef = useRef<IChartApi | null>(null);
const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

const [containerSize, setContainerSize] = useState({
width: 0,
height: 0,
});

// Create chart once
useEffect(() => {
const container = chartContainerRef.current;
if (!container) return;

const chartOptions: DeepPartial<ChartOptions> = {  
  layout: {  
    background: {  
      type: 'solid',  
      color: '#0d1117',  
    },  
    textColor: '#d1d5db',  
    fontFamily: 'monospace',  
  },  
  grid: {  
    vertLines: {  
      color: 'rgba(41, 45, 51, 0.3)',  
    },  
    horzLines: {  
      color: 'rgba(41, 45, 51, 0.3)',  
    },  
  },  
  rightPriceScale: {  
    borderColor: '#374151',  
  },  
  timeScale: {  
    borderColor: '#374151',  
    barSpacing: 12,  
    rightOffset: 5,  
    timeVisible: true,  
    secondsVisible: timeframe.endsWith('s'),  
  },  
  crosshair: {  
    mode: 0,  
    vertLine: {  
      color: '#f59e0b',  
      width: 1,  
      style: 1,  
      labelVisible: true,  
      labelBackgroundColor: '#f59e0b',  
    },  
    horzLine: {  
      color: '#f59e0b',  
      width: 1,  
      style: 1,  
      labelVisible: true,  
      labelBackgroundColor: '#f59e0b',  
    },  
  },  
  handleScroll: {  
    mouseWheel: true,  
    pressedMouseMove: true,  
  },  
  handleScale: {  
    mouseWheel: true,  
    pinch: true,  
  },  
};  

const chart = createChart(container, chartOptions);  
chartRef.current = chart;  

const candleSeries = chart.addSeries(CandlestickSeries, {  
  upColor: '#26a69a',  
  downColor: '#ef5350',  
  borderDownColor: '#ef5350',  
  borderUpColor: '#26a69a',  
  wickDownColor: '#ef5350',  
  wickUpColor: '#26a69a',  
});  

candleSeriesRef.current = candleSeries;  
candleSeries.setData(candles);  

chart.timeScale().fitContent();  

const updateChartSize = () => {  
  const { width, height } = container.getBoundingClientRect();  

  setContainerSize({ width, height });  

  if (width > 0 && height > 0) {  
    chart.resize(width, height);  
  }  
};  

const observer = new ResizeObserver(updateChartSize);  
observer.observe(container);  

updateChartSize();  

return () => {  
  observer.disconnect();  
  chart.remove();  
  chartRef.current = null;  
  candleSeriesRef.current = null;  
};

}, []);

// Replace chart data only with candles supplied by the live-data owner.
useEffect(() => {
  candleSeriesRef.current?.setData(candles);
}, [candles]);

// Update time scale display when timeframe changes.
useEffect(() => {
  const chart = chartRef.current;
  if (!chart) return;

  chart.timeScale().applyOptions({
    secondsVisible: timeframe.endsWith("s"),
  });
}, [timeframe]);

const emptyStateMessage = feedStatus === "connecting"
  ? "Connecting to live market feed…"
  : feedStatus === "live"
    ? "Waiting for the first live candle…"
    : "Live market feed is not connected.";

return (
<div
ref={chartContainerRef}
style={{
width: '100%',
height: '100%',
minHeight: '400px',
position: 'relative',
}}
>
{containerSize.width === 0 ? (
  <div
    style={{
      position: "absolute",
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      color: "#9ca3af",
      fontSize: "14px",
    }}
  >
    Loading chart…
  </div>
) : candles.length === 0 ? (
  <div
    role="status"
    aria-live="polite"
    style={{
      position: "absolute",
      inset: 0,
      display: "grid",
      placeItems: "center",
      padding: "24px",
      color: "#9ca3af",
      fontSize: "14px",
      textAlign: "center",
      pointerEvents: "none",
    }}
  >
    {emptyStateMessage}
  </div>
) : null}
</div>
);
};

export default CandlestickChart;
