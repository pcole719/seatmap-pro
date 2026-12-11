"use client";

import * as React from "react";
import { LucideIcon } from "lucide-react";
import { motion, AnimatePresence, type Transition } from "motion/react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { cn } from "../../lib/utils";

type RadialMenuProps = {
  children?: React.ReactNode;
  menuItems: MenuItem[];
  size?: number;
  iconSize?: number;
  bandWidth?: number;
  innerGap?: number;
  outerGap?: number;
  outerRingWidth?: number;
  onSelect?: (item: MenuItem) => void;
  /** Applied to the trigger wrapper — use it to make the trigger fill its parent. */
  triggerClassName?: string;
  /**
   * Consulted at right-click time. Return false to swallow the open, leaving the
   * host free to handle that click some other way. The native menu is still
   * suppressed by Radix, so the host does not need to preventDefault itself.
   */
  canOpen?: () => boolean;
  /**
   * Re-anchors the ring at open time. Return where the content's top-left
   * should sit relative to where Radix would otherwise put it (2px right of the
   * pointer), or null to leave the default pointer positioning alone.
   *
   * Radix's ContextMenu hardcodes `side`, `sideOffset` and `align` after its
   * prop spread, so they cannot be overridden — the shift is applied as a
   * transform on the content instead, with collision avoidance turned off so
   * the base position stays predictable.
   */
  getOffset?: (size: number) => { x: number; y: number } | null;
};

type MenuItem = {
  id: number;
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
};

type Point = { x: number; y: number };

const menuTransition: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 1,
};

const wedgeTransition: Transition = {
  duration: 0.05,
  ease: "easeOut",
};

const FULL_CIRCLE = 360;
const START_ANGLE = -90;

function degToRad(deg: number) {
  return (deg * Math.PI) / 180;
}

function polarToCartesian(radius: number, angleDeg: number): Point {
  const rad = degToRad(angleDeg);
  return {
    x: Math.cos(rad) * radius,
    y: Math.sin(rad) * radius,
  };
}

function slicePath(index: number, total: number, wedgeRadius: number, innerRadius: number) {
  if (total <= 0) return "";

  // single item → full donut ring
  if (total === 1) {
    return `
      M ${wedgeRadius} 0
      A ${wedgeRadius} ${wedgeRadius} 0 1 1 ${-wedgeRadius} 0
      A ${wedgeRadius} ${wedgeRadius} 0 1 1 ${wedgeRadius} 0
      M ${innerRadius} 0
      A ${innerRadius} ${innerRadius} 0 1 0 ${-innerRadius} 0
      A ${innerRadius} ${innerRadius} 0 1 0 ${innerRadius} 0
    `;
  }

  const anglePerSlice = FULL_CIRCLE / total;
  const midDeg = START_ANGLE + anglePerSlice * index;
  const halfSlice = anglePerSlice / 2;

  const startDeg = midDeg - halfSlice;
  const endDeg = midDeg + halfSlice;

  const outerStart = polarToCartesian(wedgeRadius, startDeg);
  const outerEnd = polarToCartesian(wedgeRadius, endDeg);
  const innerStart = polarToCartesian(innerRadius, startDeg);
  const innerEnd = polarToCartesian(innerRadius, endDeg);

  const largeArcFlag = anglePerSlice > 180 ? 1 : 0;

  return `
    M ${outerStart.x} ${outerStart.y}
    A ${wedgeRadius} ${wedgeRadius} 0 ${largeArcFlag} 1 ${outerEnd.x} ${outerEnd.y}
    L ${innerEnd.x} ${innerEnd.y}
    A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${innerStart.x} ${innerStart.y}
    Z
  `;
}

