import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { activateJavaIdle, candidates, setDelay, sleepJava, useJavaIdle, wakeJava } from "../javaIdle";

const calls = vi.hoisted(() => ({
  lspServers: vi.fn(),
  lspStop: vi.fn(),
  lspRestart: vi.fn(),
  runList: vi.fn(),
  debugSessions: vi.fn(),
  editor: vi.fn(),
  paths: vi.fn(),
}));
vi.mock("@/platform/ipc", async (orig) => ({
  ...(await orig<typeof import("@/platform/ipc")>()),
  commands: calls,
  call: (r: unknown) => r,
  isTauri: () => true,
  onIdeEvent: () => () => {},
}));
vi.mock("../store", () => ({ refreshMetrics: vi.fn() }));
vi.mock("@/platform/remote", () => ({ isRemoteWindow: () => false }));
vi.mock("@/editor/api", () => ({
  openEditorPaths: calls.paths,
  onEditorEvent: (listener: unknown) => {
    calls.editor(listener);
    return () => {};
  },
}));
const java: ServerInfo = { id: 2, name: "java-analyzer", root: "/a", pid: 10, status: "ready", languages: ["java"] };
const stopped = { ...java, pid: null, status: "stopped" };
let dispose: () => void;
let focused = true;
function focus(value: boolean) {
  focused = value;
  window.dispatchEvent(new Event(value ? "focus" : "blur"));
}
beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  useProject.setState({ project: { root: "/a", trusted: true } as never });
  calls.lspServers.mockResolvedValue([java]);
  calls.debugSessions.mockResolvedValue([]);
  calls.runList.mockResolvedValue([]);
  calls.paths.mockReturnValue([]);
  dispose = activateJavaIdle();
});
afterEach(() => {
  dispose();
  useProject.setState({ project: null });
  localStorage.removeItem("perf.javaIdle:/a");
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Java resource policy", () => {
  it("ignores busy, unmanaged and unrelated servers", () => {
    expect(
      candidates(
        [
          { ...java, name: "jdtls" },
          { ...java, pid: null },
        ],
        false,
        false,
      ),
    ).toEqual([]);
    expect(candidates([java, { ...java, status: "busy" }], false, false)).toEqual([]);
  });
  it("never stops during a run or debugging, or if session inspection fails", async () => {
    calls.runList.mockResolvedValueOnce([{ running: true }]);
    await sleepJava();
    calls.debugSessions.mockResolvedValueOnce([{ id: 1 }]);
    await sleepJava();
    calls.debugSessions.mockRejectedValueOnce(new Error("cannot inspect"));
    await sleepJava();
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("sleeps only after an uninterrupted background interval and resumes on Java activity", async () => {
    setDelay("15");
    focus(false);
    await vi.advanceTimersByTimeAsync(14 * 60000);
    focus(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls.lspStop).not.toHaveBeenCalled();
    focus(false);
    await vi.advanceTimersByTimeAsync(15 * 60000);
    expect(calls.lspStop).toHaveBeenCalledWith(2);
    expect(useJavaIdle.getState().sleeping).toBe(true);
    calls.lspServers.mockResolvedValue([stopped]);
    focus(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.lspRestart).not.toHaveBeenCalled();
    const handle = calls.editor.mock.calls[0]![0];
    handle({ type: "docOpened", path: "/a/README.md" });
    expect(calls.lspRestart).not.toHaveBeenCalled();
    handle({ type: "caretMoved", path: "/a/Main.java" });
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.lspRestart).toHaveBeenCalledExactlyOnceWith(2);
    expect(useJavaIdle.getState().sleeping).toBe(false);
  });
  it("pauses in the foreground only after the last Java tab closes and wakes on reopen", async () => {
    const handle = calls.editor.mock.calls[0]![0];
    calls.paths.mockReturnValue(["/a/A.JAVA", "/a/readme.md"]);
    setDelay("noJava");
    await vi.advanceTimersByTimeAsync(360000);
    expect(calls.lspStop).not.toHaveBeenCalled();
    handle({ type: "docClosed", path: "/a/A.JAVA" });
    calls.paths.mockReturnValue(["/a/readme.md"]);
    await vi.advanceTimersByTimeAsync(240000);
    focus(false);
    focus(true);
    await vi.advanceTimersByTimeAsync(59999);
    expect(calls.lspStop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.lspStop).toHaveBeenCalledExactlyOnceWith(2);
    calls.lspServers.mockResolvedValue([stopped]);
    calls.paths.mockReturnValue(["/a/A.java"]);
    handle({ type: "docOpened", path: "/a/A.java" });
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.lspRestart).toHaveBeenCalledExactlyOnceWith(2);
  });
  it("rechecks Java tabs when the server query finishes", async () => {
    setDelay("noJava");
    calls.lspServers.mockImplementationOnce(async () => {
      calls.paths.mockReturnValue(["/a/A.java"]);
      return [java];
    });
    await vi.advanceTimersByTimeAsync(300000);
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("keeps Java warm by default", async () => {
    focus(false);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("honors never, even when returning to the background", async () => {
    setDelay("0");
    focus(false);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("cancels a pending eligibility check if the window is focused again", async () => {
    setDelay("15");
    calls.runList.mockImplementationOnce(async () => {
      focus(true);
      return [];
    });
    focus(false);
    await vi.advanceTimersByTimeAsync(15 * 60000);
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("only wakes the local analyzer this policy put to sleep", async () => {
    calls.lspServers.mockResolvedValueOnce([java, { ...stopped, id: 3 }]);
    await sleepJava();
    calls.lspServers.mockResolvedValue([stopped, { ...stopped, id: 3 }]);
    await wakeJava();
    expect(calls.lspRestart).toHaveBeenCalledExactlyOnceWith(2);
  });
  it("does not stop a server for an untrusted project", async () => {
    useProject.setState({ project: { root: "/a", trusted: false } as never });
    await sleepJava();
    expect(calls.lspStop).not.toHaveBeenCalled();
  });
  it("honors a per-project timeout and clears it when the project changes", async () => {
    setDelay("5");
    focus(false);
    await vi.advanceTimersByTimeAsync(5 * 60000);
    expect(calls.lspStop).toHaveBeenCalledExactlyOnceWith(2);
    useProject.setState({ project: { root: "/b", trusted: true } as never });
    expect(useJavaIdle.getState().delay).toBe("0");
    useProject.setState({ project: { root: "/a", trusted: true } as never });
    expect(useJavaIdle.getState().delay).toBe("5");
  });
  it("does not restart another project with the same id", async () => {
    await sleepJava();
    useProject.setState({ project: { root: "/b", trusted: true } as never });
    calls.lspServers.mockResolvedValue([stopped]);
    await wakeJava();
    expect(calls.lspRestart).not.toHaveBeenCalled();
  });
  it("recovers when focus returns during shutdown", async () => {
    setDelay("15");
    calls.lspStop.mockImplementationOnce(async () => {
      calls.lspServers.mockResolvedValue([stopped]);
      focus(true);
    });
    focus(false);
    await vi.advanceTimersByTimeAsync(15 * 60000);
    expect(calls.lspRestart).toHaveBeenCalledExactlyOnceWith(2);
  });
});
