// Turns what the flyer reader found (api/_routes/read-flyer.js) into the post-a-meet
// form's fields. Only fields the flyer actually gave are replaced, so
// anything the host typed first, or anything the flyer doesn't say, stays.
export function flyerToDraft(flyer, draft) {
  const next = { ...draft };
  const filled = [];
  const put = (field, value) => {
    if (value) {
      next[field] = value;
      filled.push(field);
    }
  };

  put("title", flyer.title);
  const location = [flyer.venue, flyer.address].filter(Boolean).join(", ");
  put("location", location);
  put("city", flyer.city);
  put("date", flyer.date);
  put("time", flyer.startTime);
  put("vibe", flyer.vibe);
  put("description", flyer.description);
  return { draft: next, filled };
}

// The picture on the front of a meet (its card and the top of its page).
// The organizer's flyer wins wherever there is one, because it carries the
// meet's look and details; the host's photo is used when there's no flyer,
// and null means neither, so the screen draws the placeholder car.
export function eventCover(event) {
  if (event?.flyerUrl) return { url: event.flyerUrl, flyer: true };
  if (event?.photoUrl) return { url: event.photoUrl, flyer: false };
  return null;
}
