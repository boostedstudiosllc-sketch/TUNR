import { useEffect, useRef, useState } from "react";
import { webLink } from "../lib/safeUrl.js";
import {
  kindLabel,
  joinClub,
  leaveClub,
  setClubOnProfile,
  manageClubMember,
  loadClubPeople,
  loadClubMeets,
  loadClubMessages,
  sendClubMessage,
  deleteClubMessage,
  subscribeToClub,
  updateClub,
  deleteClub,
} from "../lib/community.js";
import { useAccount } from "../lib/account.js";
import { displayDate } from "../lib/dates.js";
import { Logo, ReportSheet, Author } from "./CommunityBits.jsx";
import { ConfirmToChat } from "./ConfirmEmail.jsx";
import Sheet, { muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import { uploadEventPhoto } from "../lib/store.js";
import { compressImage } from "../lib/image.js";

const ROLE = { owner: "OWNER", admin: "ADMIN" };
const KIND_ART = { car_club: "linear-gradient(135deg, var(--n-0b2a52), #0080F0 55%, #38bdf8)", crew: "linear-gradient(135deg, #3b0764, #7c3aed 55%, #f472b6)", photo: "linear-gradient(135deg, var(--n-1f2937), #475569 55%, #facc15)" };
const WELCOMES = ["Welcome! 👋", "Glad you're here 🔥", "What do you drive? 🚗"];

// The club's socials, as links.
function socials(club) {
  return [
    club.instagram && ["📸", "Instagram", `https://instagram.com/${club.instagram}`],
    club.tiktok && ["🎵", "TikTok", `https://www.tiktok.com/@${club.tiktok}`],
    webLink(club.website) && ["🌐", "Website", webLink(club.website)],
  ].filter(Boolean);
}

// A club: who's in it, join or leave, requests for the people running it,
// the meets members are going to, and the club chat.
export default function ClubView({ club, user, events = [], onClose, onToast, onNeedAccount, onOpenPerson, onOpenMeet, onChanged }) {
  const [people, setPeople] = useState([]);
  const [meets, setMeets] = useState([]);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const role = club.my_role;
  const inClub = role === "owner" || role === "admin" || role === "member";
  const runs = role === "owner" || role === "admin";
  const me = people.find((p) => user && p.user_id === user.id);

  function refresh() {
    loadClubPeople(club.id)
      .then(setPeople)
      .catch((e) => setError(e.message));
    if (inClub) {
      loadClubMeets(club.id)
        .then(setMeets)
        .catch((e) => setError(e.message));
      loadClubMessages(club.id)
        .then(setMessages)
        .catch((e) => setError(e.message));
    }
  }

  useEffect(() => {
    refresh();
    if (inClub) return subscribeToClub(club.id, refresh);
  }, [club.id, role]);

  async function act(fn, message) {
    setBusy(true);
    try {
      await fn();
      if (message) onToast(message);
      onChanged();
      refresh();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  }

  const members = people.filter((p) => p.status === "member");
  const requests = people.filter((p) => p.status === "requested");
  const upcoming = meets
    .map((m) => ({ ...m, event: events.find((e) => e.id === m.event_id) }))
    .filter((m) => m.event);

  return (
    <Sheet onClose={onClose} label={club.name} zIndex={265}>
      {/* Banner: the club's cover photo, or a color for its kind. */}
      <div
        aria-hidden="true"
        style={{
          height: 128,
          borderRadius: 14,
          marginBottom: -34,
          background: club.cover_url ? `center / cover no-repeat url("${club.cover_url}")` : KIND_ART[club.kind] || KIND_ART.car_club,
          boxShadow: "inset 0 -50px 40px -20px rgba(0,0,0,0.55)",
        }}
      />
      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", padding: "0 10px" }}>
        <span style={{ borderRadius: 14, border: "3px solid var(--n-0d0d0d)", background: "var(--n-0d0d0d)", lineHeight: 0 }}>
          <Logo url={club.logo_url} fallback={kindLabel(club.kind).split(" ")[0]} size={64} />
        </span>
        <div style={{ minWidth: 0, paddingBottom: 2 }}>
          <div style={{ fontSize: 22, fontWeight: 900, lineHeight: 1.1 }}>{club.name}</div>
          <div style={{ fontSize: 12, color: "var(--n-888888)", marginTop: 3 }}>
            {kindLabel(club.kind)} · {club.visibility === "private" ? "🔒 Private" : "🌐 Public"}
            {club.city ? ` · ${club.city}` : ""}
          </div>
          <div style={{ fontSize: 12, color: "var(--n-888888)" }}>{club.members} {club.members === 1 ? "member" : "members"}</div>
        </div>
      </div>
      {editing ? (
        <ClubEdit club={club} user={user} onDone={() => (setEditing(false), onChanged())} onToast={onToast} />
      ) : (
        club.description && <div style={{ ...muted, marginTop: 10, whiteSpace: "pre-wrap" }}>{club.description}</div>
      )}
      {!editing && socials(club).length > 0 && (
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          {socials(club).map(([icon, name, href]) => (
            <a key={name} href={href} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 999, background: "var(--n-161a20)", border: "1px solid var(--n-2a2e36)", color: "var(--n-e6e6e6)", fontSize: 13, fontWeight: 800, textDecoration: "none" }}>
              <span aria-hidden="true">{icon}</span>
              {name}
            </a>
          ))}
        </div>
      )}
      {error && <div role="alert" style={{ ...muted, color: "var(--a-ef4444)", marginTop: 8 }}>{error}</div>}

      {/* Join / leave */}
      <div style={{ marginTop: 14 }}>
        {!role && (
          <button
            disabled={busy}
            onClick={() => (user ? act(() => joinClub(club.id, user.id), club.visibility === "private" ? "Request sent — you'll get an alert when they answer" : `Welcome to ${club.name}`) : onNeedAccount())}
            style={bigButton}
          >
            {club.visibility === "private" ? "🔒 ASK TO JOIN" : "+ JOIN CLUB"}
          </button>
        )}
        {role === "requested" && (
          <button disabled={busy} onClick={() => act(() => leaveClub(club.id, user.id), "Request cancelled")} style={quietButton}>
            REQUESTED · CANCEL
          </button>
        )}
        {inClub && me && (
          <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer", fontSize: 13, color: "var(--n-cccccc)" }}>
            <input
              type="checkbox"
              checked={me.show_on_profile !== false}
              onChange={(e) => act(() => setClubOnProfile(club.id, user.id, e.target.checked), e.target.checked ? "Shows on your profile" : "Hidden from your profile")}
              style={{ accentColor: "#0080F0", width: 16, height: 16 }}
            />
            Show this club on my profile
          </label>
        )}
      </div>

      {/* Requests, for the people running it */}
      {runs && requests.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={label}>WANT TO JOIN ({requests.length})</div>
          {requests.map((p) => (
            <Row key={p.user_id} p={p} onOpen={() => onOpenPerson(p.user_id)}>
              <button disabled={busy} onClick={() => act(() => manageClubMember(club.id, p.user_id, "accept"), `@${p.username} is in`)} style={small("#0080F0", "var(--n-ffffff)")}>
                ACCEPT
              </button>
              <button disabled={busy} onClick={() => act(() => manageClubMember(club.id, p.user_id, "remove"), "Declined")} style={small("var(--n-1a1a1a)", "var(--n-999999)")}>
                DECLINE
              </button>
            </Row>
          ))}
        </div>
      )}

      {/* Meets members are going to */}
      {inClub && upcoming.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={label}>WHERE THE CLUB'S GOING</div>
          {upcoming.slice(0, 6).map((m, i) => (
            i === 0 ? (
              <button
                key={m.event_id}
                onClick={() => onOpenMeet(m.event)}
                style={{ display: "block", width: "100%", textAlign: "left", background: "linear-gradient(160deg, var(--n-0b2a52), var(--n-111111))", border: "1px solid #1d4ed8", borderRadius: 12, padding: 12, color: "var(--n-f0f0f0)", cursor: "pointer", marginBottom: 8 }}
              >
                <span style={{ display: "block", fontSize: 10.5, fontWeight: 900, letterSpacing: 1.5, color: "#FACC15" }}>DON'T MISS THIS ONE</span>
                <span style={{ display: "block", fontSize: 18, fontWeight: 900, marginTop: 3 }}>{m.event.title}</span>
                <span style={{ display: "block", fontSize: 12.5, color: "var(--a-9db7cf)", marginTop: 2 }}>
                  {displayDate(m.event)} · {m.event.city} · <b style={{ color: "var(--a-3cabfd)" }}>{m.members_going} going</b>
                </span>
              </button>
            ) : (
            <button
              key={m.event_id}
              onClick={() => onOpenMeet(m.event)}
              style={{ display: "flex", width: "100%", gap: 10, alignItems: "center", textAlign: "left", background: "var(--n-111111)", border: "1px solid var(--n-222222)", borderRadius: 8, padding: "9px 11px", color: "var(--n-e6e6e6)", cursor: "pointer", marginBottom: 6 }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 14, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.event.title}</span>
                <span style={{ display: "block", fontSize: 11.5, color: "var(--n-777777)" }}>{displayDate(m.event)} · {m.event.city}</span>
              </span>
              <span style={{ fontSize: 12, color: "var(--a-3cabfd)", fontWeight: 800, whiteSpace: "nowrap" }}>{m.members_going} going</span>
            </button>
            )
          ))}
        </div>
      )}

      {/* Members */}
      {(club.visibility === "public" || inClub) && (
        <div style={{ marginTop: 16 }}>
          <div style={label}>MEMBERS ({members.length})</div>
          {members.map((p) => (
            <Row key={p.user_id} p={p} onOpen={() => onOpenPerson(p.user_id)}>
              {ROLE[p.role] && <span style={{ fontSize: 10, color: "var(--a-3cabfd)", fontWeight: 800, letterSpacing: 1 }}>{ROLE[p.role]}</span>}
              {runs && p.role !== "owner" && p.user_id !== user?.id && (role === "owner" || p.role === "member") && (
                <>
                  {role === "owner" && (
                    <button disabled={busy} onClick={() => act(() => manageClubMember(club.id, p.user_id, p.role === "admin" ? "make_member" : "make_admin"), p.role === "admin" ? "Now a member" : `@${p.username} is an admin`)} style={small("var(--n-1a1a1a)", "var(--n-999999)")}>
                      {p.role === "admin" ? "UN-ADMIN" : "MAKE ADMIN"}
                    </button>
                  )}
                  <button disabled={busy} onClick={() => act(() => manageClubMember(club.id, p.user_id, "remove"), `Removed @${p.username}`)} style={small("var(--n-1a1a1a)", "var(--n-999999)")}>
                    REMOVE
                  </button>
                </>
              )}
            </Row>
          ))}
        </div>
      )}
      {club.visibility === "private" && !inClub && (
        <div style={{ ...muted, marginTop: 14 }}>🔒 Members and the club chat are only visible to people in the club.</div>
      )}

      {inClub && <ClubChat club={club} user={user} messages={messages} runs={runs} onSent={refresh} onToast={onToast} onOpenPerson={onOpenPerson} />}

      {/* Leave / manage */}
      <div style={{ display: "flex", gap: 14, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 16 }}>
        {runs && (
          <button onClick={() => setEditing((v) => !v)} style={linkBtn}>
            🛠 edit club
          </button>
        )}
        {inClub && role !== "owner" && (
          <button disabled={busy} onClick={() => act(() => leaveClub(club.id, user.id), `You left ${club.name}`)} style={linkBtn}>
            leave club
          </button>
        )}
        {role === "owner" &&
          (confirmDelete ? (
            <button
              disabled={busy}
              onClick={() =>
                deleteClub(club.id)
                  .then(() => {
                    onToast("Club deleted");
                    onChanged();
                    onClose();
                  })
                  .catch((e) => onToast(e.message))
              }
              style={{ ...linkBtn, color: "var(--a-ef4444)" }}
            >
              tap again to delete the club for everyone
            </button>
          ) : (
            <button onClick={() => setConfirmDelete(true)} style={linkBtn}>
              delete club
            </button>
          ))}
        {user && role !== "owner" && (
          <button onClick={() => setReport(true)} style={linkBtn}>
            🚩 report
          </button>
        )}
      </div>
      {report && <ReportSheet type="club" id={club.id} onClose={() => setReport(false)} onToast={onToast} />}
    </Sheet>
  );
}

