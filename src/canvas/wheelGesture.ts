export interface WheelLikeInput {
  deltaX: number;
  deltaY: number;
  ctrlKey: boolean;
}

export type WheelIntent = "zoom" | "pan";

export function getWheelIntent(input: WheelLikeInput): WheelIntent {
  if (input.ctrlKey) {
    return "zoom";
  }

  // Trackpad pan gestures are typically small deltas and often include deltaX.
  if (Math.abs(input.deltaX) > 0 || Math.abs(input.deltaY) < 40) {
    return "pan";
  }

  return "zoom";
}
