// Stories (161) last 24 hours. Once a day the server deletes the photos of
// stories past that (from the private 'stories' bucket), then the stories
// themselves, so old photos don't pile up in storage.
export async function cleanExpiredStories(service, { limit = 500 } = {}) {
  const rows = await service.rest("/rest/v1/rpc/expired_stories", { method: "POST", body: JSON.stringify({ p_limit: limit }) });
  const list = Array.isArray(rows) ? rows.filter((r) => r?.id && r?.photo_path) : [];
  if (!list.length) return 0;
  // Photos first: if this fails, the rows stay and tomorrow's run tries again.
  await service.rest("/storage/v1/object/stories", { method: "DELETE", body: JSON.stringify({ prefixes: list.map((r) => r.photo_path) }) });
  await service.rest(`/rest/v1/stories?id=in.(${list.map((r) => r.id).join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  return list.length;
}
