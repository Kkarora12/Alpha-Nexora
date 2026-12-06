"use client";

import { useSyncExternalStore } from "react";
import { dashboardStore } from "./store";

export function useDashboard() {
  return useSyncExternalStore(dashboardStore.subscribe, dashboardStore.getSnapshot, dashboardStore.getServerSnapshot);
}
