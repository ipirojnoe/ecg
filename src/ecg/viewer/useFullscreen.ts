import { useEffect, useState } from 'react';

/** Full screen of one element. `toggle` is null where the browser cannot do it (Safari on iPhone). */
export function useFullscreen(element: HTMLElement | null): { active: boolean; toggle: (() => void) | null } {
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!element) return;
    const update = () => setActive(document.fullscreenElement === element);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, [element]);

  if (!element || !document.fullscreenEnabled) return { active, toggle: null };
  const toggle = () => {
    // A refusal changes nothing on the screen: the button keeps its state.
    (active ? document.exitFullscreen() : element.requestFullscreen()).catch(() => undefined);
  };
  return { active, toggle };
}
