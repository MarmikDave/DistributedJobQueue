import { useState, useMemo, type UIEvent } from 'react';

export function useVirtualScroll<T>({
  items,
  rowHeight = 52,
  containerHeight = 400,
  overscan = 5,
}: {
  items: T[];
  rowHeight?: number;
  containerHeight?: number;
  overscan?: number;
}) {
  const [scrollTop, setScrollTop] = useState(0);

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  };

  const { visibleItems, startIndex } = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
    const end = Math.min(
      items.length - 1,
      Math.floor((scrollTop + containerHeight) / rowHeight) + overscan
    );

    const sliced = items.slice(start, end + 1).map((item, index) => ({
      item,
      index: start + index,
    }));

    return { visibleItems: sliced, startIndex: start };
  }, [items, rowHeight, scrollTop, containerHeight, overscan]);

  const topSpacerHeight = startIndex * rowHeight;
  const bottomSpacerHeight = Math.max(
    0,
    (items.length - visibleItems.length - startIndex) * rowHeight
  );

  return {
    handleScroll,
    visibleItems,
    topSpacerHeight,
    bottomSpacerHeight,
  };
}
