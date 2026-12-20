import { useEffect, useState } from "react";
import LocalShops from "./LocalShops.jsx";
import { webLink } from "../lib/safeUrl.js";
import { loadPerks, recordRedemption, loadProfile, track } from "../lib/store.js";
import { loadMyPoints, hasPendingCard, takePendingCard } from "../lib/points.js";
import { RewardsSheet } from "./Rewards.jsx";
import Arcade from "./Arcade.jsx";
import TunrTuesdays from "./TunrTuesdays.jsx";
import ScratchCards from "./ScratchCards.jsx";
import DetailingRequest from "./DetailingRequest.jsx";
import { failWith } from "../lib/toast.js";
import SeasonCard from "./SeasonCard.jsx";
import { useFlags } from "../lib/features.js";

const CATEGORY_LABELS = {
  detailing: "DETAILING",
  parts: "PARTS",
  wheels_tires: "WHEELS & TIRES",
  tuning: "TUNING",
  wraps: "WRAPS & VINYL",
  insurance: "INSURANCE",
  track: "TRACK",
  other: "OTHER",
};

// Everyone sees every offer — seeing what you'd get is the whole argument for
// joining. The code and booking link come back null from the database for
// non-members, so this component never has to be trusted with the paywall.
export default function PerksTab({ user, onNeedAccount, onToast, launch = null, onLaunched }) {
  const [perks, setPerks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState({});
  const [isMember, setIsMember] = useState(false);
  const [points, setPoints] = useState(null);
  // Switched-off features (Settings → Admin → Features) leave the page.
  const flags = useFlags();
  const on = (k) => flags[k] !== false;
  const [showRewards, setShowRewards] = useState(false);
  const [scannedCard, setScannedCard] = useState("");
  const [playing, setPlaying] = useState(false);
  // Opened from elsewhere straight into a game (the garage's DRIVE button).
  const [start, setStart] = useState(null);
  useEffect(() => {
    if (!launch) return;
    setStart(launch);
    setPlaying(true);
    onLaunched?.();
  }, [launch]);
  const [requesting, setRequesting] = useState(false);

  // Arrived by scanning a points card: open straight to it.
  useEffect(() => {
    if (!user || !hasPendingCard()) return;
    setScannedCard(takePendingCard());
    setShowRewards(true);
  }, [user?.id]);

  // Refreshed when the rewards sheet closes, after anything spent or earned.
  useEffect(() => {
    if (!user || showRewards) return;
    let alive = true;
    loadMyPoints()
      .then((p) => alive && setPoints(p))
      .catch(failWith("Couldn't load your points."));
    return () => {
      alive = false;
    };
  }, [user?.id, showRewards]);

  // Loaded here rather than lifted into App: only this tab needs it, and the
  // paywall itself is the database's `unlocked` flag, not this boolean.
  useEffect(() => {
    let alive = true;
    loadProfile(user?.id || null).then((p) => alive && setIsMember(Boolean(p?.isMember)));
    return () => {
      alive = false;
    };
  }, [user?.id]);

  useEffect(() => {
    let alive = true;
    loadPerks()
      .then((rows) => alive && setPerks(rows))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [user?.id, isMember]);

  async function reveal(perk) {
    if (!user) return onNeedAccount();
    if (!perk.unlocked) return;
    setRevealed((r) => ({ ...r, [perk.id]: true }));
    recordRedemption(perk.id, user.id);
    track("perk_revealed", { perkId: perk.id, partner: perk.partner_name });
    if (perk.redemption_type === "code" && perk.code) {
      try {
        await navigator.clipboard.writeText(perk.code);
        onToast(`${perk.code} copied`);
      } catch {
        // Showing it is enough; the clipboard is a convenience.
      }
    }
  }

  // Membership is pitched on the perks it actually adds; free ones come with
  // any account. Rows from before members_only existed count as members-only.
  // With joining TUNR+ switched off (166), non-members only see the free ones.
  const shown = isMember || on("membership") ? perks : perks.filter((p) => p.members_only === false);
  const memberPerks = shown.filter((p) => p.members_only !== false).length;
  const freePerks = shown.length - memberPerks;

  return (
    <div style={{ animation: "fadeIn 0.3s ease" }}>
      <div
        style={{
          background: "linear-gradient(180deg, var(--n-1a0800) 0%, var(--n-0a0a0a) 100%)",
          padding: "20px 20px 22px",
          borderBottom: "1px solid var(--n-1e1e1e)",
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 1 }}>PERKS</div>
        {on("seasons") && <SeasonCard user={user} />}
        <div style={{ fontSize: 13, color: "var(--n-888888)", marginTop: 4, fontFamily: "'Barlow', sans-serif" }}>
          {isMember
            ? "Your member discounts at Atlanta shops."
            : memberPerks === 0 && freePerks > 0
            ? "Discounts for everyone with a free TUNR account."
            : "Discounts at Atlanta shops. Some are free with an account; the rest are for members."}
        </div>

        {isMember && (
          <div
            style={{
              marginTop: 14,
              display: "inline-block",
              padding: "5px 12px",
              borderRadius: 20,
              background: "rgba(0, 128, 240,0.14)",
              border: "1px solid #0080F0",
              color: "#0080F0",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 1.2,
            }}
          >
            ★ TUNR MEMBER
          </div>
        )}
      </div>

      <div style={{ padding: "16px 20px 20px" }}>
        <PointsCard
          points={points}
          onOpen={() => (user ? setShowRewards(true) : onNeedAccount())}
        />
        {on("merch") && (
          <button
            className="action-btn"
            onClick={() => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link: "open:shop" } }))}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, marginTop: 10, padding: "14px 16px", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 12, color: "var(--n-f0f0f0)", textAlign: "left", cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}
          >
            <span aria-hidden="true" style={{ fontSize: 28 }}>🛍️</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 17, fontWeight: 900, letterSpacing: 0.5 }}>TUNR MERCH</span>
              <span style={{ display: "block", fontSize: 12.5, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif" }}>Hats and shirts, shipped to you. TUNR+ members save.</span>
            </span>
            <span aria-hidden="true" style={{ fontSize: 20, color: "var(--n-666666)" }}>›</span>
          </button>
        )}
        {on("arcade") && (
          <button
            className="action-btn"
            onClick={() => setPlaying(true)}
            style={{
              width: "100%",
              marginBottom: 14,
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "14px 16px",
              background: "linear-gradient(135deg, var(--n-001830), var(--n-141414))",
              border: "1px solid #003A75",
              borderRadius: 12,
              color: "var(--n-f0f0f0)",
              textAlign: "left",
              cursor: "pointer",
              fontFamily: "'Barlow Condensed', sans-serif",
            }}
          >
            <span aria-hidden="true" style={{ fontSize: 28 }}>🎮</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 17, fontWeight: 900, letterSpacing: 0.5 }}>
                TUNR <span style={{ color: "#0080F0" }}>ARCADE</span>
              </span>
              <span style={{ display: "block", fontSize: 12.5, color: "var(--a-7fbff5)", fontFamily: "'Barlow', sans-serif" }}>
                TUNR Rush for up to +3 points a day, plus Park Up and more games.
              </span>
            </span>
            <span aria-hidden="true" style={{ fontSize: 20, color: "var(--a-7fbff5)" }}>›</span>
          </button>
        )}
        {on("local_shops") && <LocalShops user={user} />}
        {on("tunr_tuesdays") && <TunrTuesdays user={user} onNeedAccount={onNeedAccount} onToast={onToast} />}
        <ScratchCards user={user} onNeedAccount={onNeedAccount} onToast={onToast} />
        {playing && on("arcade") && (
          <Arcade
            user={user}
            startGame={start?.game}
            startVehicle={start?.vehicle}
            onClose={() => (setPlaying(false), setStart(null))}
            onToast={onToast}
            onNeedAccount={() => {
              setPlaying(false);
              onNeedAccount();
            }}
          />
        )}

        {showRewards && user && (
          <RewardsSheet
            user={user}
            initialCard={scannedCard}
            onClose={() => {
              setShowRewards(false);
              setScannedCard("");
            }}
            onToast={onToast}
          />
        )}

        {!isMember && memberPerks > 0 && on("membership") && <JoinCard count={memberPerks} />}

        {loading ? (
          <Empty title="Loading perks…" sub="" />
        ) : shown.length === 0 ? (
          <Empty
            title="No perks yet"
            sub={on("local_shops") ? "Shop deals live in Local shops above. Run a shop? Tap Own a shop? there to list it." : "Shop deals are on the way. Check back soon."}
          />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {shown.map((perk) => (
              <PerkCard
                key={perk.id}
                perk={perk}
                revealed={revealed[perk.id]}
                onReveal={() => reveal(perk)}
                user={user}
                onNeedAccount={onNeedAccount}
                onRequest={perk.partner_slug === "boosted-detailing" ? () => setRequesting(true) : null}
              />
            ))}
          </div>
        )}
        {requesting && (
          <DetailingRequest
            user={user}
            onClose={() => setRequesting(false)}
            onToast={onToast}
            onNeedAccount={() => {
              setRequesting(false);
              onNeedAccount();
            }}
          />
        )}
      </div>
    </div>
  );
}

