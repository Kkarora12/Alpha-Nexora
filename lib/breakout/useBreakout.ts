"use client";

import { useSyncExternalStore } from "react";
import { breakoutStore } from "./alertsStore";

export function useBreakout() {
  return useSyncExternalStore(breakoutStore.subscribe, breakoutStore.getSnapshot, breakoutStore.getServerSnapshot);
}
