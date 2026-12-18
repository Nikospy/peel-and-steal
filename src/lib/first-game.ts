/* A player's first game carries one plain line at each new step. Once they
   have seen a game through to the end, the lines stop. */
const LEARNED_KEY = "peelsteal:learned";

export function isFirstGame(): boolean {
  try {
    return window.localStorage.getItem(LEARNED_KEY) !== "1";
  } catch {
    return false;
  }
}

export function markGameLearned(): void {
  try {
    window.localStorage.setItem(LEARNED_KEY, "1");
  } catch {
    /* private mode: the lines simply come back next time */
  }
}
