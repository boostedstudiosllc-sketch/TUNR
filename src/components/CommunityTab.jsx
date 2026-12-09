import { useEffect, useState } from "react";
import LinkupTab from "./LinkupTab.jsx";
import ForumsTab from "./ForumsTab.jsx";
import ClubsTab from "./ClubsTab.jsx";
import MarketTab from "./MarketTab.jsx";
import { Segments } from "./CommunityBits.jsx";
import { useFlags } from "../lib/features.js";
import { onlyOn } from "../lib/featureRules.js";

// Each section and the feature switch (166) that hides it.
const SECTIONS = [["linkups", "⚡ LINKUPS"], ["forums", "💬 FORUMS"], ["clubs", "🏁 CLUBS"], ["parts", "🛒 PARTS"]];

const KEY = "tunr.community.section";

// Linkups · Forums · Clubs · Parts under one tab. `open` points at something
// to show ({ type: "linkup" | "forum" | "post" | "club" | "listing" |
// "listing-chat", id }), e.g. from an alert.
export default function CommunityTab({ open, onOpened, ...props }) {
  const [section, setSection] = useState(() => {
    try {
      return localStorage.getItem(KEY) || "linkups";
    } catch (e) {
      return "linkups";
    }
  });

  const flags = useFlags();
  const shown = onlyOn(SECTIONS, flags, (o) => o[0]);
  const current = shown.some((o) => o[0] === section) ? section : shown[0]?.[0];

  useEffect(() => {
    if (!open) return;
    setSection(open.type === "linkup" || open.type === "shout" ? "linkups" : open.type === "club" ? "clubs" : open.type.startsWith("listing") ? "parts" : "forums");
  }, [open]);

  function pick(s) {
    setSection(s);
    try {
      localStorage.setItem(KEY, s);
    } catch (e) {
      // Private browsing: it just won't remember.
    }
  }

  return (
    <div style={{ animation: "fadeIn 0.3s ease" }}>
      {shown.length > 1 && (
        <div style={{ padding: "4px 20px 12px" }}>
          <Segments options={shown} value={current} onChange={pick} />
        </div>
      )}
      {!current && <div style={{ padding: "40px 24px", textAlign: "center", color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif" }}>Community is switched off for now.</div>}
      {current === "linkups" && (
        <LinkupTab {...props} openId={open?.type === "linkup" ? open.id : null} shoutId={open?.type === "shout" ? open.id : null} onOpened={onOpened} />
      )}
      {current === "forums" && (
        <div style={{ padding: "0 20px" }}>
          <ForumsTab {...props} open={open?.type === "post" || open?.type === "forum" ? open : null} onOpened={onOpened} />
        </div>
      )}
      {current === "parts" && <MarketTab {...props} open={open?.type?.startsWith("listing") ? open : null} onOpened={onOpened} />}
      {current === "clubs" && (
        <div style={{ padding: "0 20px" }}>
          <ClubsTab {...props} open={open?.type === "club" ? open : null} onOpened={onOpened} />
        </div>
      )}
    </div>
  );
}
