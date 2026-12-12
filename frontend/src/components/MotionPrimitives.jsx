import { useEffect, useRef } from "react";
import gsap from "gsap";

export function AnimatedSection({ children, triggerKey, className = "" }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".gsap-card",
        { y: 12, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.38,
          stagger: 0.04,
          ease: "power2.out",
          clearProps: "transform",
        }
      );
    }, containerRef);

    return () => ctx.revert();
  }, [triggerKey]);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}

export function BmsCard({ children, className = "" }) {
  return <div className={`bms-card gsap-card ${className}`}>{children}</div>;
}

export function KpiTile({ children, className = "" }) {
  return <div className={`kpi-tile gsap-card ${className}`}>{children}</div>;
}

export function VerdictBanner({ children, className = "" }) {
  return <div className={`verdict-banner gsap-card ${className}`}>{children}</div>;
}
