import { useRef } from "react";
import { Shape, Point, Transform } from "@/lib/types";
import { hitTest } from "@/lib/drawing";

export function useCanvasDrawing(transform: Transform) {
  const shapes = useRef<Shape[]>([]);
  const temp = useRef<Shape | null>(null);
  const selected = useRef<Shape | null>(null);
  const isDragging = useRef(false);
  const dragOffset = useRef<Point | null>(null);

  const isDrawing = useRef(false);
  const start = useRef<Point | null>(null);

  function screenToWorld(sx: number, sy: number, rect: DOMRect): Point {
    return {
      x: (sx - rect.left - transform.x) / transform.scale,
      y: (sy - rect.top - transform.y) / transform.scale,
    };
  }

  function onMouseDown(e: React.MouseEvent<HTMLCanvasElement>) {
    console.log("Mouse down", e.clientX, e.clientY);
    const rect = e.currentTarget.getBoundingClientRect();
    const p = screenToWorld(e.clientX, e.clientY, rect);

    const found = shapes.current.find((shape) => hitTest(shape, p.x, p.y));

    if (found) {
      selected.current = found;
      isDragging.current = true;
      dragOffset.current = {
        x: p.x - found.x,
        y: p.y - found.y,
      };
      return;
    }

    isDrawing.current = true;
    start.current = p;
  }

  function onMouseMove(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const p = screenToWorld(e.clientX, e.clientY, rect);
    if (isDragging.current && selected.current && dragOffset.current) {
      selected.current.x = p.x - dragOffset.current.x;
      selected.current.y = p.y - dragOffset.current.y;
      return;
    }
    if (!isDrawing.current || !start.current) return;

    temp.current = {
      id: "temp",
      type: "rect",
      x: start.current.x,
      y: start.current.y,
      width: p.x - start.current.x,
      height: p.y - start.current.y,
      color: "black",
      strokeWidth: 2,
    };
  }

  function onMouseUp() {
    if (temp.current) {
      shapes.current.push({ ...temp.current, id: crypto.randomUUID() });
    }

    temp.current = null;
    isDrawing.current = false;
    isDragging.current = false;
    selected.current = null;
    start.current = null;
    dragOffset.current = null;
  }

  return {
    shapes,
    temp,
    handlers: {
      onMouseDown,
      onMouseMove,
      onMouseUp,
    },
  };
}
