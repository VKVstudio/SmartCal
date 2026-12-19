import { logoutCookie } from "../../lib/auth";
import { json, withPublic } from "../../lib/handler";

export const onRequestPost = withPublic(async ({ request }) => {
  return json({ ok: true }, 200, { "set-cookie": logoutCookie(request) });
});
