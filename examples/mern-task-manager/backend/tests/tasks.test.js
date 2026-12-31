import test from "node:test";
import assert from "node:assert/strict";
import { signAuthToken, requireAuth } from "../src/middleware/auth.js";

test("signAuthToken and requireAuth verify valid JWT and reject missing token", () => {
  const token = signAuthToken("user-123");
  assert.ok(typeof token === "string" && token.length > 20);

  let statusCalled = 0;
  const mockRes = {
    status(code) {
      statusCalled = code;
      return { json: () => {} };
    },
  };

  requireAuth({ headers: {} }, mockRes, () => {
    assert.fail("next should not be called without token");
  });
  assert.equal(statusCalled, 401);

  let nextCalled = false;
  const req = { headers: { authorization: `Bearer ${token}` } };
  requireAuth(req, mockRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.userId, "user-123");
});
