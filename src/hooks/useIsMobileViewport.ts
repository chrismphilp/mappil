import { useState, useEffect } from 'react';

const compactQuery = '(max-width: 639px), (max-height: 500px)';

export function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(compactQuery).matches || window.matchMedia('(pointer: coarse)').matches;
  });

  const [isCoarsePointer, setIsCoarsePointer] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const sizeMediaQuery = window.matchMedia(compactQuery);
    const pointerMediaQuery = window.matchMedia('(pointer: coarse)');

    const handleSizeChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches || pointerMediaQuery.matches);
    };

    const handlePointerChange = (e: MediaQueryListEvent) => {
      setIsMobile(sizeMediaQuery.matches || e.matches);
      setIsCoarsePointer(e.matches);
    };

    // Modern browsers support addEventListener on MediaQueryList
    if (sizeMediaQuery.addEventListener) {
      sizeMediaQuery.addEventListener('change', handleSizeChange);
      pointerMediaQuery.addEventListener('change', handlePointerChange);
    } else {
      // Fallback for older browsers
      sizeMediaQuery.addListener(handleSizeChange);
      pointerMediaQuery.addListener(handlePointerChange);
    }

    return () => {
      if (sizeMediaQuery.removeEventListener) {
        sizeMediaQuery.removeEventListener('change', handleSizeChange);
        pointerMediaQuery.removeEventListener('change', handlePointerChange);
      } else {
        sizeMediaQuery.removeListener(handleSizeChange);
        pointerMediaQuery.removeListener(handlePointerChange);
      }
    };
  }, []);

  return { isMobile, isCoarsePointer };
}
