// The sealed door's carving on floor 100. Canon says the phrase is "in the
// Architect's ancient script" and gives only its best translation ("The one
// who opens this was always meant to."). The script itself has never been
// designed, so these glyphs are a PLACEHOLDER: abstract strokes made up from a
// fixed seed, not a real alphabet and not a cipher of the translation
// (docs/decisions.md). Replace them when the owner designs the script.

/** The canon translation, as scholars render it (docs/canon.md → The Architect). */
export const SEALED_DOOR_TRANSLATION = "The one who opens this was always meant to.";

/** A glyph: line segments in a unit box (x right, y down), each [x1, y1, x2, y2]. */
export type Glyph = Array<[number, number, number, number]>;

/** `count` placeholder glyphs, always the same ones. */
export function architectGlyphs(count: number): Glyph[] {
  let s = 0x5eed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pts = [0, 0.5, 1];
  const pick = () => pts[Math.floor(rand() * 3)]!;
  const out: Glyph[] = [];
  for (let i = 0; i < count; i++) {
    const g: Glyph = [[0.5, 0, 0.5, 1]]; // every glyph hangs from a spine
    const strokes = 2 + Math.floor(rand() * 3);
    for (let k = 0; k < strokes; k++) {
      const x1 = pick();
      const y1 = pick();
      let x2 = pick();
      let y2 = pick();
      if (x1 === x2 && y1 === y2) x2 = 1 - x2 || 1;
      if (x1 === x2 && x1 === 0.5) y2 = y1 === 0 ? 1 : 0;
      g.push([x1, y1, x2, y2]);
    }
    out.push(g);
  }
  return out;
}

/** Draws glyphs in a row centred on (cx, cy), each `size` tall. */
export function drawGlyphs(ctx: CanvasRenderingContext2D, glyphs: Glyph[], cx: number, cy: number, size: number) {
  const gap = size * 0.45;
  const w = size * 0.7;
  const total = glyphs.length * w + (glyphs.length - 1) * gap;
  let x = cx - total / 2;
  ctx.lineCap = "round";
  for (const g of glyphs) {
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of g) {
      ctx.moveTo(x + x1 * w, cy - size / 2 + y1 * size);
      ctx.lineTo(x + x2 * w, cy - size / 2 + y2 * size);
    }
    ctx.stroke();
    x += w + gap;
  }
}
