// `npm run check`: the co-op analysis on a made-up GameMaker 8 game with deleted objects and names
// GML cannot write, with the GML it writes run as JavaScript against that game's object table.
import assert from "node:assert/strict";
import type { GameContent } from "@sculptr/sdk";
import { analyze, BULLET, SAVE_COUNT, SAVES, TARGET_COUNT, TARGETS } from "./analyze.ts";

// Object slots as the game has them: 1-6 and 9 were deleted in the IDE.
const slots: Record<number, string> = {
  0: "objPlayer",
  7: "objBullet",
  8: "boss test",
  10: "switch",
  11: "objSave",
  12: "objBlock",
  13: "pointA",
};
const saveCall = [{ k: "call", call: { k: "call", kind: "script", name: "scrSaveGame", args: [] } }];
const content = {
  scripts: [],
  // The list leaves deleted objects out, so its positions are not indices.
  objects: Object.values(slots).map((name) => ({ name, events: {} })),
  events: [
    { name: "boss test.Collision_7", body: [] },
    { name: "objBlock.Collision_7", body: [] },
    { name: "pointA.Collision_7", body: saveCall },
    { name: "objSave.Collision_7", body: [] },
    // Against list position 1, the bullet's place in the list but not its index.
    { name: "switch.Collision_1", body: [] },
    { name: "switch.KeyPress_82", body: [] },
  ],
  sounds: [],
  rooms: [],
} as unknown as GameContent;

const model = analyze(content, { objects: ["objPlayer"], flippedObjects: [], xscale: "1", yscale: "1" }, null);
assert.equal(model.bullet, "objBullet");
for (const name of Object.values(slots)) {
  assert.ok(!model.lookup.includes(name), `the GML names ${name}`);
}

// The GML it writes is plain enough to run as JavaScript.
const global: Record<string, unknown> = {};
const run = (gml: string) =>
  new Function("global", "object_exists", "with_", gml.replace(/with \(([^)]*\])\) event_perform\(ev_keypress, 82\);/u, "with_($1);"));
const variable = (name: string) => global[name.replace("global.", "")];
global["online_ix"] = [];
global["online_tg"] = [];
global["online_sv"] = [];
run(model.lookup)(global, (k: number) => k in slots, () => {});
assert.equal(variable(BULLET), 7);
const names = (list: string, count: string) =>
  (variable(list) as number[]).slice(0, variable(count) as number).map((index) => slots[index]);
assert.deepEqual(names(TARGETS, TARGET_COUNT), ["boss test", "objBlock"]);
assert.deepEqual(names(SAVES, SAVE_COUNT), ["objSave", "pointA"]);

// R reloads through switch, which GML could not name: found by index too.
let reloaded: unknown = null;
run(model.reload!)(global, () => true, (target: unknown) => (reloaded = target));
assert.equal(reloaded, 10);

console.log("analyze: ok");
