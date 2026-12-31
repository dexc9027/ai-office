import assert from "node:assert/strict";
import test from "node:test";
import {
  BOSS_MEETING_SEAT,
  BOSS_SEAT,
  DOOR,
  FloorPlan,
  TABLE,
  breakSpot,
  deskSeat,
  meetingSeat,
  type Point,
} from "./layout.ts";
import { DESKS_AT_START, DESKS_PER_EXPANSION, EXPANSIONS, MAX_ATTENDEES } from "./simulation.ts";

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

for (let level = 0; level <= EXPANSIONS.length; level++) {
  test(`every seat can be reached without walking through furniture, size ${level}`, () => {
    const plan = new FloorPlan(level);
    const desks = range(DESKS_AT_START + level * DESKS_PER_EXPANSION).map(deskSeat);
    const others = [...range(MAX_ATTENDEES).map(meetingSeat), ...range(15).map(breakSpot), BOSS_SEAT, BOSS_MEETING_SEAT];
    for (const { at } of [...desks, ...others]) {
      assert.ok(plan.isFree(at), `seat at ${at} is free`);
      for (const from of [DOOR, BOSS_SEAT.at, desks[0].at]) {
        const path = plan.path(from, at);
        assert.deepEqual(path.at(-1), at);
        let here: Point = from;
        for (const corner of path) {
          for (let t = 0; t <= 1; t += 0.05) {
            const point: Point = [here[0] + (corner[0] - here[0]) * t, here[1] + (corner[1] - here[1]) * t];
            assert.ok(plan.isFree(point), `walked into something at ${point}`);
          }
          here = corner;
        }
      }
    }
  });
}

test("walking to a blocked place ends next to it", () => {
  const plan = new FloorPlan(0);
  const end = plan.path(DOOR, TABLE.at).at(-1)!;
  assert.ok(plan.isFree(end));
});
