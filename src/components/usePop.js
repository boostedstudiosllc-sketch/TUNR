import { useEffect, useRef, useState } from "react";

// " pop" for a moment after `value` changes to something (Going, Maybe…), so
// the button pulses to confirm the tap. Not when a screen first shows it on.
// Pair with className="action-btn" (App.jsx GlobalStyles has .pop).
export default function usePop(value) {
  const first = useRef(true);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    if (!value) return undefined;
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
