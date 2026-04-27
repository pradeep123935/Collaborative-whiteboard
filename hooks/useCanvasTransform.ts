import { useRef, useState, useEffect } from "react"
import { Transform } from "@/lib/types"

export function useCanvasTransform() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const [transform, setTransform] = useState<Transform>({
    x: 0,
    y: 0,
    scale: 1,
  })

  const isPanning = useRef(false)
  const last = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    function onWheel(e: WheelEvent) {
      e.preventDefault()

      const rect = canvas!.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top

      const factor = Math.pow(1.1, -e.deltaY / 100)

      setTransform((t) => {
        const newScale = t.scale * factor
        const ratio = newScale / t.scale

        return {
          scale: newScale,
          x: sx - (sx - t.x) * ratio,
          y: sy - (sy - t.y) * ratio,
        }
      })
    }

    function onMouseDown(e: MouseEvent) {
      if (e.button === 1 || e.shiftKey) {
        isPanning.current = true
        last.current = { x: e.clientX, y: e.clientY }
      }
    }

    function onMouseMove(e: MouseEvent) {
      if (!isPanning.current) return

      const dx = e.clientX - last.current.x
      const dy = e.clientY - last.current.y

      last.current = { x: e.clientX, y: e.clientY }

      setTransform((t) => ({
        ...t,
        x: t.x + dx,
        y: t.y + dy,
      }))
    }

    function onMouseUp() {
      isPanning.current = false
    }

    canvas!.addEventListener("wheel", onWheel, { passive: false })
    canvas!.addEventListener("mousedown", onMouseDown)
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", onMouseUp)

    return () => {
      canvas!.removeEventListener("wheel", onWheel)
      canvas!.removeEventListener("mousedown", onMouseDown)
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", onMouseUp)
    }
  }, [])

  return { canvasRef, transform }
}