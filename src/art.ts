/**
 * The drawn parts of co-op: the countdown's big characters and the ping marker. Shapes rather than
 * text, so they can grow and bounce, which a picture of text cannot.
 */

import type { Mod } from "@sculptr/sdk";

/** Strokes in a box one wide and two tall, centred: each a run of x,y points. */
const GLYPHS: Record<string, number[][]> = {
  "3": [[-0.45, -0.75, -0.1, -1, 0.35, -0.85, 0.42, -0.42, 0, -0.06, 0.46, 0.32, 0.4, 0.8, 0, 1, -0.45, 0.78]],
  "2": [[-0.45, -0.6, -0.25, -0.95, 0.2, -1, 0.45, -0.68, 0.4, -0.3, -0.45, 1, 0.5, 1]],
  "1": [
    [-0.3, -0.6, 0.1, -1, 0.1, 1],
    [-0.3, 1, 0.45, 1],
  ],
  G: [[0.45, -0.75, 0, -1, -0.4, -0.7, -0.5, 0, -0.4, 0.7, 0, 1, 0.45, 0.8, 0.45, 0.08, 0.05, 0.08]],
  O: [[0, -1, 0.38, -0.7, 0.5, 0, 0.38, 0.7, 0, 1, -0.38, 0.7, -0.5, 0, -0.38, -0.7, 0, -1]],
  "!": [
    [0, -1, 0, 0.38],
    [0, 0.96, 0, 0.97],
  ],
};

export const GLYPH = Object.fromEntries(Object.keys(GLYPHS).map((name, index) => [name, index])) as Record<
  "3" | "2" | "1" | "G" | "O" | "!",
  number
>;

export const installArt = function (mod: Mod): void {
  /** One character, `u` half as tall as it is drawn, with round-ended strokes `w` thick. */
  mod.resource.script.create({
    name: "glyph",
    args: ["which", "x", "y", "u", "w"],
    body: ({ a }) =>
      Object.values(GLYPHS)
        .map((strokes, index) => {
          const x = (n: number) => `${a.x} + (${n}) * ${a.u}`;
          const y = (n: number) => `${a.y} + (${n}) * ${a.u}`;
          const lines = strokes.flatMap((points) => {
            const out: string[] = [];
            for (let at = 0; at + 1 < points.length; at += 2) {
              const [px, py] = [points[at]!, points[at + 1]!];
              out.push(`draw_circle(${x(px)}, ${y(py)}, ${a.w} / 2, false);`);
              if (at + 3 < points.length) {
                out.push(`draw_line_width(${x(px)}, ${y(py)}, ${x(points[at + 2]!)}, ${y(points[at + 3]!)}, ${a.w});`);
              }
            }
            return out;
          });
          return `if (${a.which} == ${index}) {\n${lines.join("\n")}\n}`;
        })
        .join("\n"),
  });

  /** A character in colour, over its own dark outline, with a light core. */
  mod.resource.script.create({
    name: "big",
    args: ["which", "x", "y", "u", "colour", "alpha"],
    body: ({ a, call }) => `draw_set_alpha(${a.alpha});
draw_set_color(c_black);
${call("glyph", a.which, `${a.x} + ${a.u} * 0.1`, `${a.y} + ${a.u} * 0.12`, a.u, `${a.u} * 0.5`)};
${call("glyph", a.which, a.x, a.y, a.u, `${a.u} * 0.5`)};
draw_set_color(${a.colour});
${call("glyph", a.which, a.x, a.y, a.u, `${a.u} * 0.32`)};
draw_set_color(c_white);
draw_set_alpha(${a.alpha} * 0.7);
${call("glyph", a.which, `${a.x} - ${a.u} * 0.03`, `${a.y} - ${a.u} * 0.04`, a.u, `${a.u} * 0.07`)};`,
  });

  /** One colour per player slot, so two pings are told apart at a glance. */
  mod.resource.script.create({
    name: "tint",
    args: ["slot"],
    body: ({ a }) => `if (${a.slot} mod 5 == 0) return make_color_rgb(255, 204, 61);
if (${a.slot} mod 5 == 1) return make_color_rgb(110, 214, 255);
if (${a.slot} mod 5 == 2) return make_color_rgb(255, 110, 160);
if (${a.slot} mod 5 == 3) return make_color_rgb(140, 224, 110);
return make_color_rgb(190, 140, 255);`,
  });

  /**
   * "Look here": ripples spreading on the spot and a pin that drops onto it and bobs. `age` is steps
   * since it was placed, `left` steps until it goes.
   */
  mod.resource.script.create({
    name: "marker",
    args: ["x", "y", "colour", "age", "left"],
    body: ({ a }) => `var ol_i, ol_r, ol_a, ol_lift, ol_y;
ol_a = min(1, ${a.left} / 25);
draw_set_color(${a.colour});
for (ol_i = 0; ol_i < 3; ol_i += 1) {
  ol_r = (${a.age} + ol_i * 14) mod 42;
  draw_set_alpha(ol_a * (1 - ol_r / 42));
  draw_ellipse(${a.x} - ol_r - 4, ${a.y} - ol_r * 0.45 - 2, ${a.x} + ol_r + 4, ${a.y} + ol_r * 0.45 + 2, true);
}
ol_lift = max(0, 10 - ${a.age}) * 6 + abs(sin(${a.age} / 8)) * 5;
ol_y = ${a.y} - 24 - ol_lift;
draw_set_alpha(ol_a * 0.35);
draw_set_color(c_black);
draw_ellipse(${a.x} - 6, ${a.y} - 2, ${a.x} + 6, ${a.y} + 2, false);
draw_set_alpha(ol_a);
draw_triangle(${a.x} - 10, ol_y + 4, ${a.x} + 10, ol_y + 4, ${a.x}, ol_y + 22, false);
draw_circle(${a.x}, ol_y, 11, false);
draw_set_color(${a.colour});
draw_triangle(${a.x} - 7, ol_y + 4, ${a.x} + 7, ol_y + 4, ${a.x}, ol_y + 18, false);
draw_circle(${a.x}, ol_y, 9, false);
draw_set_color(c_white);
draw_circle(${a.x}, ol_y, 4, false);`,
  });
};
