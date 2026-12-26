// Availability and new/used condition are independent attributes.
export function availability(status: string, ar: boolean) {
  if (status === "AVAILABLE") return ar ? "متوفرة" : "Available";
  if (status === "SOLD") return ar ? "مباعة" : "Sold";
  return ar ? "تواصل لمعرفة التوفر" : "Confirm availability";
}
