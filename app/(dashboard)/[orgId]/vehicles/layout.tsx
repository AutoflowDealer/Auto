import type { ReactNode } from "react";
import { CarAttempts } from "@/components/vehicles/page/CarAttempts";

/** Stays mounted while one car's page gives way to another's, and with it the attempts that got no answer yet. */
export default function VehiclesLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <CarAttempts>{children}</CarAttempts>;
}
