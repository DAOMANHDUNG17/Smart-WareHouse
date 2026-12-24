import { useEffect, useRef } from 'react';
import type { WarehouseScene } from '../lib/warehouse-scene';

/**
 * Brings the login picture to life: the warehouse turns with the pointer and the forklift works.
 * Purely decorative. Touch screens, small screens, reduced motion and machines without a GPU keep the still image.
 */
export function LoginScene3D() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const allowed = window.matchMedia('(min-width: 901px) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let scene: WarehouseScene | undefined, canvas: HTMLCanvasElement | undefined, attempt = 0;

    function close() {
      attempt++;
      scene?.dispose();
      canvas?.remove();
      element!.classList.remove('is-live');
      scene = canvas = undefined;
    }
    async function open() {
      close();
      if (!allowed.matches) return;
      const current = attempt;
      const surface = document.createElement('canvas');
      try {
        const { createWarehouseScene } = await import('../lib/warehouse-scene');
        if (current !== attempt) return;
        element!.append(surface);
        const created = await createWarehouseScene(surface);
        if (current !== attempt) { created.dispose(); surface.remove(); return; }
        scene = created; canvas = surface;
        // The GPU can be taken away at any time; fall back to the still image underneath.
        surface.addEventListener('webglcontextlost', close, { once: true });
        element!.classList.add('is-live');
        if (!document.hidden) scene.start();
      } catch { surface.remove(); }
    }

    const look = (event: PointerEvent) => scene?.look(event.clientX / window.innerWidth * 2 - 1, event.clientY / window.innerHeight * 2 - 1);
    const rest = () => scene?.look(0, 0);
    const visibility = () => { if (document.hidden) scene?.stop(); else scene?.start(); };
    const change = () => { void open(); };
    const observer = new ResizeObserver(() => scene?.resize());
    observer.observe(element);
    window.addEventListener('pointermove', look, { passive: true });
    document.documentElement.addEventListener('pointerleave', rest);
    document.addEventListener('visibilitychange', visibility);
    allowed.addEventListener('change', change);
    void open();
    return () => {
      close();
      observer.disconnect();
      window.removeEventListener('pointermove', look);
      document.documentElement.removeEventListener('pointerleave', rest);
      document.removeEventListener('visibilitychange', visibility);
      allowed.removeEventListener('change', change);
    };
  }, []);
  return <div ref={host} className="login-canvas" aria-hidden="true" />;
}