function RadialMenu({
  children,
  menuItems,
  size = 240,
  iconSize = 18,
  bandWidth = 50,
  innerGap = 8,
  outerGap = 8,
  outerRingWidth = 12,
  onSelect,
  triggerClassName,
  canOpen,
  getOffset,
}: RadialMenuProps) {
  const radius = size / 2;

  const outerRingOuterRadius = radius;
  const outerRingInnerRadius = outerRingOuterRadius - outerRingWidth;

  const wedgeOuterRadius = outerRingInnerRadius - outerGap;
  const wedgeInnerRadius = wedgeOuterRadius - bandWidth;

  const iconRingRadius = (wedgeOuterRadius + wedgeInnerRadius) / 2;

  const centerRadius = Math.max(wedgeInnerRadius - innerGap, 0);

  const slice = 360 / menuItems.length;

  const itemRefs = React.useRef<(HTMLElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const [open, setOpen] = React.useState<boolean>(false);
  const [offset, setOffset] = React.useState<{ x: number; y: number } | null>(null);

  const resetActive = () => setActiveIndex(null);

  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      if (canOpen && !canOpen()) return;
      // Resolved here, in the same tick as `open`, so the first painted frame
      // is already in the right place — no visible jump from pointer to target.
      setOffset(getOffset?.(size) ?? null);
    }
    setOpen(isOpen);
    if (!isOpen) resetActive();
  };

  return (
    <ContextMenu.Root open={open} onOpenChange={handleOpenChange}>
      <ContextMenu.Trigger asChild>
        <div className={cn("select-none outline-none", triggerClassName)}>
          {children ? (
            children
          ) : (
            <div className="size-80 flex justify-center items-center border-2 border-dashed rounded-lg">
              Right-click here.
            </div>
          )}
        </div>
      </ContextMenu.Trigger>

      <AnimatePresence>
        {open && (
          <ContextMenu.Portal forceMount>
            <ContextMenu.Content
              forceMount
              className="outline-none"
              asChild
              avoidCollisions={offset === null}
            >
              <div
                style={
                  offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined
                }
              >
                <motion.div
                  style={{ width: size, height: size }}
                  className="relative rounded-full overflow-hidden shadow-xl outline-none"
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.5 }}
                  transition={menuTransition}
                >
                  <svg
                    className="absolute inset-0 size-full"
                    viewBox={`${-radius} ${-radius} ${radius * 2} ${radius * 2}`}
                  >
                    {menuItems.map((item, index) => {
                      const Icon = item.icon;
                      const midDeg = START_ANGLE + slice * index;
                      const { x: iconX, y: iconY } = polarToCartesian(iconRingRadius, midDeg);
                      const ICON_BOX = iconSize * 2;
                      const isDisabled = item.disabled === true;
                      const isActive = activeIndex === index && !isDisabled;

                      return (
                        <g
                          key={item.id}
                          className={isDisabled ? "cursor-default" : "cursor-pointer"}
                          onClick={() => {
                            if (!isDisabled) itemRefs.current[index]?.click();
                          }}
                          onMouseEnter={() => {
                            if (isDisabled) return;
                            setActiveIndex(index);
                            itemRefs.current[index]?.focus();
                          }}
                        >
                          <motion.path
                            d={slicePath(
                              index,
                              menuItems.length,
                              outerRingOuterRadius,
                              outerRingInnerRadius,
                            )}
                            className={cn({
                              "fill-muted": isActive,
                              "fill-popover": !isActive,
                            })}
                            initial={false}
                            transition={wedgeTransition}
                          />
                          <motion.path
                            d={slicePath(
                              index,
                              menuItems.length,
                              wedgeOuterRadius,
                              wedgeInnerRadius,
                            )}
                            className={cn("stroke-border stroke-1", {
                              "fill-muted": isActive,
                              "fill-popover": !isActive,
                            })}
                            initial={false}
                            transition={wedgeTransition}
                          />

                          <foreignObject
                            x={iconX - ICON_BOX / 2}
                            y={iconY - ICON_BOX / 2}
                            width={ICON_BOX}
                            height={ICON_BOX}
                          >
                            <ContextMenu.Item
                              ref={(el) => {
                                itemRefs.current[index] = el as HTMLElement | null;
                              }}
                              disabled={isDisabled}
                              onFocus={() => {
                                if (!isDisabled) setActiveIndex(index);
                              }}
                              onSelect={() => {
                                if (!isDisabled) onSelect?.(item);
                              }}
                              aria-label={item.label}
                              title={item.label}
                              className={cn(
                                "size-full flex items-center justify-center rounded-full outline-none text-muted-foreground",
                                {
                                  "text-foreground": isActive,
                                  "opacity-40": isDisabled,
                                },
                              )}
                            >
                              <Icon style={{ height: iconSize, width: iconSize }} />
                            </ContextMenu.Item>
                          </foreignObject>
                        </g>
                      );
                    })}

                    {/* Hub is deliberately unfilled: the ring is centred on the
                      node it acts upon, so the node must remain visible. */}
                    <circle
                      cx={0}
                      cy={0}
                      r={centerRadius}
                      className="fill-none stroke-1 opacity-50 stroke-border"
                    />
                  </svg>
                </motion.div>
              </div>
            </ContextMenu.Content>
          </ContextMenu.Portal>
        )}
      </AnimatePresence>
    </ContextMenu.Root>
  );
}

export { RadialMenu };