// Points from showing up at meets, traded for merch and shop discounts.
function PointsCard({ points, onOpen }) {
  return (
    <button
      className="action-btn"
      onClick={onOpen}
      style={{
        width: "100%",
        marginBottom: 14,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "14px 16px",
        background: "linear-gradient(135deg, var(--n-2a1f00), var(--n-141414))",
        border: "1px solid var(--n-4a3a00)",
        borderRadius: 12,
        color: "var(--n-f0f0f0)",
        textAlign: "left",
        cursor: "pointer",
        fontFamily: "'Barlow Condensed', sans-serif",
      }}
    >
      <span aria-hidden="true" style={{ fontSize: 28 }}>⭐</span>
      <span style={{ flex: 1 }}>
        <span style={{ display: "block", fontSize: 17, fontWeight: 900, letterSpacing: 0.5 }}>
          {points ? `${Number(points.balance || 0).toLocaleString()} POINTS` : "POINTS & REWARDS"}
        </span>
        <span style={{ display: "block", fontSize: 12.5, color: "#A08A40", fontFamily: "'Barlow', sans-serif" }}>
          Check in at meets, trade points for rewards
        </span>
      </span>
      <span aria-hidden="true" style={{ fontSize: 20, color: "#A08A40" }}>›</span>
    </button>
  );
}

