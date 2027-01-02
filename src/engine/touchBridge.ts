export function attachSvgTouchBridge(svgEl: SVGSVGElement | null): () => void {
  if (!svgEl) return () => {};

  let activeTouchId: number | null = null;

  const dispatchMouseFromTouch = (
    type: 'mousedown' | 'mousemove' | 'mouseup',
    touch: Touch,
    targetEl: EventTarget | null,
  ) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: touch.clientX,
      clientY: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY,
      button: 0,
      buttons: type === 'mouseup' ? 0 : 1,
    });
    (targetEl || svgEl).dispatchEvent(event);
  };

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    if (svgEl.dataset.zoomed === '1') return;
    const touch = e.touches[0];
    const target = touch.target as Element | null;
    const rectGroup = target?.closest?.('[data-rect-id]') ?? null;
    if (!rectGroup) return;
    activeTouchId = touch.identifier;
    e.preventDefault();
    dispatchMouseFromTouch('mousedown', touch, rectGroup);
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === activeTouchId) {
        e.preventDefault();
        dispatchMouseFromTouch('mousemove', e.touches[i], svgEl);
        return;
      }
    }
  };

  const finishTouch = (e: TouchEvent) => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeTouchId) {
        dispatchMouseFromTouch('mouseup', e.changedTouches[i], svgEl);
        activeTouchId = null;
        return;
      }
    }
  };

  svgEl.addEventListener('touchstart', handleTouchStart, { passive: false });
  document.addEventListener('touchmove', handleTouchMove, { passive: false });
  document.addEventListener('touchend', finishTouch, { passive: true });
  document.addEventListener('touchcancel', finishTouch, { passive: true });

  return () => {
    svgEl.removeEventListener('touchstart', handleTouchStart);
    document.removeEventListener('touchmove', handleTouchMove);
    document.removeEventListener('touchend', finishTouch);
    document.removeEventListener('touchcancel', finishTouch);
  };
}
