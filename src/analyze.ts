/**
 * What co-op needs to know about the game's code: which object is the player's bullet, which
 * objects react to being shot, which of those save the game, how the R key reloads, and whether the
 * player has a double jump to give back. All of it is optional: a feature whose fact is missing is
 * simply not there.
 */

import { type Block, type CallExpr, type Expr, type GameContent, highestArgument, walk } from "@sculptr/sdk";
import type { SaveModel } from "@sculptr/detect";
import type { PlayerModel } from "./player";

export interface CoopModel {
  /**
   * GML for the co-op object's Create, before anything below is used: finds the game's objects by
   * their position in the game's list rather than by name, and fills `BULLET`, `TARGETS` and
   * `SAVES` (see `references`).
   */
  lookup: string;
  /** The player's bullet, by name, for the log; null when there is none. In GML it is `BULLET`. */
  bullet: string | null;
  /** Objects that may react to being shot, by name, for the log. Which do is decided as the game runs. */
  targets: string[];
  /** Objects a friend's shot may never touch, by name, for the log. Decided as the game runs too. */
  saves: string[];
  /** GML that reloads the player's save, as the game's R key does. */
  reload: string | null;
  /** The player's own variable that says it may jump again in mid-air. */
  airJump: string | null;
  /** The game's own script that kills the player, run as the player. */
  kill: string | null;
  /** For a game that keeps the dead player around: its own variable saying so. */
  deadVar: string | null;
}

/** The bullet's object index, or -1. */
export const BULLET = "global.online_bullet";
/** Arrays of object indices, and how many each holds. */
export const TARGETS = "global.online_tg";
export const TARGET_COUNT = "global.online_ntg";
export const SAVES = "global.online_sv";
export const SAVE_COUNT = "global.online_nsv";
const MAX_TARGETS = 250;

const BULLET_NAME = /^(obj_?|o_?)?(player_?|kid_?)?bullet$/iu;
const SAVE_NAME = /save/iu;
/** Where a game exposes no event code (Studio): what is likely shot, by name. */
const TARGET_NAME = /boss(?!.*(bullet|cherry|attack|shot|spawn|control))|switch|button|shootable/iu;
const LOAD_NAME = /^(scr_?)?(savedata_?load|load_?game|load)$/iu;
const AIR_JUMP = /^(d_?jump|double_?jump|can_?d(ouble)?_?jump)$/iu;
/** `objSave.Collision_11` on GameMaker 8; Studio may prefix `gml_Object_` and use underscores. */
const EVENT = /^(?:gml_Object_)?(.+?)[._](Collision|KeyPress|Other)_(\d+)$/u;
const KILL_NAME = /^(scr_?)?(kill_?player|player_?kill|player_?die|player_?death)$/iu;
const DEAD_VAR = /^(is_?)?dead$/iu;
const R_KEY = 82;
/** `event_user(n)` is `Other_(10 + n)`. */
const USER_EVENT = 10;
const KEYWORDS = new Set(
  "if then else while do until for repeat switch case default break continue with exit return var globalvar begin end not and or xor div mod self other all noone global true false pi".split(" "),
);

/** Whether GML can name this script or variable as written. */
export const gmlName = (name: string): boolean => /^[A-Za-z_]\w*$/u.test(name) && !KEYWORDS.has(name);

/** One object that may be in `TARGETS` or `SAVES`: `n` is the object index its collision event is
 *  against, which has to be the bullet's; -1 for one taken by its name alone. */
interface Candidate {
  object: string;
  n: number;
  saves: boolean;
}

/**
 * The GML that finds the game's objects while it runs.
 *
 * Never by name: a name can be anything the IDE allowed ("boss test", "switch", a name that is
 * also a sprite's). Nor by its position in `content.objects` taken as an index: that list leaves out
 * deleted objects, and nearly every GameMaker 8 game has hundreds, while a collision event's number
 * is the real index. So the n-th object in the list is the n-th index for which `object_exists`,
 * and a collision event counts once the game itself says whose index the bullet has.
 */