function JoinCard({ count }) {
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link: "open:membership" } }))}
      style={{ width: "100%", textAlign: "left", background: "var(--n-111111)", border: "1px solid #A855F7", borderRadius: 12, padding: "16px 18px", marginBottom: 16, color: "var(--n-f0f0f0)", cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}
    >
      <span style={{ display: "block", fontSize: 19, fontWeight: 900, letterSpacing: 0.4 }}>
        💎 {count} MEMBER {count === 1 ? "DISCOUNT" : "DISCOUNTS"} WITH TUNR+
      </span>
      <span style={{ display: "block", fontSize: 13, color: "var(--n-999999)", marginTop: 6, lineHeight: 1.5, fontFamily: "'Barlow', sans-serif" }}>
        Plus streak restores, your whole garage, profile colors and every Park Up level. One detail discount usually covers the year.
      </span>
      <span style={{ display: "block", marginTop: 10, fontSize: 14, fontWeight: 900, letterSpacing: 1.4, color: "var(--a-a855f7)" }}>SEE TUNR+ ›</span>
    </button>
  );
}

export function PerkCard({ perk, revealed, onReveal, user, onNeedAccount, onRequest = null }) {
  const locked = !perk.unlocked;
  const free = perk.members_only === false;

  return (
    <div
      style={{
        background: "var(--n-111111)",
        border: `1px solid ${locked ? "var(--n-1e1e1e)" : "var(--n-2a2a2a)"}`,
        borderRadius: 10,
        padding: "14px 16px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
        <div
          style={{
            width: 42,
            height: 42,
            borderRadius: 8,
            flexShrink: 0,
            background: "var(--n-161616)",
            border: "1px solid var(--n-242424)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            fontSize: 17,
          }}
        >
          {perk.partner_logo_url ? (
            <img
              src={perk.partner_logo_url}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            "🔧"
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, letterSpacing: 0.2 }}>
            {perk.partner_name}
          </div>
          <div style={{ fontSize: 10, color: "var(--n-555555)", letterSpacing: 1.4, fontWeight: 700 }}>
            {CATEGORY_LABELS[perk.partner_category] || "OTHER"}
            {perk.partner_city && ` · ${perk.partner_city.toUpperCase()}`}
          </div>
        </div>
        <div
          style={{
            flexShrink: 0,
            fontSize: 15,
            fontWeight: 900,
            color: "#0080F0",
            letterSpacing: 0.3,
          }}
        >
          {perk.discount_text}
          {free && (
            <div style={{ fontSize: 9.5, color: "#10B981", letterSpacing: 1.2, fontWeight: 800, textAlign: "right", marginTop: 2 }}>
              FREE
            </div>
          )}
        </div>
      </div>

      <div style={{ fontSize: 14, fontWeight: 700, marginTop: 11 }}>{perk.title}</div>
      {perk.description && (
        <div
          style={{
            fontSize: 12.5,
            color: "var(--n-999999)",
            marginTop: 4,
            lineHeight: 1.6,
            fontFamily: "'Barlow', sans-serif",
          }}
        >
          {perk.description}
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        {locked && free ? (
          <button className="action-btn" onClick={onNeedAccount} style={unlockButton}>
            FREE WITH AN ACCOUNT — SIGN UP TO GET THE CODE
          </button>
        ) : locked ? (
          <button
            className="action-btn"
            onClick={() => (user ? null : onNeedAccount())}
            style={{
              width: "100%",
              padding: "10px 0",
              background: "var(--n-161616)",
              border: "1px dashed var(--n-333333)",
              borderRadius: 8,
              color: "var(--n-666666)",
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: 1.2,
              fontFamily: "'Barlow Condensed', sans-serif",
            }}
          >
            🔒 MEMBERS ONLY
          </button>
        ) : revealed && perk.redemption_type === "code" ? (
          <div
            style={{
              padding: "11px 0",
              textAlign: "center",
              background: "var(--n-0c0c0c)",
              border: "1px dashed #0080F0",
              borderRadius: 8,
              color: "#0080F0",
              fontSize: 17,
              fontWeight: 900,
              letterSpacing: 4,
              fontFamily: "'Barlow Condensed', sans-serif",
            }}
          >
            {perk.code}
          </div>
        ) : onRequest ? (
          <>
            <button className="action-btn" onClick={onRequest} style={unlockButton}>
              🧽 REQUEST A DETAIL
            </button>
            <div style={{ fontSize: 11.5, color: "var(--n-777777)", marginTop: 6, fontFamily: "'Barlow', sans-serif" }}>
              Send a request in the app and we'll reply with a time and price. Your discount is included.
            </div>
          </>
        ) : perk.redemption_type === "show_screen" ? (
          <div
            style={{
              padding: "10px 12px",
              background: "rgba(0, 128, 240,0.08)",
              border: "1px solid rgba(0, 128, 240,0.4)",
              borderRadius: 8,
              color: "var(--a-3cabfd)",
              fontSize: 12.5,
              fontFamily: "'Barlow', sans-serif",
            }}
          >
            Show your TUNR member badge in store.
          </div>
        ) : (
          <button className="action-btn" onClick={onReveal} style={unlockButton}>
            {perk.redemption_type === "link" ? "OPEN THE OFFER" : "SHOW MY CODE"}
          </button>
        )}
      </div>

      {!locked && revealed && perk.redemption_type === "link" && webLink(perk.url) && (
        <a
          href={webLink(perk.url)}
          target="_blank"
          rel="noreferrer"
          style={{ ...unlockButton, display: "block", textAlign: "center", textDecoration: "none", marginTop: 8 }}
        >
          GO TO OFFER ↗
        </a>
      )}

      {perk.terms && (
        <div
          style={{
            fontSize: 11,
            color: "var(--n-555555)",
            marginTop: 9,
            lineHeight: 1.5,
            fontFamily: "'Barlow', sans-serif",
          }}
        >
          {perk.terms}
        </div>
      )}
    </div>
  );
}

const unlockButton = {
  width: "100%",
  padding: "10px 0",
  background: "rgba(0, 128, 240,0.12)",
  border: "1px solid #0080F0",
  borderRadius: 8,
  color: "#0080F0",
  fontSize: 12,
  fontWeight: 800,
  letterSpacing: 1.2,
  fontFamily: "'Barlow Condensed', sans-serif",
};

function Empty({ title, sub }) {
  return (
    <div
      style={{
        background: "var(--n-111111)",
        border: "1px solid var(--n-1e1e1e)",
        borderRadius: 10,
        padding: 34,
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 34, marginBottom: 10 }}>🎟</div>
      <div style={{ fontSize: 17, fontWeight: 700, color: "var(--n-666666)" }}>{title}</div>
      {sub && (
        <div
          style={{
            fontSize: 13,
            color: "var(--n-555555)",
            marginTop: 7,
            lineHeight: 1.6,
            fontFamily: "'Barlow', sans-serif",
          }}
        >
          {sub}
        </div>
      )}
    </div>
  );
}
