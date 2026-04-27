"use client";

import { useEffect } from "react";
import { useCanvasTransform } from "@/hooks/useCanvasTransform";
import { useCanvasDrawing } from "@/hooks/useCanvasDrawing";
import { drawGrid, drawShape, applyTransform } from "@/lib/drawing";

export default function CanvasBoard() {
  const { canvasRef, transform } = useCanvasTransform();
  const { shapes, temp, handlers } = useCanvasDrawing(transform);

  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!canvas) return;

    const ctx = canvas.getContext("2d")!;
    if (!ctx) return;

    function resize() {
      const rect = canvas.parentElement?.getBoundingClientRect() || canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;

      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }

    resize();
    window.addEventListener("resize", resize);

    function render() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();

      drawGrid(ctx, transform, canvas);
      applyTransform(ctx, transform);

      shapes.current.forEach((s) => drawShape(ctx, s));
      if (temp.current) drawShape(ctx, temp.current);

      requestAnimationFrame(render);
    }

    const animationId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animationId);
    };
  }, [transform, canvasRef]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full bg-white"
      style={{ touchAction: "none", display: "block" }}
      {...handlers}
    />
  );
}
