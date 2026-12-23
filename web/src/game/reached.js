// Play milestones: the page announces each one as an "arcade:reached" event,
// which only the arcade listens for. Nothing is sent from here, nothing is
// saved, and it never throws into the game. A player who turned the play
// stats off (insight/consent.js) is not counted this way either.
import { readShare } from "./insight/consent.js";

export function reached(id) {
  try {
    if (!readShare(globalThis.localStorage).share) return;
    globalThis.window?.dispatchEvent(new CustomEvent("arcade:reached", { detail: id }));
  } catch { /* never the thing that throws */ }
}
