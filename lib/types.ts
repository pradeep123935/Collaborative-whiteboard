export interface Transform {
  x: number
  y: number
  scale: number
}

export interface Point {
  x: number
  y: number
}

export interface Shape {
  id: string
  type: "rect"
  x: number
  y: number
  width: number
  height: number
  color: string
  strokeWidth: number
}