function ClubEdit({ club, user, onDone, onToast }) {
  const [description, setDescription] = useState(club.description || "");
  const [city, setCity] = useState(club.city || "");
  const [visibility, setVisibility] = useState(club.visibility);
  const [cover, setCover] = useState(club.cover_url || "");
  const [uploading, setUploading] = useState(false);
  const [instagram, setInstagram] = useState(club.instagram || "");
  const [tiktok, setTiktok] = useState(club.tiktok || "");
  const [website, setWebsite] = useState(club.website || "");
  const handle = (v) => v.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?(instagram\.com|tiktok\.com)\/@?/i, "").replace(/\/.*$/, "");

  async function pickCover(file) {
    if (!file) return;
    setUploading(true);
    try {
      setCover(await uploadEventPhoto(await compressImage(file, { maxDim: 1400 }), user.id));
    } catch (e) {
      onToast(e.message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={{ marginTop: 10, background: "var(--n-121212)", border: "1px solid var(--n-222222)", borderRadius: 10, padding: 12 }}>
      <div style={label}>COVER PHOTO</div>
      <label style={{ display: "block", height: 90, borderRadius: 10, cursor: "pointer", background: cover ? `center / cover no-repeat url("${cover}")` : "var(--n-1a1d23)", border: "1px dashed var(--n-3a4250)", color: "var(--n-9aa4b2)", fontSize: 13, fontWeight: 800, textAlign: "center", lineHeight: "90px" }}>
        {uploading ? "Uploading…" : cover ? "" : "📷 Add a wide photo of the club"}
        <input type="file" accept="image/*" onChange={(e) => pickCover(e.target.files?.[0])} style={{ display: "none" }} />
      </label>
      {cover && (
        <button onClick={() => setCover("")} style={{ ...linkBtn, marginTop: 4 }}>
          remove cover
        </button>
      )}
      <div style={label}>CITY</div>
      <input style={field} maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} />
      <div style={{ ...label, marginTop: 10 }}>ABOUT</div>
      <textarea style={{ ...field, minHeight: 70 }} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ ...label, marginTop: 10 }}>INSTAGRAM</div>
      <input style={field} placeholder="clubname" maxLength={60} value={instagram} onChange={(e) => setInstagram(e.target.value)} />
      <div style={{ ...label, marginTop: 10 }}>TIKTOK</div>
      <input style={field} placeholder="clubname" maxLength={60} value={tiktok} onChange={(e) => setTiktok(e.target.value)} />
      <div style={{ ...label, marginTop: 10 }}>WEBSITE</div>
      <input style={field} placeholder="https://" maxLength={200} value={website} onChange={(e) => setWebsite(e.target.value)} />
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, fontSize: 13, color: "var(--n-cccccc)" }}>
        <input type="checkbox" checked={visibility === "private"} onChange={(e) => setVisibility(e.target.checked ? "private" : "public")} style={{ accentColor: "#0080F0" }} />
        Private — approve who joins
      </label>
      <button
        onClick={() =>
          updateClub(club.id, {
            description: description.trim() || null,
            city: city.trim() || null,
            visibility,
            cover_url: cover || null,
            instagram: handle(instagram) || null,
            tiktok: handle(tiktok) || null,
            website: website.trim() ? (/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`) : null,
          })
            .then(() => {
              onToast("Club updated");
              onDone();
            })
            .catch((e) => onToast(e.message))
        }
        style={{ ...quietButton, marginTop: 10, padding: "10px 0" }}
      >
        SAVE
      </button>
    </div>
  );
}

function ClubChat({ club, user, messages, runs, onSent, onToast, onOpenPerson }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const account = useAccount();
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  async function send(body = text) {
    if (!body.trim()) return;
    setSending(true);
    try {
      await sendClubMessage(club.id, body, user.id);
      if (body === text) setText("");
      onSent();
    } catch (e) {
      onToast(e.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ marginTop: 18 }}>
      <div style={label}>CLUB CHAT</div>
      <div style={{ background: "var(--n-121212)", border: "1px solid var(--n-222222)", borderRadius: 10, padding: 10, maxHeight: 300, overflowY: "auto" }}>
        {messages.length === 0 ? (
          <div style={{ ...muted, fontSize: 12.5 }}>Only members see this. Plan a cruise, share a shoot, say hi.</div>
        ) : (
          messages.map((m, i) =>
            m.kind === "joined" ? (
              <Joined
                key={m.id}
                m={m}
                // Quick welcomes on the newest few joins, not your own.
                replies={m.user_id !== user.id && i >= messages.length - 12 && !(account && !account.confirmed)}
                sending={sending}
                onReply={(w) => send(`@${m.username} ${w}`)}
                onOpenPerson={onOpenPerson}
              />
            ) : (
            <div key={m.id} style={{ marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Author name={m.username} photographer={m.photographer} photographerVerified={m.photographer_verified} onOpen={() => onOpenPerson(m.user_id)} />
                {ROLE[m.role] && <span style={{ fontSize: 9.5, color: "var(--a-3cabfd)", fontWeight: 800 }}>{ROLE[m.role]}</span>}
                <span style={{ fontSize: 10.5, color: "var(--n-555555)" }}>{new Date(m.created_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                {(m.user_id === user.id || runs) && (
                  <button
                    onClick={() =>
                      deleteClubMessage(m.id)
                        .then(onSent)
                        .catch((e) => onToast(e.message))
                    }
                    style={{ ...linkBtn, fontSize: 10.5, color: "var(--n-555555)" }}
                  >
                    delete
                  </button>
                )}
              </div>
              <div style={{ fontSize: 13.5, color: "var(--n-e6e6e6)", lineHeight: 1.45, overflowWrap: "anywhere", fontFamily: "'Barlow', sans-serif" }}>{m.body}</div>
            </div>
            )
          )
        )}
        <div ref={end} />
      </div>
      {account && !account.confirmed ? (
        <ConfirmToChat />
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input style={{ ...field, flex: 1 }} placeholder="Message the club" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
          <button disabled={sending || !text.trim()} onClick={() => send()} style={{ ...bigButton, width: 70, padding: 0 }}>
            SEND
          </button>
        </div>
      )}
    </div>
  );
}

// "@x joined the club", with one-tap welcomes.
function Joined({ m, replies, sending, onReply, onOpenPerson }) {
  return (
    <div style={{ margin: "4px 0 10px", padding: "8px 10px", borderRadius: 10, background: "rgba(0,128,240,0.08)", border: "1px solid #12355e" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--n-c9d1dc)" }}>
        <span aria-hidden="true">👋</span>
        <Author name={m.username} photographer={m.photographer} photographerVerified={m.photographer_verified} onOpen={() => onOpenPerson(m.user_id)} />
        <span>joined the club</span>
        <span style={{ fontSize: 10.5, color: "var(--n-555555)", marginLeft: "auto" }}>{new Date(m.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
      </div>
      {replies && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 7 }}>
          {WELCOMES.map((w) => (
            <button key={w} disabled={sending} onClick={() => onReply(w)} style={{ padding: "5px 10px", borderRadius: 999, border: "1px solid var(--n-2a3646)", background: "var(--n-161a20)", color: "var(--n-e6e6e6)", fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
              {w}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ p, onOpen, children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--n-1a1a1a)" }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <Author name={p.username} photographer={p.photographer} photographerVerified={p.photographer_verified} onOpen={onOpen} />
      </span>
      {children}
    </div>
  );
}

const linkBtn = { background: "none", border: "none", padding: 0, color: "var(--n-777777)", fontSize: 11.5, fontWeight: 700, cursor: "pointer" };
const small = (bg, color) => ({
  padding: "6px 9px",
  background: bg,
  color,
  border: bg === "var(--n-1a1a1a)" ? "1px solid var(--n-2a2a2a)" : "none",
  borderRadius: 6,
  fontSize: 10.5,
  fontWeight: 800,
  letterSpacing: 0.6,
  cursor: "pointer",
  fontFamily: "'Barlow Condensed', sans-serif",
});
