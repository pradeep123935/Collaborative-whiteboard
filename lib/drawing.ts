import { Shape, Transform } from "./types";

export function applyTransform(ctx: CanvasRenderingContext2D, t: Transform) {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(t.scale * dpr, 0, 0, t.scale * dpr, t.x * dpr, t.y * dpr);
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  t: Transform,
  canvas: HTMLCanvasElement,
) {
  const dpr = window.devicePixelRatio || 1;
  const spacing = 40;

  // Use CSS pixels for bounds calculation
  const viewWidth = canvas.width / dpr;
  const viewHeight = canvas.height / dpr;

  const x0 = -t.x / t.scale;
  const y0 = -t.y / t.scale;
  const x1 = (viewWidth - t.x) / t.scale;
  const y1 = (viewHeight - t.y) / t.scale;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.strokeStyle = "#eee";
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let x = Math.floor(x0 / spacing) * spacing; x < x1; x += spacing) {
    const sx = x * t.scale + t.x;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, viewHeight);
  }

  for (let y = Math.floor(y0 / spacing) * spacing; y < y1; y += spacing) {
    const sy = y * t.scale + t.y;
    ctx.moveTo(0, sy);
    ctx.lineTo(viewWidth, sy);
  }

  ctx.stroke();
  ctx.restore();
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: Shape) {
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = shape.strokeWidth;

  ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
}

export function hitTest(shape: Shape, x: number, y: number): boolean {
  const minX = Math.min(shape.x, shape.x + shape.width);
  const maxX = Math.max(shape.x, shape.x + shape.width);
  const minY = Math.min(shape.y, shape.y + shape.height);
  const maxY = Math.max(shape.y, shape.y + shape.height);

  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}
