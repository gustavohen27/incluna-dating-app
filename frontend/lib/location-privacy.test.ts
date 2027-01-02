import assert from "node:assert/strict";
import test from "node:test";
import { approximateCoordinates } from "./location-privacy.ts";

test("rounds coordinates to two decimal places", () => {
  assert.deepEqual(approximateCoordinates(-23.5505199, -46.6333094), {
    latitude: -23.55,
    longitude: -46.63,
  });
});

test("rounds positive and negative values consistently", () => {
  assert.deepEqual(approximateCoordinates(12.346, -45.676), {
    latitude: 12.35,
    longitude: -45.68,
  });
});

test("accepts valid geographic boundaries", () => {
  assert.deepEqual(approximateCoordinates(90, 180), {
    latitude: 90,
    longitude: 180,
  });
  assert.deepEqual(approximateCoordinates(-90, -180), {
    latitude: -90,
    longitude: -180,
  });
});

test("rejects non-finite coordinates", () => {
  assert.equal(approximateCoordinates(Number.NaN, 0), null);
  assert.equal(approximateCoordinates(0, Number.POSITIVE_INFINITY), null);
});

test("rejects coordinates outside geographic boundaries", () => {
  assert.equal(approximateCoordinates(90.0001, 0), null);
  assert.equal(approximateCoordinates(-90.0001, 0), null);
  assert.equal(approximateCoordinates(0, 180.0001), null);
  assert.equal(approximateCoordinates(0, -180.0001), null);
});
