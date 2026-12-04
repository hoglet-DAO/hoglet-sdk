import test from "node:test";
import assert from "node:assert/strict";
import { zAddress } from "../dist/context.js";

test("zAddress accepts short and full 0x hex addresses", () => {
  assert.equal(zAddress.safeParse("0x1").success, true);
  assert.equal(
    zAddress.safeParse("0xf199782bff16646c43de02fe1ca4244def5ea7abe0796a4f45002795e6f6ca35")
      .success,
    true,
  );
});

test("zAddress rejects non-hex, missing prefix and overlong input", () => {
  assert.equal(zAddress.safeParse("f199782b").success, false);
  assert.equal(zAddress.safeParse("0xzz").success, false);
  assert.equal(zAddress.safeParse("").success, false);
  assert.equal(zAddress.safeParse(`0x${"a".repeat(65)}`).success, false);
});
