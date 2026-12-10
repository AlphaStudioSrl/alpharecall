"use client";

import * as React from "react";

import { LazyMotion, domAnimation, m, useAnimation } from "motion/react";
import type { HTMLAttributes } from "react";
import { forwardRef, useCallback, useImperativeHandle, useRef } from "react";

import { cn } from "@/lib/utils";

export interface LayoutPanelTopIconHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

interface LayoutPanelTopIconProps extends HTMLAttributes<HTMLDivElement> {
  size?: number | string;
  color?: string;
  strokeWidth?: number | string;
}

const LayoutPanelTopIcon = /* @__PURE__ */ forwardRef<
  LayoutPanelTopIconHandle,
  LayoutPanelTopIconProps
>(({ onMouseEnter, onMouseLeave, className, size = 28, color, strokeWidth, ...props }, ref) => {
  const controls = useAnimation();
  const isControlledRef = useRef(false);

  useImperativeHandle(ref, () => {
    isControlledRef.current = true;

    return {
      startAnimation: () => controls.start("animate"),
      stopAnimation: () => controls.start("normal"),
    };
  });

  const handleMouseEnter = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isControlledRef.current) {
        onMouseEnter?.(e);
      } else {
        controls.start("animate");
      }
    },
    [controls, onMouseEnter]
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isControlledRef.current) {
        onMouseLeave?.(e);
      } else {
        controls.start("normal");
      }
    },
    [controls, onMouseLeave]
  );

  return (
    <LazyMotion features={domAnimation}>
      <div
        className={cn("ar-aicon", className)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        {...props}
      >
        <svg
          fill="none"
          height={size}
          stroke={color ?? "currentColor"}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={strokeWidth ?? 2}
          viewBox="0 0 24 24"
          width={size}
          xmlns="http://www.w3.org/2000/svg"
        >
          <m.rect
            animate={controls}
            height="7"
            initial="normal"
            rx="1"
            variants={{
              normal: { opacity: 1, translateY: 0 },
              animate: {
                opacity: [0, 1],
                translateY: [-5, 0],
                transition: {
                  opacity: { duration: 0.5, times: [0.2, 1] },
                  duration: 0.5,
                },
              },
            }}
            width="18"
            x="3"
            y="3"
          />
          <m.rect
            animate={controls}
            height="7"
            initial="normal"
            rx="1"
            variants={{
              normal: { opacity: 1, translateX: 0 },
              animate: {
                opacity: [0, 1],
                translateX: [-10, 0],
                transition: {
                  opacity: { duration: 0.7, times: [0.5, 1] },
                  translateX: { delay: 0.3 },
                  duration: 0.5,
                },
              },
            }}
            width="7"
            x="3"
            y="14"
          />
          <m.rect
            animate={controls}
            height="7"
            initial="normal"
            rx="1"
            variants={{
              normal: { opacity: 1, translateX: 0 },
              animate: {
                opacity: [0, 1],
                translateX: [10, 0],
                transition: {
                  opacity: { duration: 0.8, times: [0.5, 1] },
                  translateX: { delay: 0.4 },
                  duration: 0.5,
                },
              },
            }}
            width="7"
            x="14"
            y="14"
          />
        </svg>
      </div>
    </LazyMotion>
  );
});

export { LayoutPanelTopIcon };
