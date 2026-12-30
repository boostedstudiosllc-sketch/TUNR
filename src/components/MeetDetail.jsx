import { webLink } from "../lib/safeUrl.js";
import { activeTheme } from "../lib/theme.js";
import { eventCover } from "../lib/flyer.js";
import { useEffect, useState } from "react";
import { VIBES } from "../data/events.js";
import { displayDate, displayTime, isPast, isHappeningNow, nextOccurrence } from "../lib/dates.js";
import { loadRecapDay } from "../lib/recaps.js";
import { CarSilhouette } from "./MeetCard.jsx";
import Comments from "./Comments.jsx";
import ReportMeet from "./ReportMeet.jsx";
import ListingRequest from "./ListingRequest.jsx";
import { ClaimMeetCard } from "./ClaimMeet.jsx";
import PrivateAccess from "./PrivateAccess.jsx";
import Attendees from "./Attendees.jsx";
import MeetPhotos from "./MeetPhotos.jsx";
import CheckIn from "./CheckIn.jsx";
import { ShowcaseBanner } from "./MeetStyle.jsx";
import IssueFlag from "./IssueFlag.jsx";
import { track, loadGoingHistory } from "../lib/store.js";
import AdminFlyerButton from "./AdminFlyerButton.jsx";
import GoingTicker from "./GoingTicker.jsx";
import usePop from "./usePop.js";
import MeetWeather from "./MeetWeather.jsx";
import { directionsUrl, wazeUrl } from "../lib/geo.js";
import { openParked } from "../lib/parking.js";
import { GOING_AS, crowdLine } from "../lib/photographer.js";
import DirectionsIcon from "./DirectionsIcon.jsx";
import PromoteSheet from "./PromoteSheet.jsx";
import ShareSheet from "./ShareSheet.jsx";
import MeetAwardsCard from "./MeetAwards.jsx";
import MeetTickets from "./MeetTickets.jsx";
import RateMeet, { HostRep } from "./MeetRating.jsx";
import LotAlerts from "./LotAlerts.jsx";
import { useFlags } from "../lib/features.js";
import { BoostCard } from "./Boost.jsx";
import { CancelledBanner, CancelMeetButton } from "./MeetCancel.jsx";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