const references = function (
  objects: readonly string[],
  bullet: string | null,
  candidates: readonly Candidate[],
  /** Other objects the GML finds as `global.online_ix[<its position in objects>]`. */
  also: readonly string[] = [],
): string {
  const at = (name: string) => objects.indexOf(name);
  const ix = (index: number) => `global.online_ix[${index}]`;
  const known = candidates.filter((c) => at(c.object) >= 0);
  const wanted = [...(bullet === null ? [] : [bullet]), ...known.map((c) => c.object), ...also].map(at).filter(
    (index) => index >= 0,
  );
  const last = Math.max(-1, ...wanted);
  const push = (list: string, count: string, index: number) =>
    `{ ${list}[${count}] = ${ix(index)}; ${count} += 1; }`;
  return `${BULLET} = -1;
${TARGET_COUNT} = 0;
${SAVE_COUNT} = 0;
${
  last < 0
    ? ""
    : `for (global.online_k = 0; global.online_k <= ${last}; global.online_k += 1) global.online_ix[global.online_k] = -1;
global.online_n = -1;
for (global.online_k = 0; global.online_n < ${last} && global.online_k < 100000; global.online_k += 1) {
  if (object_exists(global.online_k)) {
    global.online_n += 1;
    global.online_ix[global.online_n] = global.online_k;
  }
}
${bullet !== null && at(bullet) >= 0 ? `${BULLET} = ${ix(at(bullet))};` : ""}
${known
  .map((c) => {
    const when = c.n < 0 ? `${ix(at(c.object))} >= 0` : `${ix(at(c.object))} >= 0 && ${BULLET} == ${c.n}`;
    return c.saves
      ? `if (${when}) ${push(SAVES, SAVE_COUNT, at(c.object))}`
      : `if (${when} && ${TARGET_COUNT} < ${MAX_TARGETS}) ${push(TARGETS, TARGET_COUNT, at(c.object))}`;
  })
  .join("\n")}`
}`;
};

const calls = function* (block: Block): Generator<CallExpr> {
  const expr = function* (e: Expr): Generator<CallExpr> {
    if (e.k === "call") {
      yield e;
      for (const arg of e.args) yield* expr(arg);
    } else if (e.k === "op") for (const arg of e.args) yield* expr(arg);
  };
  for (const stmt of walk(block)) {
    if (stmt.k === "call") yield* expr(stmt.call);
    else if (stmt.k === "assign") yield* expr(stmt.value);
    else if (stmt.k === "if") yield* expr(stmt.cond);
  }
};

/** An object named in code. Not a number: that is a real index, which the list cannot be read by. */
const assetName = (e: Expr | undefined): string | null => (e?.k === "asset" ? e.name : null);

const findBullet = function (content: GameContent): number {
  const named = content.objects.findIndex((object) => BULLET_NAME.test(object.name));
  if (named >= 0) return named;
  // The shape every I Wanna shoot script has: `if (instance_number(b) < 4) instance_create(x, y, b)`.
  const blocks = [...content.scripts.map((s) => s.body), ...content.events.map((e) => e.body)];
  for (const block of blocks) {
    for (const stmt of walk(block)) {
      if (stmt.k !== "if") continue;
      const counted: string[] = [];
      const look = (e: Expr): void => {
        if (e.k === "call" && e.name === "instance_number") {
          const name = assetName(e.args[0]);
          if (name) counted.push(name);
        } else if (e.k === "op") e.args.forEach(look);
      };
      look(stmt.cond);
      for (const call of calls(stmt.then)) {
        const made = call.name === "instance_create" ? assetName(call.args[2]) : null;
        if (made && counted.includes(made) && /bullet|shot/iu.test(made)) {
          return content.objects.findIndex((object) => object.name === made);
        }
      }
    }
  }
  return -1;
};

/**
 * `run()`, or `fallback` with a warning naming what is off and why. Each feature is worked out and
 * installed through this, so a game this mod does not understand loses that feature and keeps the
 * rest -- the GML is written before the game runs, so a mistake that reaches it stops the game.
 */
export const attempt = function <T>(feature: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    console.warn(`[online] ${feature} is off in this game:`, error);
    return fallback;
  }
};

