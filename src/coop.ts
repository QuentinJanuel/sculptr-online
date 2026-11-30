/**
 * Playing *together*, on top of seeing each other: friends' shots, the rescue bubble, head bounces,
 * pings, death marks, and starting a fight on the same frame with the same random numbers.
 *
 * ## Friends' shots
 *
 * A friend's bullet is only drawn: it is not one of the game's bullets, so it takes nothing from the
 * four-bullet limit and touches nothing. What it *does* happens where it ended: for two frames this
 * game creates a real, invisible bullet there, so the game's own code reacts -- a switch flips, a
 * boss loses health -- without this mod knowing what a switch or a boss is. Never next to a save.
 * Both only ever between players in the same room.
 *
 * ## The bubble
 *
 * A player who would die floats as a bubble towards a teammate instead. The bubble is only a
 * position this player reports (pose 4), and it is this player's game that decides it was popped:
 * by a teammate touching or shooting it. The player comes back on the last ground that teammate
 * stood on, while the fight goes on.
 *
 * Where the game kills through a script of its own, that script is hooked and the death never
 * happens: the player is deactivated, which to the game's code looks like the missing player it
 * already copes with after a death, minus the game over, the reload and the random numbers its
 * death effects take. Popping activates it again. With no living teammate left in the room to pop
 * it, the game's own death runs after all. A game that kills inline, or keeps a dead player around
 * with a flag, really dies, floats, and reloads when popped.
 *
 * ## Ready
 *
 * Once everyone in a room is ready, a countdown restarts that room on every game in it, on one
 * random seed, with each player back where they last came into it.
 *
 * Shooting it is the one thing the shooter's game decides: it sees its own bullet reach the bubble,
 * which is what the player saw, and tells the player inside.
 */

import type { Mod } from "@sculptr/sdk";
import type { CoopModel } from "./analyze";
import { GLYPH, installArt } from "./art";

export const SLOTS = 16;
const TRACKED = 16;
const GHOSTS = 48;
const SPARKS = 16;
const GRAVES = 16;
/** Frames a popped player cannot die, to get clear of whatever is there. */
const GRACE = 50;
/** The ping slot that is this player's own. */
const ME = SLOTS;

/** Pictures of fixed words, handed to the game once. */
export const WORDS = ["rescue", "fly"] as const;

/** Arrays the online object fills about everyone else, read by this one. */
export const PEER_GLOBALS = ["on", "x", "y", "room", "pose", "name"] as const;

export const initGlobals = `
  for (global.online_k = 0; global.online_k < ${SLOTS}; global.online_k += 1) {
    ${PEER_GLOBALS.map((name) => `global.online_p${name}[global.online_k] = ${name === "room" ? "-1" : name === "name" ? '""' : "0"};`).join("\n    ")}
  }
  global.online_bub = 0;
  global.online_bubx = 0;
  global.online_buby = 0;
  global.online_bubroom = -1;
  global.online_sax = 0;
  global.online_say = 0;
  global.online_flip = 1;
  global.online_soft = noone;
  global.online_softP = 0;
  global.online_softT = 0;
  global.online_cansoft = 0;
  global.online_grace = 0;
`;