export default function MeetDetail({
  event,
  rsvp,
  goingAs = "car",
  onGoingAs,
  onClose,
  onRsvp,
  user,
  following,
  onToggleFollow,
  onEdit,
  onNeedAccount,
  onToast,
  onOpenHost,
  onOpenPerson,
  onJoined,
}) {
  // The owner or an accepted co-host.
  const canEdit = Boolean(user && event.canManage);
  const cohosts = event.cohosts || [];
  // Private meet the viewer isn't in: the address fields arrive as null from
  // the database, so everything that would expose a location stays out.
  const locked = Boolean(event.locked);

  // Counted for hosts' traction in the admin insights.
  useEffect(() => {
    track("meet_viewed", { eventId: event.id });
  }, [event.id]);

  // The going chart. Reloaded shortly after this viewer changes their
  // answer, once the RSVP has been saved.
  const [history, setHistory] = useState([]);
  const [promoting, setPromoting] = useState(false);
  const flags = useFlags(); // switched-off features (166) hide their buttons
  const on = (k) => flags[k] !== false;
  // Lot alerts (150) only around the meet's time: from 30 minutes before to the end.
  const lotLive = !event.cancelledAt && (isHappeningNow(event) || (() => {
    const next = nextOccurrence(event);
    return Boolean(next) && next - Date.now() < 30 * 60000 && next > Date.now();
  })());
  // The recap button shows only when this meet has one (152).
  const [recapDay, setRecapDay] = useState(null);
  useEffect(() => {
    setRecapDay(null);
    if (!user || !(event.recurrence || isPast(event, new Date()))) return;
    loadRecapDay(event.id)
      .then(setRecapDay)
      .catch(() => {}); // quiet: the recap button is extra; the meet shows without it
  }, [event.id, user?.id]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(
      () => loadGoingHistory(event.id).then((h) => alive && setHistory(h)),
      history.length ? 700 : 0
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [event.id, rsvp]);

  // The share card (Save / Copy Image / Copy Link / Share to…).
  const [sharing, setSharing] = useState(false);
  const [zoom, setZoom] = useState(null);
  const cover = eventCover(event); // the flyer first, else the host photo
  function share() {
    track("meet_shared", { eventId: event.id });
    setSharing(true);
  }


  const color = VIBES[event.vibe] || "#0080F0";
  const hasCoords = event.lat != null && event.lng != null;
  const directions = directionsUrl(event);
  const waze = wazeUrl(event);
  const sourceLink = webLink(event.sourceUrl); // a host-typed link: web links only

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        top: "env(safe-area-inset-top)",
        bottom: 0,
        width: "100%",
        maxWidth: 430,
        left: "50%",
        transform: "translateX(-50%)",
        background: "rgba(0,0,0,0.85)",
        zIndex: 200,
        display: "flex",
        alignItems: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          background: "var(--n-0f0f0f)",
          borderRadius: "16px 16px 0 0",
          border: "1px solid var(--n-1e1e1e)",
          maxHeight: "88vh",
          overflowY: "auto",
          animation: "slideUp 0.3s ease",
        }}
      >
        <div
          style={{
            position: "relative",
            height: 190,
            background: `linear-gradient(135deg, ${color}26, var(--n-0a0a0a) 70%)`,
          }}
        >
          {cover ? (
            // Tap the picture to see all of it (the top of the page only shows
            // a strip, and a flyer's fine print is unreadable there).
            <button
              type="button"
              onClick={() => setZoom(cover.url)}
              aria-label="Open the picture full screen"
              style={{ display: "block", width: "100%", height: "100%", padding: 0, border: "none", background: "none", cursor: "zoom-in" }}
            >
              <img
                src={cover.url}
                alt=""
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: cover.flyer ? "top" : "center",
                  display: "block",
                }}
              />
            </button>
          ) : (
            <CarSilhouette color={color} width={190} />
          )}
          {zoom && <FullScreenPicture url={zoom} alt={`Picture for ${event.title}`} onClose={() => setZoom(null)} />}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(0deg, var(--n-0f0f0f) 0%, transparent 60%)",
              pointerEvents: "none",
            }}
          />
          <button aria-label="Close"
            className="close-btn"
            onClick={onClose}
            style={{
              position: "absolute",
              top: 14,
              right: 14,
              background: "rgba(0,0,0,0.7)",
              border: "1px solid var(--n-333333)",
              color: "var(--n-ffffff)",
              borderRadius: "50%",
              width: 32,
              height: 32,
              fontSize: 16,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ✕
          </button>
          <div
            style={{
              position: "absolute",
              top: 14,
              left: 14,
              background: color,
              color: "var(--n-ffffff)",
              fontSize: 10,
              fontWeight: 800,
              padding: "3px 10px",
              borderRadius: 3,
              letterSpacing: 2,
            }}
          >
            {event.vibe}
          </div>
        </div>

        <div style={{ padding: "16px 20px 0" }}>
          <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.1 }}>{event.title}</div>
          <LotAlerts event={event} isHost={false} live={lotLive} onToast={onToast} part="banner" />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginTop: 6,
              flexWrap: "wrap",
            }}
          >
            <div
              onClick={() => onOpenHost && onOpenHost(event.host)}
              style={{
                fontSize: 13,
                color: "#0080F0",
                cursor: onOpenHost ? "pointer" : "default",
              }}
            >
              Hosted by @{event.host} {event.verified && "✓"}
              <HostRep host={event.host} eventId={event.id} style={{ display: "block", marginTop: 2 }} />
            </div>
            {cohosts.length > 0 && (
              <div style={{ fontSize: 12.5, color: "var(--n-999999)", width: "100%", marginTop: -4 }}>
                with{" "}
                {cohosts.map((c, i) => (
                  <span key={c}>
                    {i > 0 && ", "}
                    <span
                      onClick={() => onOpenHost && onOpenHost(c)}
                      style={{ color: "var(--a-3cabfd)", cursor: onOpenHost ? "pointer" : "default" }}
                    >
                      @{c}
                    </span>
                  </span>
                ))}
              </div>
            )}
            <button
              className="action-btn"
              onClick={() => (user ? onToggleFollow(event.host) : onNeedAccount())}
              style={{
                padding: "5px 12px",
                borderRadius: 20,
                background: following ? "rgba(0, 128, 240,0.15)" : "var(--n-1a1a1a)",
                border: `1px solid ${following ? "#0080F0" : "var(--n-2a2a2a)"}`,
                color: following ? "#0080F0" : "var(--n-888888)",
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: 1,
                fontFamily: "'Barlow Condensed', sans-serif",
              }}
            >
              {following ? "✓ FOLLOWING" : "+ FOLLOW"}
            </button>
          </div>

          <CancelledBanner event={event} />
          {event.issueFlag && (
            <div style={{ marginTop: 14 }}>
              <IssueFlag issue={event.issueFlag} count={event.issueCount} size="large" />
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 16 }}>
            <StatBox label="📅 DATE" value={displayDate(event)} />
            <StatBox label="🕐 TIME" value={displayTime(event)} />
            <StatBox
              label="👥 GOING"
              value={`${event.going} confirmed`}
              sub={!locked ? crowdLine(event) : ""}
            />
            <StatBox label="★ MAYBE" value={String(event.interested)} />
          </div>

          {!locked && <MeetWeather event={event} />}

          {!locked && history.length > 1 && (
            <div style={{ marginTop: 10 }}>
              <GoingTicker points={history} current={event.going} />
            </div>
          )}

          {!locked && (
            <div
              style={{
                background: "var(--n-161616)",
                border: "1px solid var(--n-222222)",
                borderRadius: 8,
                padding: "12px 14px",
                marginTop: 10,
              }}
            >
              <div style={{ fontSize: 9, color: "var(--n-555555)", letterSpacing: 1.5, marginBottom: 4 }}>
                📍 LOCATION
              </div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{event.location}</div>
              <div style={{ fontSize: 12, color: "var(--n-666666)", marginTop: 2 }}>
                {event.city}
                {event.distanceLabel && (
                  <span style={{ color: "var(--a-3cabfd)" }}> · {event.distanceLabel} away</span>
                )}
              </div>
            </div>
          )}

          <PrivateAccess
            event={event}
            user={user}
            onNeedAccount={onNeedAccount}
            onToast={onToast}
            onJoined={onJoined}
          />

          {hasCoords && MAPBOX_TOKEN && (
            <div
              style={{
                marginTop: 12,
                borderRadius: 8,
                overflow: "hidden",
                position: "relative",
                height: 160,
                border: "1px solid var(--n-222222)",
              }}
            >
              <img
                alt={`Map of ${event.location}`}
                width="100%"
                height="160"
                style={{ display: "block", objectFit: "cover", width: "100%", height: 160 }}
                src={`https://api.mapbox.com/styles/v1/mapbox/${activeTheme() === "light" ? "light" : "dark"}-v11/static/pin-l+FF4500(${event.lng},${event.lat})/${event.lng},${event.lat},13,0/400x160@2x?access_token=${MAPBOX_TOKEN}`}
              />
              {/* Mapbox's terms: static maps credit Mapbox and OpenStreetMap. */}
              <div style={{ position: "absolute", right: 0, bottom: 0, padding: "1px 6px", fontSize: 9.5, fontFamily: "'Barlow', sans-serif", background: "rgba(var(--ink),0.75)", color: "var(--n-333333)", borderTopLeftRadius: 6 }}>
                © <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noreferrer" style={{ color: "var(--n-333333)" }}>Mapbox</a> ©{" "}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: "var(--n-333333)" }}>OpenStreetMap</a>
              </div>
            </div>
          )}

          {!locked && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 11, color: "var(--n-555555)", letterSpacing: 2, marginBottom: 8 }}>
                ABOUT THIS MEET
              </div>
              <div
                style={{
                  fontSize: 14,
                  color: "var(--n-aaaaaa)",
                  lineHeight: 1.6,
                  fontFamily: "'Barlow', sans-serif",
                  fontWeight: 400,
                }}
              >
                {event.description}
              </div>
            </div>
          )}

          {!locked && event.flyerUrl && <Flyer url={event.flyerUrl} title={event.title} />}
          {/* The flyer took the top spot, so the host's own photo shows here. */}
          {!locked && event.flyerUrl && event.photoUrl && <Flyer url={event.photoUrl} title={event.title} label="PHOTO" />}

          <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            {event.tags.map((tag) => (
              <span
                key={tag}
                style={{
                  background: "var(--n-1a1a1a)",
                  border: "1px solid var(--n-2a2a2a)",
                  color: "var(--n-777777)",
                  fontSize: 11,
                  padding: "5px 12px",
                  borderRadius: 4,
                  letterSpacing: 0.8,
                  fontWeight: 600,
                }}
              >
                {tag}
              </span>
            ))}
          </div>

          {!locked && (
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              {directions && (
                <a
                  href={directions}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    flex: 1,
                    padding: "12px 0",
                    background: "linear-gradient(135deg,var(--n-1a2a1a),var(--n-0f1f0f))",
                    border: "1px solid #10B981",
                    borderRadius: 10,
                    color: "#10B981",
                    fontSize: 13,
                    fontWeight: 800,
                    letterSpacing: 1.5,
                    fontFamily: "'Barlow Condensed',sans-serif",
                    textDecoration: "none",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  🗺 NAVIGATE
                </a>
              )}
              {waze && (
                <a
                  href={waze}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Directions in Waze"
                  style={{ flex: 1, padding: "12px 0", background: "var(--n-0f1a1f)", border: "1px solid #33CCFF", borderRadius: 10, color: "var(--a-33ccff)", fontSize: 13, fontWeight: 800, letterSpacing: 1.5, fontFamily: "'Barlow Condensed',sans-serif", textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  🚙 WAZE
                </a>
              )}
            </div>
          )}
          {!locked && (
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <a
                href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
                  event.title
                )}&location=${encodeURIComponent(
                  event.location + ", " + event.city
                )}&details=${encodeURIComponent("Car meet via TUNR.")}`}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{
                  flex: 1,
                  padding: "12px 0",
                  background: "var(--n-111111)",
                  border: "1px solid var(--n-2a2a2a)",
                  borderRadius: 10,
                  color: "var(--n-888888)",
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: 1.5,
                  fontFamily: "'Barlow Condensed',sans-serif",
                  textDecoration: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                📅 CALENDAR
              </a>
              {on("parked_car") && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openParked({ id: event.id, title: event.title });
                  }}
                  style={{
                    flex: 1,
                    padding: "12px 0",
                    background: "var(--n-111111)",
                    border: "1px solid var(--n-2a2a2a)",
                    borderRadius: 10,
                    color: "var(--n-888888)",
                    fontSize: 13,
                    fontWeight: 800,
                    letterSpacing: 1.5,
                    fontFamily: "'Barlow Condensed',sans-serif",
                    cursor: "pointer",
                  }}
                >
                  🅿️ PARKED
                </button>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button
              className="action-btn"
              onClick={share}
              style={{
                flex: 1,
                padding: "12px 0",
                background: "var(--n-111111)",
                border: "1px solid var(--n-2a2a2a)",
                borderRadius: 10,
                color: "var(--n-888888)",
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: 1.5,
                fontFamily: "'Barlow Condensed', sans-serif",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              ↗ SHARE
            </button>
            {canEdit && (
              <button
                className="action-btn"
                onClick={onEdit}
                style={{
                  flex: 1,
                  padding: "12px 0",
                  background: "rgba(0, 128, 240,0.12)",
                  border: "1px solid #0080F0",
                  borderRadius: 10,
                  color: "#0080F0",
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: 1.5,
                  fontFamily: "'Barlow Condensed', sans-serif",
                }}
              >
                ✎ EDIT
              </button>
            )}
          </div>
          {canEdit && on("promote") && !event.cancelledAt && !isPast(event, new Date()) && (
            <button
              className="action-btn"
              onClick={() => setPromoting(true)}
              style={{ width: "100%", marginTop: 10, padding: "12px 0", background: event.promoted ? "rgba(16,185,129,0.12)" : "linear-gradient(90deg, #FACC15, #F59E0B)", border: event.promoted ? "1px solid #10B981" : "none", borderRadius: 10, color: event.promoted ? "#10B981" : "#111", fontSize: 14, fontWeight: 900, letterSpacing: 1.5, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              {event.promoted ? "⭐ PROMOTED · SEE OR UPGRADE" : "🚀 PROMOTE THIS MEET"}
            </button>
          )}
          {canEdit && (event.cancelledAt || !isPast(event, new Date())) && <CancelMeetButton event={event} onChanged={onJoined} onToast={onToast} />}
          {user && !canEdit && <AdminFlyerButton event={event} user={user} onChanged={onJoined} onToast={onToast} />}
          {promoting && <PromoteSheet event={event} onClose={() => setPromoting(false)} />}
          {sharing && <ShareSheet kind="meet" title="Share meet" data={{ ...event, when: `${displayDate(event)} · ${displayTime(event)}`, goingCount: event.going }} onClose={() => setSharing(false)} onToast={onToast} />}
          <LotAlerts event={event} isHost={canEdit} live={lotLive} onToast={onToast} part="panel" />
          {user && <RateMeet eventId={event.id} onToast={onToast} />}
          {user && recapDay && (
            <button
              className="action-btn"
              onClick={() => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link: `recap:${event.id}:${recapDay}` } }))}
              style={{ width: "100%", marginTop: 10, padding: "11px 0", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 10, color: "var(--n-f0f0f0)", fontSize: 13, fontWeight: 800, letterSpacing: 1.5, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              📸 {event.recurrence ? "LAST MEET'S RECAP" : "SEE THE RECAP"}
            </button>
          )}
          {on("tickets") && <MeetTickets event={event} user={user} onNeedAccount={onNeedAccount} onToast={onToast} />}
          <BoostCard event={event} user={user} onToast={onToast} />
          <MeetAwardsCard event={event} user={user} canEdit={canEdit} onNeedAccount={onNeedAccount} onToast={onToast} />

          {event.meetStyle === "showcase" && <ShowcaseBanner note={locked ? "" : event.showcaseNote} />}

          {!locked && (
            <CheckIn event={event} user={user} onChanged={onJoined} onNeedAccount={onNeedAccount} onToast={onToast} />
          )}

          {event.source && (
            <div
              style={{
                marginTop: 12,
                background: "var(--n-111111)",
                border: "1px solid var(--n-1e1e1e)",
                borderRadius: 10,
                padding: "10px 14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ fontSize: 11, color: "var(--n-555555)" }}>via {event.source}</div>
              {sourceLink && (
                <a
                  href={sourceLink}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    padding: "5px 12px",
                    background: "var(--n-1a1a1a)",
                    border: "1px solid var(--n-2a2a2a)",
                    borderRadius: 8,
                    color: "var(--n-888888)",
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: 1,
                    fontFamily: "'Barlow Condensed',sans-serif",
                    textDecoration: "none",
                  }}
                >
                  VIEW SOURCE
                </a>
              )}
            </div>
          )}

          {!locked && <Attendees eventId={event.id} goingCount={event.going} />}

          {!locked && (
            <MeetPhotos
              eventId={event.id}
              user={user}
              isHost={canEdit}
              onNeedAccount={onNeedAccount}
              onToast={onToast}
            />
          )}

          {!locked && (
            <Comments
              eventId={event.id}
              user={user}
              onNeedAccount={onNeedAccount}
              onToast={onToast}
              onOpenPerson={onOpenPerson}
            />
          )}

          {event.imported && !locked && <ClaimMeetCard event={event} user={user} onNeedAccount={onNeedAccount} onToast={onToast} onClaimed={onJoined} />}
          {event.imported && !locked && <ListingRequest event={event} />}

          <ReportMeet eventId={event.id} user={user} onNeedAccount={onNeedAccount} />

          {!locked && (
            <ActionBar
              rsvp={rsvp}
              onRsvp={(status) => onRsvp(event.id, status)}
              goingAs={goingAs}
              onGoingAs={onGoingAs}
              directions={directions}
              cancelled={Boolean(event.cancelledAt)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value, sub }) {
  return (
    <div
      style={{
        background: "var(--n-161616)",
        border: "1px solid var(--n-222222)",
        borderRadius: 8,
        padding: "10px 12px",
      }}
    >
      <div style={{ fontSize: 9, color: "var(--n-555555)", letterSpacing: 1.5, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: "var(--n-888888)", marginTop: 2, fontFamily: "'Barlow', sans-serif" }}>{sub}</div>}
    </div>
  );
}

// The organizer's flyer, whole. Tap for full screen to read the fine print.
function Flyer({ url, title, label = "FLYER" }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 11, color: "var(--n-555555)", letterSpacing: 2, marginBottom: 8 }}>{label}</div>
      <button
        onClick={() => setOpen(true)}
        aria-label={`Open the ${label.toLowerCase()} full screen`}
        style={{
          display: "block",
          width: "100%",
          padding: 0,
          background: "var(--n-0a0a0a)",
          border: "1px solid var(--n-222222)",
          borderRadius: 10,
          overflow: "hidden",
          cursor: "zoom-in",
        }}
      >
        <img
          src={url}
          alt={`${label === "FLYER" ? "Flyer" : "Photo"} for ${title}`}
          loading="lazy"
          style={{ width: "100%", maxHeight: 520, objectFit: "contain", display: "block" }}
        />
      </button>
      {open && <FullScreenPicture url={url} alt={`Flyer for ${title}`} onClose={() => setOpen(false)} />}
    </div>
  );
}

// Stays at the bottom of the meet while you scroll: your answer, and the way there.
function ActionBar({ rsvp, onRsvp, goingAs, onGoingAs, directions, cancelled }) {
  const pop = usePop(rsvp);
  const options = [
    { id: "going", label: "GOING", on: "✓ GOING", color: "#0080F0", fill: true },
    { id: "interested", label: "MAYBE", on: "★ MAYBE", color: "var(--a-3cabfd)" },
    { id: "not_going", label: "NOT GOING", on: "✕ NOT GOING", color: "var(--n-888888)" },
  ];
  return (
    <div
      style={{
        position: "sticky",
        bottom: 0,
        margin: "22px -20px 0",
        padding: "12px 20px 18px",
        background: "linear-gradient(0deg, var(--n-0f0f0f) 82%, rgba(var(--base),0))",
        zIndex: 2,
      }}
    >
      {rsvp === "going" && onGoingAs && (
        <div role="group" aria-label="Going as" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <span style={{ fontSize: 10, color: "var(--n-666666)", letterSpacing: 1.2, fontWeight: 700, flexShrink: 0 }}>GOING AS</span>
          {GOING_AS.map((g) => {
            const active = goingAs === g.id;
            return (
              <button
                key={g.id}
                aria-pressed={active}
                onClick={() => onGoingAs(g.id)}
                style={{
                  flex: 1,
                  padding: "7px 0",
                  borderRadius: 16,
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: 0.6,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  background: active ? "rgba(0, 128, 240,0.16)" : "var(--n-161616)",
                  color: active ? "var(--a-3cabfd)" : "var(--n-888888)",
                  border: `1px solid ${active ? "#0080F0" : "var(--n-2a2a2a)"}`,
                  fontFamily: "'Barlow Condensed', sans-serif",
                }}
              >
                {g.label}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        {cancelled && !rsvp && (
          <div style={{ flex: 1, padding: "13px 0", textAlign: "center", borderRadius: 8, border: "1px solid var(--n-2a2a2a)", color: "var(--a-f87171)", fontSize: 12.5, fontWeight: 800, letterSpacing: 1.2, fontFamily: "'Barlow Condensed', sans-serif" }}>
            ❌ CANCELLED · NOT TAKING RSVPS
          </div>
        )}
        {(cancelled && !rsvp ? [] : cancelled ? options.filter((o) => o.id === rsvp) : options).map((o) => {
          const active = rsvp === o.id;
          return (
            <button
              key={o.id}
              className={`action-btn${active ? pop : ""}`}
              aria-pressed={active}
              onClick={() => onRsvp(o.id)}
              style={{
                flex: o.id === "going" ? 1.25 : 1,
                padding: "13px 0",
                background: active ? (o.fill ? o.color : "var(--n-1a1a1a)") : "var(--n-161616)",
                color: active ? (o.fill ? "var(--n-ffffff)" : o.color) : "var(--n-777777)",
                border: active && !o.fill ? `1px solid ${o.color}` : active ? "none" : "1px solid var(--n-2a2a2a)",
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 800,
                letterSpacing: 1.2,
                fontFamily: "'Barlow Condensed', sans-serif",
                boxShadow: active && o.fill ? "0 4px 20px rgba(0, 128, 240,0.4)" : "none",
              }}
            >
              {active ? o.on : o.label}
            </button>
          );
        })}
        {directions && (
          <a
            href={directions}
            target="_blank"
            rel="noreferrer"
            aria-label="Directions in Maps"
            style={{
              flex: "0 0 48px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 8,
              background: "var(--n-0f1f0f)",
              border: "1px solid #10B981",
              color: "#10B981",
              fontSize: 16,
              textDecoration: "none",
              lineHeight: 1,
            }}
          >
            <DirectionsIcon size={20} />
            <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: 0.8, marginTop: 3, fontFamily: "'Barlow Condensed', sans-serif" }}>
              MAPS
            </span>
          </a>
        )}
      </div>
    </div>
  );
}

// A picture over the whole screen; tap anywhere (or ✕ CLOSE) to go back.
function FullScreenPicture({ url, alt, onClose }) {
  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        top: "env(safe-area-inset-top)",
        zIndex: 400,
        background: "rgba(0,0,0,0.95)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 12,
        cursor: "zoom-out",
        animation: "fadeIn 0.2s ease",
      }}
    >
      <img src={url} alt={alt} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      <div
        style={{
          position: "absolute",
          top: 16,
          right: 16,
          color: "var(--n-ffffff)",
          fontSize: 13,
          fontWeight: 800,
          letterSpacing: 1,
          background: "rgba(0,0,0,0.6)",
          border: "1px solid var(--n-444444)",
          borderRadius: 16,
          padding: "6px 12px",
        }}
      >
        ✕ CLOSE
      </div>
    </div>
  );
}
