"use client";

import { useSyncExternalStore } from "react";
import { paperStore } from "./store";

export function usePaper() {
  return useSyncExternalStore(paperStore.subscribe, paperStore.getSnapshot, paperStore.getServerSnapshot);
}
