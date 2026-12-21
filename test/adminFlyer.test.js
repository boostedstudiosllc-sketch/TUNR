import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("admins can add a flyer to meets they don't host; nobody else sees the button", () => {
  const button = src("src/components/AdminFlyerButton.jsx");
  // Hidden until the profile says admin.
  assert.match(button, /if \(!admin\) return null;/);
  assert.match(button, /setAdmin\(Boolean\(p\?\.isAdmin\)\)/);
  // Uploads to TUNR first (so the database's picture rule passes), then saves it.
  assert.match(button, /uploadEventPhoto\(await compressImage\(file\), user\.id\)[\s\S]*adminSetEventFlyer\(event\.id, url\)/);
  // A failure says why.
  assert.match(button, /onToast\?\.\(err\.message\)/);
  const detail = src("src/components/MeetDetail.jsx");
  assert.match(detail, /\{user && !canEdit && <AdminFlyerButton /);
});

test("adminSetEventFlyer calls the admin-only database function and explains failures", () => {
  const store = src("src/lib/store.js");
  const fn = store.slice(store.indexOf("export async function adminSetEventFlyer"), store.indexOf("export async function updateEvent"));
  assert.match(fn, /rpc\("admin_set_event_flyer", \{ p_event: eventId, p_url: url \|\| null \}\)/);
  assert.match(fn, /friendlyWriteError\(error, "Couldn't save the flyer\."\)/);
});

test("tapping the picture at the top of a meet opens all of it", () => {
  const detail = src("src/components/MeetDetail.jsx");
  // The top picture is a button that opens the same picture full screen.
  assert.match(detail, /src=\{event\.photoUrl \|\| event\.flyerUrl\}/);
  assert.match(detail, /onClick=\{\(\) => setZoom\(event\.photoUrl \|\| event\.flyerUrl\)\}/);
  assert.match(detail, /\{zoom && <FullScreenPicture url=\{zoom\}/);
  // The fade over the picture lets taps through.
  assert.match(detail, /transparent 60%\)",\n\s*pointerEvents: "none"/);
  // The flyer further down uses the same viewer.
  assert.match(detail, /\{open && <FullScreenPicture url=\{url\}/);
});