export const installCoop = function (mod: Mod, model: CoopModel): void {
  installArt(mod);
  const bullet = model.bullet;
  const file = mod.scratchPath("coop.txt");
  /** What has to happen after a reload. Kept in a file too, because in many games reloading is a
   *  `game_restart()`, which wipes this object and every global. */
  const PENDING = ["wait", "settle", "wroom", "wx", "wy"] as const;
  type Pending = Record<(typeof PENDING)[number] | "pend", string>;
  const keep = (v: Pending) => `${v.pend} = file_text_open_write(${file});
${PENDING.map((name) => `file_text_write_real(${v.pend}, ${v[name]}); file_text_writeln(${v.pend});`).join("\n")}
file_text_close(${v.pend});`;

  /** Whether a death can be skipped (see the file comment). */
  const soft = model.kill !== null && model.deadVar === null;
  const kill = model.kill === null ? "" : `${model.kill}();`;

  /** Takes the player out of the game without its death: why is 2 for a death, 3 on purpose. */
  mod.resource.script.create({
    name: "soften",
    args: ["who", "why"],
    body: ({ a }) => `if (${a.who} == noone) exit;
global.online_soft = ${a.who};
global.online_softP = ${a.who}.persistent;
global.online_softT = 0;
// Never carried into another room: a reload leaves no stray deactivated player behind.
${a.who}.persistent = false;
instance_deactivate_object(${a.who});
global.online_bub = ${a.why};`,
  });

  if (soft) {
    mod.resource.script.hook(model.kill!, ({ original, call }) => `
// Just popped: a moment to get clear of whatever is there.
if (global.online_grace > 0) exit;
if (global.online_soft == noone && global.online_cansoft) ${call("soften", call("me"), "2")};
// Also a second hit in the same frame, before Studio deactivates it.
if (global.online_soft != noone) exit;
return ${original.call()};`);
  }

  /** Out of a soft bubble: the player is active again, as persistent as it was. */
  const wake = (v: Record<"o" | "wake", string>) => `instance_activate_object(global.online_soft);
${v.o} = global.online_soft;
// GameMaker 8 activates at once; Studio at the end of the frame, so beginStep finishes it there.
if (instance_exists(${v.o})) ${v.o}.persistent = global.online_softP;
${v.wake} = global.online_soft;
global.online_soft = noone;`;

  /** Puts the player back where `wait` says, once the game has one again (not before: a restarting
   *  game is still setting itself up), for `settle` frames. Ready also makes one if none came. */
  const place = (
    v: Record<"wait" | "who" | "wobj" | "wroom" | "wx" | "wy" | "settle", string>,
    call: (script: string) => string,
  ) => `if (${v.wait} > 0) {
  ${v.wait} -= 1;
  ${v.who} = ${call("me")};
  if (${v.who} == noone && ${v.wobj} >= 0 && room == ${v.wroom}) ${v.who} = instance_create(${v.wx}, ${v.wy}, ${v.wobj});
  ${v.wobj} = -1;
  if (${v.who} != noone) {
    if (room != ${v.wroom}) room_goto(${v.wroom});
    else {
      ${v.who}.x = ${v.wx};
      ${v.who}.y = ${v.wy};
      ${v.who}.xprevious = ${v.wx};
      ${v.who}.yprevious = ${v.wy};
      ${v.who}.hspeed = 0;
      ${v.who}.vspeed = 0;
      ${v.settle} -= 1;
      if (${v.settle} <= 0) ${v.wait} = 0;
    }
  }
  if (${v.wait} == 0 && file_exists(${file})) file_delete(${file});
}`;

  /** A soap bubble. */
  mod.resource.script.create({
    name: "orb",
    args: ["x", "y", "r", "alpha"],
    body: ({ a }) => `var ol_c, ol_a;
ol_c = draw_get_color();
ol_a = draw_get_alpha();
draw_set_alpha(${a.alpha} * 0.22);
draw_set_color(c_aqua);
draw_circle(${a.x}, ${a.y}, ${a.r}, false);
draw_set_alpha(${a.alpha} * 0.9);
draw_set_color(c_white);
draw_circle(${a.x}, ${a.y}, ${a.r}, true);
draw_set_color(c_aqua);
draw_circle(${a.x}, ${a.y}, ${a.r} - 1, true);
draw_set_color(c_white);
draw_circle(${a.x} - ${a.r} * 0.4, ${a.y} - ${a.r} * 0.45, ${a.r} * 0.16, false);
draw_set_color(ol_c);
draw_set_alpha(ol_a);`,
  });

  mod.resource.object.create({
    name: "coop",
    persistent: true,
    depth: -100001,
    vars: [
      "i",
      "j",
      "k",
      "n",
      "o",
      "who",
      "had",
      "gone",
      "goneRoom",
      "lastRoom",
      "cx",
      "cy",
      "offx",
      "offy",
      "spr",
      "bt",
      "away",
      "wait",
      "pseed",
      "pend",
      "settle",
      "wroom",
      "wx",
      "wy",
      "safeX",
      "safeY",
      "safeRoom",
      "bounceCool",
      "optBullets",
      "optBubble",
      "optBounce",
      "keyBubble",
      "keyReady",
      "here",
      "shotBy",
      "pingCool",
      "u",
      "others",
      "tid",
      "tn",
      "tx",
      "ty",
      "th",
      "tv",
      "shot",
      "rid",
      "rlife",
      "gkey",
      "gx",
      "gy",
      "gh",
      "gv",
      "gl",
      "ex",
      "ey",
      "et",
      "mx",
      "my",
      "mt",
      "px",
      "py",
      "pt",
      "count",
      "seed",
      "hud",
      "word",
      "vl",
      "vt",
      "vw",
      "vh",
      "ax",
      "ay",
      "d",
      "best",
      "bx",
      "by",
      "hx",
      "hy",
      "hh",
      "hv",
      "ht",
      "key",
      "mates",
      "inRoom",
      "inX",
      "inY",
      "inObj",
      "wobj",
      "wake",
      "doom",
      "doomT",
      "quiet",
      "fallSpr",
      "countRoom",
    ],
    events: {
      create: ({ v, send }) => `
        ${v.had} = 0;
        ${v.gone} = 0;
        ${v.goneRoom} = -1;
        ${v.lastRoom} = -1;
        ${v.cx} = 0;
        ${v.cy} = 0;
        ${v.offx} = 0;
        ${v.offy} = -9;
        ${v.spr} = -1;
        ${v.bt} = 0;
        ${v.away} = -1;
        ${v.wait} = 0;
        ${v.settle} = 0;
        ${v.pseed} = 0;
        ${v.wroom} = 0;
        ${v.wx} = 0;
        ${v.wy} = 0;
        ${v.mates} = 0;
        ${v.inRoom} = -1;
        ${v.inX} = 0;
        ${v.inY} = 0;
        ${v.inObj} = -1;
        ${v.wobj} = -1;
        ${v.wake} = noone;
        ${v.doom} = 0;
        ${v.doomT} = 0;
        ${v.quiet} = 0;
        ${v.fallSpr} = -1;
        ${v.countRoom} = -1;
        if (file_exists(${file})) {
          ${v.pend} = file_text_open_read(${file});
          ${PENDING.map((name) => `${v[name]} = file_text_read_real(${v.pend}); file_text_readln(${v.pend});`).join("\n          ")}
          file_text_close(${v.pend});
        }
        ${v.bounceCool} = 0;
        ${v.optBullets} = 1;
        ${v.optBubble} = 1;
        ${v.optBounce} = 1;
        ${v.keyBubble} = ord("B");
        ${v.keyReady} = ord("G");
        ${v.here} = 0;
        ${v.shotBy} = -1;
        ${v.pingCool} = 0;
        ${v.others} = 0;
        ${v.shot} = 0;
        ${v.count} = 0;
        ${v.seed} = 0;
        ${v.hud} = "";
        for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
          ${v.safeX}[${v.i}] = 0;
          ${v.safeY}[${v.i}] = 0;
          ${v.safeRoom}[${v.i}] = -1;
        }
        for (${v.i} = 0; ${v.i} <= ${ME}; ${v.i} += 1) {
          ${v.px}[${v.i}] = 0;
          ${v.py}[${v.i}] = 0;
          ${v.pt}[${v.i}] = 0;
        }
        for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) {
          ${v.tid}[${v.i}] = noone;
          ${v.tn}[${v.i}] = 0;
          ${v.tx}[${v.i}] = 0;
          ${v.ty}[${v.i}] = 0;
          ${v.th}[${v.i}] = 0;
          ${v.tv}[${v.i}] = 0;
          ${v.rid}[${v.i}] = noone;
          ${v.rlife}[${v.i}] = 0;
        }
        for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) {
          ${v.gkey}[${v.i}] = -1;
          ${v.gx}[${v.i}] = 0;
          ${v.gy}[${v.i}] = 0;
          ${v.gh}[${v.i}] = 0;
          ${v.gv}[${v.i}] = 0;
          ${v.gl}[${v.i}] = 0;
        }
        for (${v.i} = 0; ${v.i} < ${SPARKS}; ${v.i} += 1) {
          ${v.ex}[${v.i}] = 0;
          ${v.ey}[${v.i}] = 0;
          ${v.et}[${v.i}] = 0;
        }
        for (${v.i} = 0; ${v.i} < ${GRAVES}; ${v.i} += 1) {
          ${v.mx}[${v.i}] = 0;
          ${v.my}[${v.i}] = 0;
          ${v.mt}[${v.i}] = 0;
        }
        for (${v.i} = 0; ${v.i} < ${WORDS.length}; ${v.i} += 1) ${v.word}[${v.i}] = "";
        ${initGlobals}
        ${send("coopReady")}
      `,

      // Before the game's own objects move: a player that just came back is put in place first.
      beginStep: ({ v, call }) => `
        if (${v.wake} != noone) {
          // Studio's activation has landed by now.
          if (instance_exists(${v.wake})) {
            ${v.o} = ${v.wake};
            ${v.o}.persistent = global.online_softP;
            if (${v.doom}) {
              global.online_cansoft = 0;
              with (${v.o}) { ${kill} }
              ${v.had} = 1;
            }
          }
          ${v.wake} = noone;
          ${v.doom} = 0;
        }
        ${place(v, call)}
      `,

      // After the game's own movement and collisions: what happened this frame is settled.
      endStep: ({ v, call, send, engine }) => `
        ${v.who} = ${call("me")};

        if (room != ${v.lastRoom}) {
          for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) { ${v.tid}[${v.i}] = noone; ${v.rid}[${v.i}] = noone; }
          for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) ${v.gkey}[${v.i}] = -1;
          for (${v.i} = 0; ${v.i} <= ${ME}; ${v.i} += 1) ${v.pt}[${v.i}] = 0;
          for (${v.i} = 0; ${v.i} < ${GRAVES}; ${v.i} += 1) ${v.mt}[${v.i}] = 0;
        }

        // Everyone else: who is about, who could pop a bubble here, and the last ground each stood on.
        ${v.others} = 0;
        ${v.here} = 0;
        ${v.mates} = 0;
        ${v.away} = -1;
        for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
          if (global.online_pon[${v.i}] && global.online_proom[${v.i}] >= 0) ${v.here} += 1;
          if (global.online_pon[${v.i}] && global.online_proom[${v.i}] >= 0 && global.online_ppose[${v.i}] != 4) {
            ${v.others} += 1;
            if (global.online_proom[${v.i}] == room) ${v.mates} += 1;
            else ${v.away} = ${v.i};
            if (global.online_ppose[${v.i}] <= 1) {
              ${v.safeX}[${v.i}] = global.online_px[${v.i}];
              ${v.safeY}[${v.i}] = global.online_py[${v.i}];
              ${v.safeRoom}[${v.i}] = global.online_proom[${v.i}];
            }
          }
        }

        // Dying, as seen from outside: the player is gone and the room is not.
        if (${v.who} != noone) {
          // Alive: popped, or the game made a new one (R, a reload) under the bubble.
          global.online_bub = 0;
          global.online_soft = noone;
          ${v.gone} = 0;
          if (${v.who}.vspeed * global.online_flip > 1 && sprite_exists(${v.who}.sprite_index)) ${v.fallSpr} = ${v.who}.sprite_index;
          // Where this room was come into, for Ready.
          if (room != ${v.inRoom} && ${v.wait} == 0) {
            ${v.inRoom} = room;
            ${v.inX} = ${v.who}.x;
            ${v.inY} = ${v.who}.y;
            ${v.inObj} = ${v.who}.object_index;
          }
          ${v.cx} = global.online_sax;
          ${v.cy} = global.online_say - 16 * global.online_flip;
          ${v.offx} = ${v.who}.x - global.online_sax;
          ${v.offy} = ${v.who}.y - global.online_say;
          if (sprite_exists(${v.who}.sprite_index)) ${v.spr} = ${v.who}.sprite_index;
        } else if (global.online_soft != noone) {
          // In a bubble without dying. Nobody left here to pop it: the game's own death after all.
          global.online_softT += 1;
          if (${v.mates} == 0 || !${v.optBubble}) ${v.doomT} += 1;
          else ${v.doomT} = 0;
          if (${v.doomT} > 15) {
            ${v.doomT} = 0;
            ${v.doom} = 1;
            ${v.quiet} = 1;
            global.online_bub = 0;
            ${wake(v)}
          }
        } else if (${v.had} && room == ${v.lastRoom} && ${v.wait} == 0) {
          ${v.gone} = 1;
          ${v.goneRoom} = room;
        } else if (${v.gone} > 0) {
          ${v.gone} += 1;
          if (room != ${v.goneRoom}) ${v.gone} = 0;
          if (${v.gone} == 8) {
            // Already counted when it went into the bubble.
            if (!${v.quiet}) ${send("coopDied", `string(${v.cx}) + " " + string(${v.cy})`)}
            ${v.quiet} = 0;
            if (${v.optBubble} && ${v.others} > 0 && ${model.reload ? 1 : 0}) {
              global.online_bub = 1;
              global.online_bubx = ${v.cx};
              global.online_buby = ${v.cy};
              global.online_bubroom = room;
              ${v.bt} = 0;
              ${v.shotBy} = -1;
              ${send("coopSfx", '"bubble"')}
            }
            ${v.gone} = 0;
          }
        }
        if (global.online_bub == 1 && room != global.online_bubroom) {
          // The game moved on without this player; a deactivated one stayed in the old room.
          global.online_bub = 0;
          global.online_soft = noone;
        }
        if (global.online_grace > 0) global.online_grace -= 1;
        // What the kill hook reads: whether a death here can be a bubble instead.
        global.online_cansoft = ${soft && model.reload ? 1 : 0} && ${v.optBubble} && ${v.mates} > 0;

        // Into a bubble on purpose, or straight to a friend in another room.
        ${v.n} = -1;
        if (${v.who} != noone && ${v.optBubble} && ${model.reload ? 1 : 0} && ${v.keyBubble} > 0 && keyboard_check_pressed(${v.keyBubble})) {
          if (${v.mates} > 0) {
            ${
              soft
                ? `${call("soften", v.who, "3")};`
                : model.kill
                  ? // Only through the game's own death here: taking its player away breaks such a game.
                    `with (${v.who}) { ${kill} }
            global.online_bub = 3;`
                  : ""
            }
            ${v.who} = noone;
          } else if (${v.away} >= 0) ${v.n} = ${v.away};
        }
        if (global.online_bub >= 2) {
          if (global.online_bub == 2) ${send("coopDied", `string(${v.cx}) + " " + string(${v.cy})`)}
          global.online_bub = 1;
          global.online_bubx = ${v.cx};
          global.online_buby = ${v.cy};
          global.online_bubroom = room;
          ${v.bt} = 0;
          ${v.shotBy} = -1;
          ${send("coopSfx", '"bubble"')}
        } else if (global.online_bub) {
          ${v.bt} += 1;
          // The nearest living teammate here.
          ${v.best} = -1;
          ${v.d} = 1000000;
          for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
            if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room && global.online_ppose[${v.i}] != 4) {
              if (point_distance(global.online_bubx, global.online_buby, global.online_px[${v.i}], global.online_py[${v.i}]) < ${v.d}) {
                ${v.d} = point_distance(global.online_bubx, global.online_buby, global.online_px[${v.i}], global.online_py[${v.i}]);
                ${v.best} = ${v.i};
              }
            }
          }
          if (${v.best} >= 0) {
            // Loosely around them: catches up from far, otherwise wanders where it likes. Never
            // moves into them by itself, because popping it is their move. The wandering comes from
            // the clock, not random(), which would take numbers from the game's own sequence.
            ${v.ax} = global.online_px[${v.best}];
            ${v.ay} = global.online_py[${v.best}] - 16;
            ${v.d} = point_distance(global.online_bubx, global.online_buby, ${v.ax}, ${v.ay});
            if (${v.bt} <= 40 && ${v.d} < 60) {
              // Just born, maybe on top of them: drift clear first, or it would pop by itself.
              ${v.k} = sign(global.online_bubx - ${v.ax});
              if (${v.k} == 0) ${v.k} = 1;
              if (${v.ax} + 60 * ${v.k} < 24 || ${v.ax} + 60 * ${v.k} > room_width - 24) ${v.k} = -${v.k};
              global.online_bubx += ${v.k} * 2;
            } else if (${v.d} > 80) {
              ${v.k} = min(2.5, 0.6 + (${v.d} - 80) / 40);
              global.online_bubx += (${v.ax} - global.online_bubx) / ${v.d} * ${v.k};
              global.online_buby += (${v.ay} - global.online_buby) / ${v.d} * ${v.k};
            } else {
              ${v.bx} = global.online_bubx + cos(current_time / 1100) * 0.5 + cos(current_time / 430) * 0.2;
              ${v.by} = global.online_buby + sin(current_time / 770) * 0.45;
              // Not under their feet nor far over their head, where a shot could not reach it.
              if (${v.by} > ${v.ay} + 6) ${v.by} -= 0.7;
              if (${v.by} < ${v.ay} - 32) ${v.by} += 0.7;
              if (point_distance(${v.bx}, ${v.by}, ${v.ax}, ${v.ay}) >= min(36, ${v.d})) {
                global.online_bubx = ${v.bx};
                global.online_buby = ${v.by};
              }
            }
            global.online_bubx = max(24, min(room_width - 24, global.online_bubx));
            if (${v.bt} > 40) {
              for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
                if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room && global.online_ppose[${v.i}] != 4
                    && point_distance(global.online_bubx, global.online_buby, global.online_px[${v.i}], global.online_py[${v.i}] - 16) < 30) ${v.n} = ${v.i};
              }
            }
          } else if (${v.away} >= 0 && ${v.keyBubble} > 0 && ${v.bt} > 10 && keyboard_check_pressed(${v.keyBubble})) {
            ${v.n} = ${v.away};
          }
          if (${v.shotBy} >= 0 && ${v.bt} > 10) ${v.n} = ${v.shotBy};
          ${v.shotBy} = -1;
        }
        // Popped, or off to a friend: beside them, on the last ground they stood on.
        // Nested: GameMaker 8 evaluates both sides of &&, and index -1 stops the game.
        ${v.k} = -1;
        if (${v.n} >= 0) ${v.k} = ${v.safeRoom}[${v.n}];
        if (${v.k} >= 0) {
          ${v.wroom} = ${v.k};
          ${v.wx} = ${v.safeX}[${v.n}] + ${v.offx};
          ${v.wy} = ${v.safeY}[${v.n}] + ${v.offy};
          ${v.wait} = 100;
          ${v.settle} = 3;
          ${v.wobj} = -1;
          if (global.online_bub) ${send("coopPopped", `string(${v.n}) + " " + string(global.online_bubx) + " " + string(global.online_buby)`)}
          global.online_bub = 0;
          if (global.online_soft != noone && ${v.k} == room) {
            // Never died: back in, and the fight goes on.
            ${wake(v)}
            global.online_grace = ${GRACE};
            ${place(v, call)}
          } else {
            if (global.online_soft != noone) { ${wake(v)} }
            ${keep(v)}
            // Last: a game's reload may not come back to this event at all.
            ${model.reload ?? ""}
          }
        }

        // The same random numbers again from the first frame the player is back: a room that
        // reshuffles as it loads has used up the first seeding by now.
        if (${v.pseed} > 0 && ${call("me")} != noone) {
          random_set_seed(${engine === "gms" ? `int64(${v.pseed})` : v.pseed});
          ${v.pseed} = 0;
        }

        // A teammate's head is a springboard, and gives the double jump back.
        if (${v.bounceCool} > 0) ${v.bounceCool} -= 1;
        if (${v.optBounce} && ${v.who} != noone && ${v.bounceCool} == 0 && global.online_flip == 1) {
          if (${v.who}.vspeed > 0) {
            for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
              if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room && global.online_ppose[${v.i}] != 4
                  && abs(global.online_sax - global.online_px[${v.i}]) < 14
                  && global.online_say >= global.online_py[${v.i}] - 26 && global.online_say <= global.online_py[${v.i}] - 10) {
                ${v.who}.vspeed = -8.5;
                ${model.airJump ? `${v.who}.${model.airJump} = 1;` : ""}
                ${v.bounceCool} = 12;
                ${send("coopSfx", '"bounce"')}
                ${v.ex}[0] = global.online_px[${v.i}];
                ${v.ey}[0] = global.online_py[${v.i}] - 22;
                ${v.et}[0] = 20;
                break;
              }
            }
          }
        }

        ${
          bullet
            ? `
        // Replayed shots have had their two frames.
        for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) {
          if (${v.rlife}[${v.i}] > 0) {
            ${v.rlife}[${v.i}] -= 1;
            if (${v.rlife}[${v.i}] == 0) {
              if (instance_exists(${v.rid}[${v.i}])) with (${v.rid}[${v.i}]) instance_destroy();
              ${v.rid}[${v.i}] = noone;
            }
          }
        }
        // My shots that ended this frame: say where, and against what.
        if (sprite_exists(object_get_sprite(${bullet}))) mask_index = object_get_sprite(${bullet});
        for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) {
          if (${v.tid}[${v.i}] != noone) {
            if (!instance_exists(${v.tid}[${v.i}])) {
              ${v.hx} = ${v.tx}[${v.i}] + ${v.th}[${v.i}];
              ${v.hy} = ${v.ty}[${v.i}] + ${v.tv}[${v.i}];
              ${v.ht} = -1;
              ${v.ax} = 0;
              ${v.ay} = 0;
              ${model.targets
                .map(
                  (target, index) => `if (${v.ht} < 0) {
                ${v.o} = instance_place(${v.hx}, ${v.hy}, ${target});
                if (${v.o} != noone) { ${v.ht} = ${index}; ${v.ax} = ${v.hx} - ${v.o}.x; ${v.ay} = ${v.hy} - ${v.o}.y; }
              }`,
                )
                .join("\n              ")}
              if (${v.who} != noone) {
                ${send(
                  "coopHit",
                  [v.tn, v.tx, v.ty, v.th, v.tv]
                    .map((name) => `string(${name}[${v.i}])`)
                    .concat([`string(${v.ht})`, `string(${v.ax})`, `string(${v.ay})`])
                    .join(' + " " + '),
                )}
              }
              ${v.tid}[${v.i}] = noone;
            } else {
              ${v.tx}[${v.i}] = ${v.tid}[${v.i}].x;
              ${v.ty}[${v.i}] = ${v.tid}[${v.i}].y;
              ${v.th}[${v.i}] = ${v.tid}[${v.i}].hspeed;
              ${v.tv}[${v.i}] = ${v.tid}[${v.i}].vspeed;
            }
          }
        }
        // Mine reaching a friend's bubble: tell them, and the bullet is spent.
        for (${v.k} = instance_number(${bullet}) - 1; ${v.k} >= 0; ${v.k} -= 1) {
          ${v.o} = instance_find(${bullet}, ${v.k});
          ${v.n} = -1;
          for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
            if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room && global.online_ppose[${v.i}] == 4) {
              // Also half a step back: a bullet crosses most of a bubble in one.
              if (point_distance(${v.o}.x, ${v.o}.y, global.online_px[${v.i}], global.online_py[${v.i}]) < 24
                  || point_distance(${v.o}.x - ${v.o}.hspeed / 2, ${v.o}.y - ${v.o}.vspeed / 2, global.online_px[${v.i}], global.online_py[${v.i}]) < 24) ${v.n} = ${v.i};
            }
          }
          for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) if (${v.rid}[${v.i}] == ${v.o}) ${v.n} = -1;
          if (${v.n} >= 0) {
            ${send("coopShoot", `string(${v.n})`)}
            for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) if (${v.tid}[${v.i}] == ${v.o}) ${v.tid}[${v.i}] = noone;
            ${v.ex}[1] = global.online_px[${v.n}];
            ${v.ey}[1] = global.online_py[${v.n}];
            ${v.et}[1] = 20;
            with (${v.o}) instance_destroy();
          }
        }
        // And the ones that are new.
        if (${v.optBullets} && ${v.here} > 0) {
          for (${v.k} = 0; ${v.k} < instance_number(${bullet}); ${v.k} += 1) {
            ${v.o} = instance_find(${bullet}, ${v.k});
            ${v.j} = -1;
            ${v.n} = 0;
            for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) {
              if (${v.tid}[${v.i}] == ${v.o} || ${v.rid}[${v.i}] == ${v.o}) ${v.n} = 1;
              else if (${v.tid}[${v.i}] == noone) ${v.j} = ${v.i};
            }
            if (${v.n} == 0 && ${v.j} >= 0) {
              ${v.shot} = (${v.shot} + 1) mod 100000;
              ${v.tid}[${v.j}] = ${v.o};
              ${v.tn}[${v.j}] = ${v.shot};
              ${v.tx}[${v.j}] = ${v.o}.x;
              ${v.ty}[${v.j}] = ${v.o}.y;
              ${v.th}[${v.j}] = ${v.o}.hspeed;
              ${v.tv}[${v.j}] = ${v.o}.vspeed;
              ${send(
                "coopFire",
                [v.tn, v.tx, v.ty, v.th, v.tv].map((name) => `string(${name}[${v.j}])`).join(' + " " + '),
              )}
            }
          }
        }`
            : ""
        }

        // "Look here": a click anywhere on the game.
        if (${v.pingCool} > 0) ${v.pingCool} -= 1;
        if (${v.here} > 0 && ${v.pingCool} == 0 && mouse_check_button_pressed(mb_left)) {
          ${v.pingCool} = 15;
          ${send("coopPing", `string(mouse_x) + " " + string(mouse_y)`)}
          ${v.px}[${ME}] = mouse_x; ${v.py}[${ME}] = mouse_y; ${v.pt}[${ME}] = 150;
        }
        if (${v.keyReady} > 0 && keyboard_check_pressed(${v.keyReady})) {
          ${send("coopToggleReady")}
        }

        for (${v.i} = 0; ${v.i} <= ${ME}; ${v.i} += 1) if (${v.pt}[${v.i}] > 0) ${v.pt}[${v.i}] -= 1;
        for (${v.i} = 0; ${v.i} < ${SPARKS}; ${v.i} += 1) if (${v.et}[${v.i}] > 0) ${v.et}[${v.i}] -= 1;
        for (${v.i} = 0; ${v.i} < ${GRAVES}; ${v.i} += 1) if (${v.mt}[${v.i}] > 0) ${v.mt}[${v.i}] -= 1;
        for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) {
          if (${v.gkey}[${v.i}] >= 0) {
            ${v.gx}[${v.i}] += ${v.gh}[${v.i}];
            ${v.gy}[${v.i}] += ${v.gv}[${v.i}];
            ${v.gl}[${v.i}] -= 1;
            if (${v.gl}[${v.i}] <= 0) ${v.gkey}[${v.i}] = -1;
          }
        }
        // Where this player is gone now, so next frame can tell.
        ${v.had} = (${call("me")} != noone);
        ${v.lastRoom} = room;

        // The countdown itself; draw acts on its end. Only for the room it started in.
        if (${v.count} > 0 && room != ${v.countRoom}) ${v.count} = 0;
        if (${v.count} > 1) {
          if (${v.count} mod 50 == 0) ${send("coopSfx", '"tick"')}
          ${v.count} -= 1;
        } else if (${v.count} < 0) ${v.count} += 1;
      `,

      draw: ({ v, call, send, engine }) => `
        if (view_enabled) {
          ${v.vl} = view_xview[0]; ${v.vt} = view_yview[0]; ${v.vw} = view_wview[0]; ${v.vh} = view_hview[0];
        } else {
          ${v.vl} = 0; ${v.vt} = 0; ${v.vw} = room_width; ${v.vh} = room_height;
        }

        // Where friends died.
        draw_set_color(c_white);
        for (${v.i} = 0; ${v.i} < ${GRAVES}; ${v.i} += 1) {
          if (${v.mt}[${v.i}] > 0) {
            draw_set_alpha(min(0.7, ${v.mt}[${v.i}] / 100));
            draw_rectangle(${v.mx}[${v.i}] - 2, ${v.my}[${v.i}] - 9, ${v.mx}[${v.i}] + 2, ${v.my}[${v.i}] + 9, false);
            draw_rectangle(${v.mx}[${v.i}] - 7, ${v.my}[${v.i}] - 5, ${v.mx}[${v.i}] + 7, ${v.my}[${v.i}] - 1, false);
          }
        }

        // Friends' shots.
        ${
          bullet
            ? `for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) {
          if (${v.gkey}[${v.i}] >= 0) {
            ${v.o} = object_get_sprite(${bullet});
            draw_set_alpha(0.35);
            draw_set_color(c_aqua);
            draw_line(${v.gx}[${v.i}], ${v.gy}[${v.i}], ${v.gx}[${v.i}] - ${v.gh}[${v.i}] * 2, ${v.gy}[${v.i}] - ${v.gv}[${v.i}] * 2);
            if (sprite_exists(${v.o})) draw_sprite_ext(${v.o}, 0, ${v.gx}[${v.i}], ${v.gy}[${v.i}], 1, 1, 0, c_aqua, 0.75);
            else draw_circle(${v.gx}[${v.i}], ${v.gy}[${v.i}], 2, false);
          }
        }`
            : ""
        }

        // Bursts: a shot landing, a bounce, a bubble popping.
        for (${v.i} = 0; ${v.i} < ${SPARKS}; ${v.i} += 1) {
          if (${v.et}[${v.i}] > 0) {
            draw_set_alpha(${v.et}[${v.i}] / 20);
            draw_set_color(c_white);
            draw_circle(${v.ex}[${v.i}], ${v.ey}[${v.i}], (20 - ${v.et}[${v.i}]) * 1.6 + 3, true);
            for (${v.k} = 0; ${v.k} < 8; ${v.k} += 1) {
              ${v.ax} = ${v.ex}[${v.i}] + lengthdir_x((20 - ${v.et}[${v.i}]) * 2.2, ${v.k} * 45);
              ${v.ay} = ${v.ey}[${v.i}] + lengthdir_y((20 - ${v.et}[${v.i}]) * 2.2, ${v.k} * 45);
              draw_set_color(c_aqua);
              draw_circle(${v.ax}, ${v.ay}, ${v.et}[${v.i}] / 8, false);
            }
          }
        }

        // Pings, each player's in their own colour.
        for (${v.i} = 0; ${v.i} <= ${ME}; ${v.i} += 1) {
          if (${v.pt}[${v.i}] > 0) {
            ${v.ax} = max(${v.vl} + 16, min(${v.vl} + ${v.vw} - 16, ${v.px}[${v.i}]));
            ${v.ay} = max(${v.vt} + 56, min(${v.vt} + ${v.vh} - 12, ${v.py}[${v.i}]));
            ${call("marker", v.ax, v.ay, call("tint", v.i), `150 - ${v.pt}[${v.i}]`, `${v.pt}[${v.i}]`)};
            if (${v.i} < ${ME}) {
              ${call("label", v.ax, `${v.ay} - 48`, `global.online_pname[${v.i}]`, `min(1, ${v.pt}[${v.i}] / 25)`)};
            }
          }
        }

        // Friends off screen: an arrow at the edge, towards them.
        for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
          if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room) {
            if (global.online_px[${v.i}] < ${v.vl} || global.online_px[${v.i}] > ${v.vl} + ${v.vw}
                || global.online_py[${v.i}] < ${v.vt} || global.online_py[${v.i}] > ${v.vt} + ${v.vh}) {
              ${v.ax} = max(${v.vl} + 24, min(${v.vl} + ${v.vw} - 24, global.online_px[${v.i}]));
              ${v.ay} = max(${v.vt} + 24, min(${v.vt} + ${v.vh} - 24, global.online_py[${v.i}]));
              ${v.d} = point_direction(${v.ax}, ${v.ay}, global.online_px[${v.i}], global.online_py[${v.i}]);
              draw_set_alpha(0.8);
              draw_set_color(c_aqua);
              draw_triangle(
                ${v.ax} + lengthdir_x(16, ${v.d}), ${v.ay} + lengthdir_y(16, ${v.d}),
                ${v.ax} + lengthdir_x(9, ${v.d} + 130), ${v.ay} + lengthdir_y(9, ${v.d} + 130),
                ${v.ax} + lengthdir_x(9, ${v.d} - 130), ${v.ay} + lengthdir_y(9, ${v.d} - 130), false);
              ${call("label", v.ax, `${v.ay} - 14`, `global.online_pname[${v.i}]`, "0.8")};
            }
          }
        }

        // My own bubble.
        if (global.online_bub) {
          ${v.bx} = global.online_bubx + sin(current_time / 400) * 2;
          ${v.by} = global.online_buby + sin(current_time / 250) * 3;
          // Falling, as everyone else sees it too.
          ${v.n} = ${v.spr};
          if (${v.fallSpr} >= 0) ${v.n} = ${v.fallSpr};
          if (${v.n} >= 0) {
            if (sprite_exists(${v.n})) {
              draw_sprite_ext(${v.n}, floor(current_time / 100) mod sprite_get_number(${v.n}),
                ${v.bx} - sprite_get_width(${v.n}) / 2 + sprite_get_xoffset(${v.n}),
                ${v.by} - sprite_get_height(${v.n}) / 2 + sprite_get_yoffset(${v.n}),
                1, 1, 0, c_white, 0.9);
            }
          }
          ${call("orb", v.bx, v.by, "22", "1")};
          ${v.o} = ${v.word}[0];
          if (${v.away} >= 0) {
            ${v.o} = ${v.word}[1];
            for (${v.i} = 0; ${v.i} < ${SLOTS}; ${v.i} += 1) {
              if (global.online_pon[${v.i}] && global.online_proom[${v.i}] == room && global.online_ppose[${v.i}] != 4) ${v.o} = ${v.word}[0];
            }
          }
          if (${v.o} != "") ${call("label", v.bx, `${v.by} - 34`, v.o, "1")};
        }

        // Ready count, and the countdown: each number lands big, settles and fades, inside a ring
        // of dots that run out.
        if (${v.hud} != "") ${call("label", `${v.vl} + ${v.vw} / 2`, `${v.vt} + 42`, v.hud, "1")};
        if (${v.count} != 0) {
          ${v.u} = min(${v.vw}, ${v.vh}) / 11;
          ${v.ax} = ${v.vl} + ${v.vw} / 2;
          ${v.ay} = ${v.vt} + ${v.vh} / 2;
          if (${v.count} > 0) {
            ${v.k} = 49 - ((${v.count} - 1) mod 50);
            ${v.j} = ceil(${v.count} / 50);
            if (${v.j} >= 3) { ${v.n} = ${GLYPH["3"]}; ${v.o} = make_color_rgb(255, 110, 160); }
            else if (${v.j} == 2) { ${v.n} = ${GLYPH["2"]}; ${v.o} = make_color_rgb(255, 204, 61); }
            else { ${v.n} = ${GLYPH["1"]}; ${v.o} = make_color_rgb(110, 214, 255); }
            draw_set_color(c_black);
            draw_set_alpha(0.4);
            draw_circle(${v.ax}, ${v.ay}, ${v.u} * 2.1, false);
            draw_set_alpha(1);
            for (${v.i} = 0; ${v.i} < 30; ${v.i} += 1) {
              if (${v.i} >= ${v.k} * 30 / 50) draw_set_color(${v.o});
              else draw_set_color(c_dkgray);
              draw_circle(${v.ax} + lengthdir_x(${v.u} * 1.85, 90 - ${v.i} * 12), ${v.ay} + lengthdir_y(${v.u} * 1.85, 90 - ${v.i} * 12), ${v.u} * 0.1, false);
            }
            draw_set_alpha(max(0, 1 - ${v.k} / 12));
            draw_set_color(${v.o});
            draw_circle(${v.ax}, ${v.ay}, ${v.u} * (1.9 + ${v.k} / 8), true);
            draw_circle(${v.ax}, ${v.ay}, ${v.u} * (1.9 + ${v.k} / 8) + 1, true);
            ${call("big", v.n, v.ax, v.ay, `${v.u} * (1 + max(0, 8 - ${v.k}) * 0.12)`, v.o, `min(1, (50 - ${v.k}) / 10)`)};
          } else {
            ${v.k} = 40 + ${v.count};
            ${v.o} = make_color_rgb(140, 224, 110);
            ${v.d} = ${v.u} * (1 + max(0, 8 - ${v.k}) * 0.15);
            draw_set_alpha(max(0, 1 - ${v.k} / 30));
            draw_set_color(${v.o});
            for (${v.i} = 0; ${v.i} < 16; ${v.i} += 1) {
              draw_line_width(
                ${v.ax} + lengthdir_x(${v.u} * (2 + ${v.k} / 8), ${v.i} * 22.5), ${v.ay} + lengthdir_y(${v.u} * (2 + ${v.k} / 8), ${v.i} * 22.5),
                ${v.ax} + lengthdir_x(${v.u} * (2.6 + ${v.k} / 5), ${v.i} * 22.5), ${v.ay} + lengthdir_y(${v.u} * (2.6 + ${v.k} / 5), ${v.i} * 22.5), 4);
            }
            ${call("big", String(GLYPH.G), `${v.ax} - ${v.d} * 1.05`, v.ay, v.d, v.o, `min(1, -${v.count} / 10)`)};
            ${call("big", String(GLYPH.O), `${v.ax} + ${v.d} * 0.3`, v.ay, v.d, v.o, `min(1, -${v.count} / 10)`)};
            ${call("big", String(GLYPH["!"]), `${v.ax} + ${v.d} * 1.3`, v.ay, v.d, v.o, `min(1, -${v.count} / 10)`)};
          }
        }
        draw_set_alpha(1);
        draw_set_color(c_white);

        // Everyone restarts this room onto the same random numbers, back where they came into it,
        // alive. From the very last thing drawn in the frame: seeded any earlier, the old room's
        // objects would go on taking numbers first.
        if (${v.count} == 1) {
          if (global.online_soft != noone) {
            ${wake(v)}
            // Gone with the room, unless persistent, which GameMaker 8 has already restored.
            ${v.wake} = noone;
          }
          global.online_bub = 0;
          ${v.had} = 0;
          ${v.count} = -40;
          ${send("coopSfx", '"go"')}
          // The Studio emulator only takes a whole-number type here (GameMaker takes either).
          random_set_seed(${engine === "gms" ? `int64(${v.seed})` : v.seed});
          ${v.pseed} = ${v.seed};
          ${v.wait} = 0;
          if (${v.inRoom} == room) {
            ${v.wroom} = room;
            ${v.wx} = ${v.inX};
            ${v.wy} = ${v.inY};
            ${v.wobj} = ${v.inObj};
            ${v.wait} = 100;
            ${v.settle} = 3;
          }
          room_restart();
        }
      `,
    },
    receive: {
      coopFresh: ({ v }) => `
        ${v.pseed} = 0;
        ${v.wait} = 0;
        if (file_exists(${file})) file_delete(${file});
      `,
      // "<bullets> <bubble> <bounce> <bubbleKey> <readyKey>"
      coopCfg: ({ v, payload, call }) => `
        ${v.optBullets} = real(${call("field", payload, "1")});
        ${v.optBubble} = real(${call("field", payload, "2")});
        ${v.optBounce} = real(${call("field", payload, "3")});
        ${v.keyBubble} = real(${call("field", payload, "4")});
        ${v.keyReady} = real(${call("field", payload, "5")});
        // A soft bubble ends in endStep, by the game's own death.
        if (!${v.optBubble} && global.online_soft == noone) global.online_bub = 0;
      `,
      coopWord: ({ v, payload, call }) => `
        ${v.i} = real(${call("field", payload, "1")});
        ${v.word}[${v.i}] = ${call("rest", payload, "2")};
      `,
      coopHud: ({ v, payload }) => `${v.hud} = ${payload};`,
      // "<slot>": that friend shot my bubble.
      coopShot: ({ v, payload }) => `if (global.online_bub) ${v.shotBy} = real(${payload});`,
      coopGo: ({ v, payload }) => `
        ${v.seed} = real(${payload});
        ${v.count} = 150;
        ${v.countRoom} = room;
      `,
      // "<slot> <n> <x> <y> <hspeed> <vspeed>": a friend fired.
      coopGhost: ({ v, payload, call }) => `
        ${v.key} = real(${call("field", payload, "1")}) * 100000 + real(${call("field", payload, "2")});
        for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) {
          if (${v.gkey}[${v.i}] < 0) {
            ${v.gkey}[${v.i}] = ${v.key};
            ${v.gx}[${v.i}] = real(${call("field", payload, "3")});
            ${v.gy}[${v.i}] = real(${call("field", payload, "4")});
            ${v.gh}[${v.i}] = real(${call("field", payload, "5")});
            ${v.gv}[${v.i}] = real(${call("field", payload, "6")});
            ${v.gl}[${v.i}] = 60;
            break;
          }
        }
      `,
      // "<slot> <n> <x> <y> <hspeed> <vspeed> <target> <dx> <dy>": that shot ended there.
      coopLand: ({ v, payload, call }) =>
        bullet
          ? `
        ${v.key} = real(${call("field", payload, "1")}) * 100000 + real(${call("field", payload, "2")});
        ${v.hx} = real(${call("field", payload, "3")});
        ${v.hy} = real(${call("field", payload, "4")});
        ${v.hh} = real(${call("field", payload, "5")});
        ${v.hv} = real(${call("field", payload, "6")});
        ${v.ht} = real(${call("field", payload, "7")});
        ${v.ax} = real(${call("field", payload, "8")});
        ${v.ay} = real(${call("field", payload, "9")});
        for (${v.i} = 0; ${v.i} < ${GHOSTS}; ${v.i} += 1) if (${v.gkey}[${v.i}] == ${v.key}) ${v.gkey}[${v.i}] = -1;
        if (${v.optBullets}) {
          // Against the same thing on this screen, which may not be where it is on theirs.
          ${model.targets
            .map(
              (target, index) => `if (${v.ht} == ${index}) {
            if (instance_exists(${target})) {
              ${v.o} = instance_nearest(${v.hx} + ${v.hh}, ${v.hy} + ${v.hv}, ${target});
              ${v.hx} = ${v.o}.x + ${v.ax} - ${v.hh};
              ${v.hy} = ${v.o}.y + ${v.ay} - ${v.hv};
            }
          }`,
            )
            .join("\n          ")}
          ${v.j} = -1;
          for (${v.i} = 0; ${v.i} < ${TRACKED}; ${v.i} += 1) if (${v.rid}[${v.i}] == noone) ${v.j} = ${v.i};
          if (${v.j} >= 0) {
            ${v.o} = instance_create(${v.hx}, ${v.hy}, ${bullet});
            ${v.o}.x = ${v.hx};
            ${v.o}.y = ${v.hy};
            ${v.o}.hspeed = ${v.hh};
            ${v.o}.vspeed = ${v.hv};
            ${v.o}.visible = false;
            ${v.rid}[${v.j}] = ${v.o};
            ${v.rlife}[${v.j}] = 2;
            ${v.n} = 0;
            with (${v.o}) {
              ${model.saves
                .map(
                  (save) =>
                    `if (place_meeting(x, y, ${save}) || place_meeting(x + hspeed, y + vspeed, ${save})) other.${v.n} = 1;`,
                )
                .join("\n              ")}
              if (other.${v.n}) instance_destroy();
            }
            if (!${v.n}) {
              for (${v.i} = ${SPARKS} - 1; ${v.i} > 0; ${v.i} -= 1) {
                if (${v.et}[${v.i}] == 0) {
                  ${v.ex}[${v.i}] = ${v.hx} + ${v.hh};
                  ${v.ey}[${v.i}] = ${v.hy} + ${v.hv};
                  ${v.et}[${v.i}] = 12;
                  break;
                }
              }
            }
          }
        }`
          : "",
      // "<slot> <x> <y>"
      coopLook: ({ v, payload, call }) => `
        ${v.i} = real(${call("field", payload, "1")});
        ${v.px}[${v.i}] = real(${call("field", payload, "2")});
        ${v.py}[${v.i}] = real(${call("field", payload, "3")});
        ${v.pt}[${v.i}] = 150;
      `,
      // "<x> <y>"
      coopGrave: ({ v, payload, call }) => `
        for (${v.i} = ${GRAVES} - 1; ${v.i} > 0; ${v.i} -= 1) {
          ${v.mx}[${v.i}] = ${v.mx}[${v.i} - 1];
          ${v.my}[${v.i}] = ${v.my}[${v.i} - 1];
          ${v.mt}[${v.i}] = ${v.mt}[${v.i} - 1];
        }
        ${v.mx}[0] = real(${call("field", payload, "1")});
        ${v.my}[0] = real(${call("field", payload, "2")});
        ${v.mt}[0] = 1000;
      `,
      // "<x> <y>": a bubble burst there.
      coopBurst: ({ v, payload, call }) => `
        for (${v.i} = 0; ${v.i} < 3; ${v.i} += 1) {
          ${v.ex}[${v.i}] = real(${call("field", payload, "1")}) + (${v.i} - 1) * 10;
          ${v.ey}[${v.i}] = real(${call("field", payload, "2")}) - abs(${v.i} - 1) * 8;
          ${v.et}[${v.i}] = 20 - ${v.i} * 3;
        }
      `,
    },
  });

  mod.onStart(() => mod.send("coopFresh", ""));
};