export const analyze = function (
  content: GameContent,
  player: PlayerModel,
  saves: SaveModel | null,
): CoopModel {
  const objectNames = content.objects.map((o) => o.name);
  const bulletAt = attempt("friends' shots", () => findBullet(content), -1);
  const bullet = objectNames[bulletAt] ?? null;

  const events = content.events.flatMap((event) => {
    const match = EVENT.exec(event.name);
    return match ? [{ object: match[1]!, kind: match[2]!, n: Number(match[3]), body: event.body }] : [];
  });

  const candidates = attempt(
    "shooting what a friend shot",
    () => {
      // Scripts that save: the ones holding the lines detect found, and whatever calls those.
      const writes = new Set(saves?.positionWrites ?? []);
      const saving = new Set(
        content.scripts.filter((s) => [...walk(s.body)].some((stmt) => writes.has(stmt))).map((s) => s.name),
      );
      const callsSave = (block: Block) =>
        [...calls(block)].some((call) => saving.has(call.name) || /^(scr_?)?(save_?game|savedata_?save)$/iu.test(call.name));
      for (let grew = true; grew; ) {
        grew = false;
        for (const script of content.scripts) {
          if (!saving.has(script.name) && callsSave(script.body)) {
            saving.add(script.name);
            grew = true;
          }
        }
      }

      const named = objectNames.filter((name) => SAVE_NAME.test(name));
      const found: Candidate[] = named.map((object) => ({ object, n: -1, saves: true }));
      if (bullet === null) return found;
      for (const hit of events) {
        // The list position is the lowest index the bullet can have: deleted objects only add to it.
        if (hit.kind !== "Collision" || hit.n < bulletAt || named.includes(hit.object)) continue;
        if (hit.object === bullet || player.objects.includes(hit.object)) continue;
        const userEvents = [...calls(hit.body)]
          .filter((call) => call.name === "event_user" && call.args[0]?.k === "number")
          .map((call) => USER_EVENT + (call.args[0] as { value: number }).value);
        const reached = [
          hit.body,
          ...events
            .filter((e) => e.object === hit.object && e.kind === "Other" && userEvents.includes(e.n))
            .map((e) => e.body),
        ];
        found.push({ object: hit.object, n: hit.n, saves: reached.some(callsSave) });
      }
      if (events.length === 0) {
        for (const object of objectNames) {
          if (TARGET_NAME.test(object) && !named.includes(object)) found.push({ object, n: -1, saves: false });
        }
      }
      return found;
    },
    [],
  );

  const reloadAt = attempt(
    "the rescue bubble",
    () => {
      const onR = events.find((e) => e.kind === "KeyPress" && e.n === R_KEY);
      if (onR && objectNames.includes(onR.object)) return { object: onR.object, script: null };
      // Else the script an engine reloads with: known by what detect saw it do, or by its name and
      // the room change in it. Only one that takes no arguments, which this can call as the game does.
      const load = content.scripts.find(
        (s) =>
          gmlName(s.name) &&
          (saves?.loads.includes(s.name) ||
            (LOAD_NAME.test(s.name) && [...calls(s.body)].some((call) => call.name === "room_goto"))) &&
          highestArgument(s.body) < 0,
      );
      return load ? { object: null, script: load.name } : null;
    },
    null,
  );
  const lookup = references(objectNames, bullet, candidates, reloadAt?.object ? [reloadAt.object] : []);
  const reload = reloadAt?.object
    ? `if (global.online_ix[${objectNames.indexOf(reloadAt.object)}] >= 0) with (global.online_ix[${objectNames.indexOf(reloadAt.object)}]) event_perform(ev_keypress, ${R_KEY});`
    : reloadAt?.script
      ? `${reloadAt.script}();`
      : null;

  // The player's variables, as each player object's Create event and the scripts it calls set them:
  // reading one that was never set stops a GameMaker 8 game, so a variable this reads has to be set
  // by every player object. One this only writes may come from any of them.
  const vars = attempt(
    "the player's own variables",
    () => {
      const setBy = player.objects.map((name) => {
        const object = content.objects.find((one) => one.name === name);
        if (!object) return null;
        const set = new Set<string>();
        const seen = new Set<string>();
        const created = (block: Block): void => {
          for (const stmt of walk(block)) {
            if (stmt.k === "assign" && stmt.target.k === "var" && stmt.target.scope === "self") set.add(stmt.target.name);
          }
          for (const call of calls(block)) {
            const script = content.scripts.find((s) => s.name === call.name);
            if (script && !seen.has(script.name)) {
              seen.add(script.name);
              created(script.body);
            }
          }
        };
        created(object.events.create ?? []);
        return set;
      });
      const any = setBy.flatMap((set) => [...(set ?? [])]);
      const every = (name: string) => setBy.every((set) => set?.has(name));
      return {
        airJump: any.find((name) => AIR_JUMP.test(name) && gmlName(name)) ?? null,
        deadVar: any.find((name) => DEAD_VAR.test(name) && gmlName(name) && every(name)) ?? null,
      };
    },
    { airJump: null, deadVar: null },
  );

  const kill = content.scripts.find((s) => KILL_NAME.test(s.name) && gmlName(s.name) && highestArgument(s.body) < 0);

  return {
    lookup,
    bullet,
    targets: candidates.filter((c) => !c.saves).map((c) => c.object),
    saves: candidates.filter((c) => c.saves).map((c) => c.object),
    reload,
    ...vars,
    kill: kill?.name ?? null,
  };
};
