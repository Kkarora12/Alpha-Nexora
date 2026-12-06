// Confidence score color bands, per spec:
// 90-100%: Dark Green · 75-89%: Green · 60-74%: Orange · Below 60%: Red
export function confidenceClass(score: number): string {
  if (score >= 90) return "text-confdark";
  if (score >= 75) return "text-buy";
  if (score >= 60) return "text-watch";
  return "text-sell";
}

export function confidenceBarClass(score: number): string {
  if (score >= 90) return "bg-confdark";
  if (score >= 75) return "bg-buy";
  if (score >= 60) return "bg-watch";
  return "bg-sell";
}
