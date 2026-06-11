import { useEffect, useRef } from 'react';

interface UseDragResizeOptions {
  isDragging: boolean;
  setIsDragging: (value: boolean) => void;
  setHeight: (value: number) => void;
  setWidth?: (value: number) => void;
  direction?: 'vertical' | 'horizontal';
  minHeight?: number;
  maxHeightOffset?: number;
  minWidth?: number;
  maxWidthPercent?: number;
  /** Called with the last dragged value when the drag is released. */
  onDragEnd?: (value: number) => void;
}

export function useDragResize({
  isDragging,
  setIsDragging,
  setHeight,
  setWidth,
  direction = 'vertical',
  minHeight = 200,
  maxHeightOffset = 150,
  minWidth = 280,
  maxWidthPercent = 0.6,
  onDragEnd,
}: UseDragResizeOptions) {
  const lastValueRef = useRef<number | null>(null);
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;

  useEffect(() => {
    if (!isDragging) return;
    lastValueRef.current = null;

    const handleMouseMove = (e: MouseEvent) => {
      if (direction === 'horizontal' && setWidth) {
        const newWidth = window.innerWidth - e.clientX;
        const clamped = Math.max(
          minWidth,
          Math.min(newWidth, window.innerWidth * maxWidthPercent),
        );
        lastValueRef.current = clamped;
        setWidth(clamped);
      } else {
        const newHeight = window.innerHeight - e.clientY;
        const clamped = Math.max(
          minHeight,
          Math.min(newHeight, window.innerHeight - maxHeightOffset),
        );
        lastValueRef.current = clamped;
        setHeight(clamped);
      }
    };

    const endDrag = () => {
      setIsDragging(false);
      if (lastValueRef.current !== null) {
        onDragEndRef.current?.(lastValueRef.current);
      }
    };
    const handleMouseUp = () => endDrag();

    const handleTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      handleMouseMove({ clientX: t.clientX, clientY: t.clientY } as MouseEvent);
    };
    const handleTouchEnd = () => endDrag();

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
  }, [
    isDragging,
    setIsDragging,
    setHeight,
    setWidth,
    direction,
    minHeight,
    maxHeightOffset,
    minWidth,
    maxWidthPercent,
  ]);
}
