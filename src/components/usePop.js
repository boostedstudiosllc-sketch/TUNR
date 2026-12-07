import { useEffect, useRef, useState } from "react";

// " pop" for a moment after `value` changes to something (Going, Maybe…)
// because the member just tapped, so the button pulses to confirm. Not on
// first show, and not when answers load in by themselves (e.g. after
// signing in). Pair with className="action-btn" (App.jsx GlobalStyles has .pop).
let lastTap = 0;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => (lastTap = Date.now()), { capture: true, passive: true });
}

export default function usePop(value) {
  const prev = useRef(value);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (prev.current === value) return undefined;
    prev.current = value;
    if (!value || Date.now() - lastTap > 1500) return undefined;
    setPop(true);
    try {
      navigator.vibrate?.(12); // a tick on Android; iPhones don't vibrate for web apps
    } catch (e) {
      // quiet: a missing buzz isn't worth a message
    }
    const t = setTimeout(() => setPop(false), 650);
    return () => clearTimeout(t);
  }, [value]);
  return pop ? " pop" : "";
}
