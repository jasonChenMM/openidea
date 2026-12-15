/** Memory indicator, "Clear caches" and the dev performance overlay. */
import { registerActions } from "@/platform/actions";
import { registerOverlay, registerStatusItem } from "@/workbench/contributions";
import { trackResources } from "./ResourceHistory";
import { perfActions } from "./actions";
import { activateJavaIdle } from "./javaIdle";
import { MEMORY_WIDGET, MemoryStatus } from "./MemoryStatus";
import { PerfOverlay } from "./PerfOverlay";

export function activate(): () => void {
  const disposers = [
    registerActions(perfActions()),
    trackResources(),
    activateJavaIdle(),
    registerStatusItem({ ...MEMORY_WIDGET, align: "right", priority: 100, component: MemoryStatus }),
    registerOverlay({ id: "perf.overlay", component: PerfOverlay }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
