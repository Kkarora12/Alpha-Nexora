"use client";

import { useEffect, useRef } from "react";

// Escape should close only the TOPMOST overlay (order ticket over chart over analysis
// drawer...), not all of them at once. Overlays register in the order they open, and a
// single document-level listener calls the most recently opened one.

const stack: Array<() => void> = [];
let attached = false;

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && stack.length > 0) stack[stack.length - 1]();
}

export function useEscapeClose(onClose: () => void, active = true) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    const handler = () => latest.current();
    stack.push(handler);
    if (!attached) {
      document.addEventListener("keydown", onKey);
      attached = true;
    }
    return () => {
      const i = stack.lastIndexOf(handler);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0 && attached) {
        document.removeEventListener("keydown", onKey);
        attached = false;
      }
    };
  }, [active]);
}
