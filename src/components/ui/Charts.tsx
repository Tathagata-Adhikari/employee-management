import React, { useEffect, useRef } from 'react';
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend,
  DoughnutController,
  ArcElement,
  BarController,
  BarElement,
} from 'chart.js';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend,
  DoughnutController,
  ArcElement,
  BarController,
  BarElement
);

function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export const AttendanceTrendChart: React.FC<{
  labels: string[];
  present: number[];
  late: number[];
  absent: number[];
  isDark: boolean;
}> = ({ labels, present, late, absent, isDark }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const textColor = cssVar('--text-secondary', isDark ? '#9298A5' : '#5A6270');
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
    const accent = cssVar('--accent-primary', '#8B9CFB');
    const warning = cssVar('--status-warning', '#FBBF24');
    const danger = cssVar('--status-danger', '#FB7185');

    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Present',
            data: present,
            borderColor: accent,
            backgroundColor: isDark ? 'rgba(139,156,251,0.16)' : 'rgba(91,110,232,0.12)',
            fill: true,
            tension: 0.36,
            borderWidth: 2,
            pointRadius: 3,
            pointHoverRadius: 5,
          },
          {
            label: 'Late',
            data: late,
            borderColor: warning,
            backgroundColor: 'transparent',
            tension: 0.36,
            borderWidth: 2,
            pointRadius: 2.5,
          },
          {
            label: 'Absent',
            data: absent,
            borderColor: danger,
            backgroundColor: 'transparent',
            borderDash: [4, 4],
            tension: 0.36,
            borderWidth: 1.75,
            pointRadius: 2.5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              color: textColor,
              usePointStyle: true,
              pointStyleWidth: 8,
              boxHeight: 8,
              font: { size: 11, family: 'Plus Jakarta Sans, sans-serif' },
            },
          },
          tooltip: {
            backgroundColor: isDark ? '#181C26' : '#FFFFFF',
            titleColor: isDark ? '#F5F5F7' : '#111318',
            bodyColor: textColor,
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 10,
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: textColor, precision: 0, font: { size: 11 } },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [labels, present, late, absent, isDark]);

  return (
    <div className="relative h-64 w-full" data-testid="attendance-trend-chart">
      <canvas ref={canvasRef} aria-label="Attendance trend line chart" />
    </div>
  );
};

export const DepartmentDistributionChart: React.FC<{
  items: Array<{ name: string; count: number }>;
  isDark: boolean;
}> = ({ items, isDark }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const palette = ['#8B9CFB', '#A78BFA', '#4ADE80', '#FBBF24', '#FB7185', '#38BDF8'];
    const textColor = cssVar('--text-secondary', isDark ? '#9298A5' : '#5A6270');

    chartRef.current = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: items.map((i) => i.name),
        datasets: [
          {
            data: items.map((i) => i.count),
            backgroundColor: items.map((_, idx) => palette[idx % palette.length]),
            borderColor: isDark ? '#181C26' : '#FFFFFF',
            borderWidth: 3,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: textColor,
              usePointStyle: true,
              boxWidth: 8,
              padding: 14,
              font: { size: 11, family: 'Plus Jakarta Sans, sans-serif' },
            },
          },
          tooltip: {
            backgroundColor: isDark ? '#181C26' : '#FFFFFF',
            titleColor: isDark ? '#F5F5F7' : '#111318',
            bodyColor: textColor,
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 10,
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [items, isDark]);

  return (
    <div className="relative h-64 w-full" data-testid="department-distribution-chart">
      <canvas ref={canvasRef} aria-label="Department employee distribution chart" />
    </div>
  );
};

export const MonthlyBreakdownBarChart: React.FC<{
  present: number;
  late: number;
  halfDays: number;
  leave: number;
  absent: number;
  isDark: boolean;
}> = ({ present, late, halfDays, leave, absent, isDark }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const textColor = cssVar('--text-secondary', isDark ? '#9298A5' : '#5A6270');
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';

    chartRef.current = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: ['Present', 'Late', 'Half-day', 'Leave', 'Absent'],
        datasets: [
          {
            label: 'Days',
            data: [present, late, halfDays, leave, absent],
            backgroundColor: ['#4ADE80', '#FBBF24', '#A78BFA', '#8B9CFB', '#FB7185'],
            borderRadius: 8,
            maxBarThickness: 38,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: textColor, font: { size: 11 } } },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: textColor, precision: 0, font: { size: 11 } },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [present, late, halfDays, leave, absent, isDark]);

  return (
    <div className="relative h-56 w-full">
      <canvas ref={canvasRef} aria-label="Monthly attendance breakdown bar chart" />
    </div>
  );
};
