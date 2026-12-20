import { useEffect, useRef, useState } from "react";
import { loadProfile, uploadEventPhoto, adminSetEventFlyer } from "../lib/store.js";
import { compressImage } from "../lib/image.js";
import { failWith } from "../lib/toast.js";

// Admins only, on a meet they don't host (imported series nobody owns):
// put the meet's flyer picture on it, or swap it (179). Shows nothing for
// anyone else. The card and page then show the flyer instead of the drawn car.
export default function AdminFlyerButton({ event, user, onChanged, onToast }) {
  const [admin, setAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    let alive = true;
    if (user) loadProfile(user.id).then((p) => alive && setAdmin(Boolean(p?.isAdmin))).catch(failWith("Couldn't check your admin access."));
    return () => {
      alive = false;
    };
  }, [user?.id]);

  if (!admin) return null;

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const url = await uploadEventPhoto(await compressImage(file), user.id);
      await adminSetEventFlyer(event.id, url);
      onToast?.("Flyer added. It shows on the meet card now.");
      onChanged?.();
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/*" onChange={pick} style={{ display: "none" }} aria-label="Pick the flyer picture" />
      <button
        className="action-btn"
        disabled={busy}
        onClick={() => input.current?.click()}
        style={{ width: "100%", marginTop: 10, padding: "12px 0", background: "none", border: "1px dashed var(--n-444444)", borderRadius: 10, color: "var(--n-cccccc)", fontSize: 13, fontWeight: 800, letterSpacing: 1.5, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}
      >
        {busy ? "UPLOADING…" : event.flyerUrl ? "🖼️ CHANGE FLYER (ADMIN)" : "🖼️ ADD FLYER (ADMIN)"}
      </button>
    </>
  );
}
