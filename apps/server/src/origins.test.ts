import assert from "node:assert/strict";
import { test } from "node:test";
import { originAllowed, parseOrigins } from "./server";

test("ALLOWED_ORIGINS matches exact origins and * wildcards", () => {
  const p = parseOrigins("https://eternalnexus.com/, https://eternal-nexus-web-*.vercel.app");
  assert.ok(originAllowed("https://eternalnexus.com", p));
  assert.ok(originAllowed("https://eternal-nexus-web-git-main-console-villa.vercel.app", p));
  assert.ok(!originAllowed("https://evil.example", p));
  assert.ok(!originAllowed("https://eternal-nexus-web-x.vercel.app.evil.example", p));
  assert.ok(!originAllowed("https://eternalnexus.com.evil.example", p));
  assert.ok(!originAllowed(undefined, p));
  assert.ok(originAllowed("https://anything.example", parseOrigins("")));
});
