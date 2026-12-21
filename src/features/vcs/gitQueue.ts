import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { notifications } from "@/workbench/contributions";
import { upsertTaskSoon } from "@/workbench/tasks";

let tail: { done: Promise<void>; matches?: (project: unknown, key: string) => boolean } | undefined;
let sequence = 0;
let generation = 0;

export function gitQueueActive() {
  return tail !== undefined;
}

// Reserve a slot before saving documents or reading HEAD. Compound actions use
// their internal helpers directly so they never wait behind themselves.
export async function queueGit<T>(
  run: (failed: () => void) => Promise<T>,
  checkout?: string,
  localCheckoutKey?: string,
): Promise<T | undefined> {
  const project = useProject.getState().project;
  const previous = tail;
  // Only adjacent identical local checkouts share a pending operation. An
  // intervening action always breaks the sequence, even for the same branch.
  if (localCheckoutKey && previous?.matches?.(project, localCheckoutKey)) {
    await previous.done;
    return;
  }
  const ticket = generation;
  const id = `git-queue:${++sequence}`;
  let release!: () => void;
  const slot = new Promise<void>((resolve) => {
    release = resolve;
  });
  tail = {
    done: slot,
    matches: localCheckoutKey
      ? (other, key) => project === other && localCheckoutKey === key && ticket === generation
      : undefined,
  };
  const title = checkout ? tx`Checkout ${checkout}` : tx("Git");
  const task = (message: string | null, done = false) =>
    upsertTaskSoon({ id, title, message, fraction: done ? 1 : null, done });
  const failed = () => {
    generation++;
  };
  try {
    if (previous) {
      task(tx("Waiting for the previous Git operation"));
      await previous.done;
      if (project !== useProject.getState().project) return;
      if (generation !== ticket) {
        notifications().notify({
          group: "vcs",
          level: "warning",
          title: tx("Queued Git operation skipped after a failure"),
        });
        return;
      }
      if (!checkout) task(null, true);
    }
    if (checkout) task(null);
    return await run(failed);
  } catch (error) {
    failed();
    throw error;
  } finally {
    if (tail?.done === slot) tail = undefined;
    release();
    if (checkout || previous) task(null, true);
  }
}
