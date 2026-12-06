"use client";

import { useEffect, useState } from "react";

type Props = { className?: string };

export default function ISTClock({ className = "" }: Props) {
  const [time, setTime] = useState("--:--:-- IST");

  useEffect(() => {
    const update = () => setTime(
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date()) + " IST"
    );
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return <span aria-label="Current India time" className={className}>{time}</span>;
}
