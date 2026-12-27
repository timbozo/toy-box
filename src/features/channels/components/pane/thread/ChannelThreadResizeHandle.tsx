import { useLayoutEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { RESIZE_HANDLE_RULE } from "@/shared/ui/resizable";
import { cn } from "@/shared/utils";

const MIN_THREAD_WIDTH = 352;

export function ChannelThreadResizeHandle({
  className,
  onResize,
}: {
  className: string;
  onResize: (width: number) => void;
}) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const [bounds, setBounds] = useState<{ width: number; max: number }>();

  useLayoutEffect(() => {
    const pane = handle.current?.parentElement;
    if (!pane) return;
    const measure = () => {
      const max = Number.parseFloat(getComputedStyle(pane).maxWidth);
      if (Number.isFinite(max)) setBounds({ width: pane.offsetWidth, max: Math.round(max) });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    if (pane.parentElement) observer.observe(pane.parentElement);
    measure();
    return () => observer.disconnect();
  }, []);

  function resize(width: number) {
    if (bounds) onResize(Math.min(bounds.max, Math.max(MIN_THREAD_WIDTH, Math.round(width))));
  }

  return (
    <div
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-label="Resize thread pane"
      aria-orientation="vertical"
      aria-valuemin={MIN_THREAD_WIDTH}
      aria-valuemax={bounds?.max}
      aria-valuenow={bounds?.width}
      onPointerDown={(event) => {
        const pane = event.currentTarget.parentElement;
        if (event.button !== 0 || !event.isPrimary || !pane) return;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, x: event.clientX, width: pane.offsetWidth };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.pointerId === event.pointerId) resize(start.width + start.x - event.clientX);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        const pane = event.currentTarget.parentElement;
        if (!bounds || !pane) return;
        const next =
          event.key === "ArrowLeft"
            ? pane.offsetWidth + 16
            : event.key === "ArrowRight"
              ? pane.offsetWidth - 16
              : event.key === "Home"
                ? MIN_THREAD_WIDTH
                : event.key === "End"
                  ? bounds.max
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        resize(next);
      }}
      className={cn(
        RESIZE_HANDLE_RULE,
        "absolute inset-y-0 -left-px z-10 hidden cursor-col-resize touch-none select-none items-center justify-center after:w-3 hover:bg-[image:var(--resize-accent-y)] active:bg-[image:var(--resize-accent-y)]",
        className,
      )}
    >
      <div className="pointer-events-none z-10 flex h-5 w-3 items-center justify-center rounded-sm border bg-background">
        <GripVertical className="size-3 shrink-0 text-muted-foreground" />
      </div>
    </div>
  );
}
