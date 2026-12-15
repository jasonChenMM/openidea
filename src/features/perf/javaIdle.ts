import { create } from "zustand";
import type { ServerInfo } from "@/bindings";
import { onEditorEvent, openEditorPaths } from "@/editor/api";
import { call, commands, isTauri, onIdeEvent } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { isRemoteWindow } from "@/platform/remote";
import { tx } from "@/platform/i18n";
import { refreshMetrics } from "./store";

type Delay = "0" | "5" | "15" | "30" | "noJava";
interface IdleState {
  delay: Delay;
  sleeping: boolean;
  pending: boolean;
  message: string | null;
}
export const useJavaIdle = create<IdleState>(() => ({ delay: "0", sleeping: false, pending: false, message: null }));
const state = useJavaIdle.getState;
const update = useJavaIdle.setState;
const root = () => {
  const { project, opening } = useProject.getState();
  return !opening && project?.trusted ? project.root : null;
};
const key = () => "perf.javaIdle:" + root();
const background = () => document.hidden || !document.hasFocus();
const servers = () => call(commands.lspServers());
const asleep = new Map<number, string>();
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let wakeRequested = false;

export function candidates(list: ServerInfo[], running: boolean, debugging: boolean) {
  if (running || debugging) return [];
  const java = list.filter((s) => s.name === "java-analyzer");
  if (java.some((s) => s.status === "busy" || s.status === "starting")) return [];
  return java.filter((s) => s.status === "ready" && s.pid != null);
}

function eligible(delay: Delay) {
  return delay === "noJava"
    ? !openEditorPaths().some((path) => path.toLowerCase().endsWith(".java"))
    : delay !== "0" && background();
}

function schedule() {
  clearTimeout(timer);
  const { delay, sleeping } = state();
  if (!root() || !isTauri() || isRemoteWindow() || sleeping || !eligible(delay)) return;
  timer = setTimeout(() => void sleepJava(true), (delay === "noJava" ? 5 : Number(delay)) * 60000);
}

export function setDelay(delay: Delay) {
  update({ delay });
  try {
    localStorage.setItem(key(), delay);
  } catch {
    /* Session only. */
  }
  schedule();
}

function changed() {
  update({ sleeping: asleep.size > 0 });
  if (document.hasFocus()) void refreshMetrics();
}

export async function sleepJava(auto = false) {
  if (!root() || state().pending || state().sleeping || isRemoteWindow()) return;
  const epoch = generation;
  const delay = state().delay;
  const cancelled = () =>
    epoch !== generation || wakeRequested || (auto && (!eligible(delay) || state().delay !== delay));
  wakeRequested = false;
  update({ pending: true, message: null });
  try {
    const [list, runs, sessions] = await Promise.all([servers(), commands.runList(), call(commands.debugSessions())]);
    if (cancelled()) return;
    const targets = candidates(
      list,
      runs.some((r) => r.running),
      sessions.length > 0,
    );
    if (!targets.length && !auto) update({ message: tx("Java analysis must be ready with no run or debug session.") });
    for (const s of targets) {
      if (cancelled()) break;
      // oxlint-disable-next-line no-await-in-loop -- stop one root at a time so focus can cancel the next stop
      await call(commands.lspStop(s.id));
      if (epoch !== generation) return;
      asleep.set(s.id, s.root);
    }
  } catch (e) {
    if (epoch === generation) update({ message: String(e) });
  } finally {
    if (epoch === generation) {
      update({ pending: false });
      changed();
      if (wakeRequested || (auto && cancelled())) void wakeJava();
      else schedule();
    }
  }
}

export async function wakeJava() {
  wakeRequested = true;
  if (!asleep.size || state().pending || isRemoteWindow()) return;
  const epoch = generation;
  update({ pending: true, message: null });
  try {
    const list = await servers();
    for (const [id, path] of asleep) {
      if (epoch !== generation) return;
      const s = list.find((x) => x.id === id && x.root === path && x.name === "java-analyzer");
      // oxlint-disable-next-line no-await-in-loop -- avoid simultaneous Maven imports on multi-root projects
      if (s?.status === "stopped") await call(commands.lspRestart(id));
      if (epoch !== generation) return;
      asleep.delete(id);
    }
  } catch (e) {
    if (epoch === generation) update({ message: String(e) });
  } finally {
    if (epoch === generation) {
      update({ pending: false });
      changed();
      schedule();
    }
  }
}

export function activateJavaIdle() {
  if (!isTauri()) return () => {};
  let project = root();
  function reset() {
    generation++;
    asleep.clear();
    let delay: Delay = "0";
    try {
      const stored = localStorage.getItem(key());
      if (stored === "0" || stored === "5" || stored === "15" || stored === "30" || stored === "noJava") delay = stored;
    } catch {
      /* Default delay. */
    }
    update({ delay, pending: false, sleeping: false, message: null });
    schedule();
  }
  reset();
  const unsub = useProject.subscribe(() => {
    if (project !== root()) {
      project = root();
      reset();
    }
  });
  function visibility() {
    if (state().delay === "noJava") return;
    schedule();
    if (!background() && state().pending) void wakeJava();
  }
  // Window blur may fire before hasFocus() changes.
  const blur = () => queueMicrotask(visibility);
  window.addEventListener("focus", visibility);
  window.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", visibility);
  const editor = onEditorEvent((e) => {
    if (
      state().delay === "noJava" &&
      (e.type === "docOpened" || e.type === "docClosed") &&
      e.path.toLowerCase().endsWith(".java")
    ) {
      // The tabs store can be updated after the document event.
      const epoch = generation;
      queueMicrotask(() => {
        if (epoch === generation) schedule();
      });
    }
    if (
      (state().sleeping || state().pending) &&
      (!background() || (state().delay === "noJava" && e.type === "docOpened")) &&
      (e.type === "activeEditorChanged" ||
        e.type === "docChanged" ||
        e.type === "caretMoved" ||
        e.type === "docOpened") &&
      e.path?.toLowerCase().endsWith(".java")
    )
      void wakeJava();
  });
  const off = onIdeEvent("languageServer", (e) => {
    if (e.name !== "java-analyzer") return;
    if ((e.status === "ready" || e.status === "starting") && asleep.delete(e.server)) changed();
    if (e.status === "busy" || e.status === "ready") schedule();
  });
  return () => {
    generation++;
    clearTimeout(timer);
    asleep.clear();
    unsub();
    editor();
    off();
    window.removeEventListener("focus", visibility);
    window.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", visibility);
  };
}
