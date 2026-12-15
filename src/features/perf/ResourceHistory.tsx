import { create } from "zustand";
import { useProject } from "@/platform/project";
import { useTasks } from "@/workbench/tasks";
import { useTx } from "@/platform/i18n";
import type { AppMetrics } from "@/platform/ipc";
import { formatSize, formatPercent, formatMs } from "./format";
import { ideBytes, summarizeMemory } from "./memory";
import { usePerf } from "./store";
import styles from "./perf.module.css";

const WINDOW = 600000;
interface Sample {
  time: number;
  cpu: number | null;
  bytes: number | null;
  java: number | null;
}
interface History {
  samples: Sample[];
  tasks: { key: string; title: string; ms: number }[];
}
const history = create<History>(() => ({ samples: [], tasks: [] }));
export function sample(m: AppMetrics, time: number): Sample {
  const rows = (m.memory ?? []).filter((r) => r.category === "app" || r.category === "languageServer");
  const cpus = rows.flatMap((r) => (r.cpuPercent == null ? [] : [r.cpuPercent]));
  const java = rows.filter((r) => r.category === "languageServer" && r.label === "java-analyzer" && r.bytes != null);
  return {
    time,
    bytes: ideBytes(summarizeMemory(m)),
    cpu: cpus.length ? cpus.reduce((a, b) => a + b, 0) : null,
    java: java.length ? java.reduce((a, r) => a + r.bytes!, 0) : null,
  };
}
export function appendSample(prev: Sample[], next: Sample) {
  return [...prev.filter((v) => v.time > next.time - WINDOW && v.time <= next.time), next].slice(-121);
}
export function trackResources() {
  const reset = () => history.setState({ samples: [], tasks: [] });
  reset();
  const project = useProject.subscribe((s, p) => {
    if (s.project?.root !== p.project?.root) reset();
  });
  const perf = usePerf.subscribe((s, p) => {
    if (!s.metrics || p.metrics === s.metrics) return;
    const point = sample(s.metrics, Date.now());
    history.setState((h) => ({ samples: appendSample(h.samples, point) }));
  });
  const tasks = useTasks.subscribe((s, p) => {
    if (s.tasks === p.tasks) return;
    const now = Date.now();
    const finished = s.tasks
      .filter((t) => t.done && now - t.startedAt >= 500 && p.tasks.some((old) => old.id === t.id && !old.done))
      .map((t) => ({ key: `${t.id}-${t.startedAt}`, title: t.title, ms: now - t.startedAt }));
    if (finished.length) history.setState((h) => ({ tasks: [...finished, ...h.tasks].slice(0, 5) }));
  });
  return () => {
    project();
    perf();
    tasks();
    reset();
  };
}
function Trend({ samples, field, label }: { samples: Sample[]; field: "cpu" | "bytes" | "java"; label: string }) {
  const end = samples.at(-1)?.time ?? 0;
  const max = Math.max(field === "cpu" ? 100 : 1, ...samples.map((s) => s[field] ?? 0));
  const format = field === "cpu" ? formatPercent : formatSize;
  const points = samples
    .map((s, i) => {
      const val = s[field];
      if (val == null) return "";
      const x = 1 + 158 * (1 - (end - s.time) / WINDOW);
      const y = 26 - (24 * val) / max;
      const prev = samples[i - 1];
      const move = prev?.[field] == null || s.time - prev.time > 45000;
      return (move ? "M" : "L") + x + " " + y + (move ? "h0.1" : "");
    })
    .join(" ");
  return (
    <div className={styles.row}>
      <span className={styles.series}>{label}</span>
      <svg className={styles.trend} viewBox="0 0 160 28" aria-hidden="true">
        <path d="M0 26H160" stroke="currentColor" opacity=".16" />
        <path
          d={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className={styles.value}>{format(samples.at(-1)?.[field])}</span>
    </div>
  );
}
export function ResourceHistory() {
  const tx = useTx();
  const { samples, tasks } = history();
  if (!samples.length && !tasks.length) return null;
  return (
    <details className={styles.history}>
      <summary>{tx("Resource trends · last 10 minutes")}</summary>
      <Trend samples={samples} field="cpu" label="CPU" />
      <Trend samples={samples} field="bytes" label={tx("IDE + servers")} />
      {samples.some((s) => s.java != null) && <Trend samples={samples} field="java" label="Java" />}
      <div className={styles.hint}>{tx("Each row scales independently. Gaps indicate missing samples.")}</div>
      {tasks.length > 0 && <div className={styles.hint}>{tx("Recent tasks · 0.5 s or longer")}</div>}
      {tasks.map((t) => (
        <div className={styles.row} key={t.key}>
          <span className={styles.label} title={tx(t.title)}>
            {tx(t.title)}
          </span>
          <span className={styles.value}>{formatMs(t.ms)}</span>
        </div>
      ))}
    </details>
  );
}
