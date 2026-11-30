import type { IpcMainInvokeEvent } from "electron";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

/**
 * Backwards-compatible Epic guard. The implementation moved to
 * `events/guards/assert-trusted-renderer` so other domains can use the same
 * check without inheriting Epic's name; behaviour and error code are unchanged.
 */
export function assertTrustedEpicSender(
  event: IpcMainInvokeEvent,
  allowBigPicture = false
) {
  assertTrustedRendererSender(event, {
    allowBigPicture,
    errorMessage: "epic-ipc-untrusted",
  });
}
