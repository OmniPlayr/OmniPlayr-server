import { useCallback, useRef, type TouchEvent } from 'react';

export function useSheetDrag(onDismiss: () => void) {
    const sheet = useRef<HTMLElement | null>(null);
    const start = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);

    const reset = useCallback(() => {
        start.current = null;
        sheet.current?.removeAttribute('data-sheet-dragging');
        sheet.current?.style.removeProperty('--sheet-drag-y');
    }, []);

    function onTouchStart(event: TouchEvent<HTMLElement>) {
        reset();
        if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
        if (event.target.closest('a, input, textarea, select, [role="slider"]')) return;
        for (let element: Element | null = event.target; element && element !== event.currentTarget; element = element.parentElement) {
            if (element.scrollTop > 1) return;
        }
        const touch = event.touches[0];
        start.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, dragging: false };
    }

    function onTouchMove(event: TouchEvent<HTMLElement>) {
        const gesture = start.current;
        if (!gesture || event.touches.length !== 1) return;
        const touch = event.touches[0];
        if (touch.identifier !== gesture.id) return;
        const offset = touch.clientY - gesture.y;
        if (!gesture.dragging) {
            if (Math.max(Math.abs(offset), Math.abs(touch.clientX - gesture.x)) < 8) return;
            if (offset <= Math.abs(touch.clientX - gesture.x)) {
                reset();
                return;
            }
            gesture.dragging = true;
        }
        sheet.current?.setAttribute('data-sheet-dragging', '');
        sheet.current?.style.setProperty('--sheet-drag-y', `${Math.max(0, offset)}px`);
    }

    function onTouchEnd(event: TouchEvent<HTMLElement>) {
        const gesture = start.current;
        const touch = gesture && Array.from(event.changedTouches).find(item => item.identifier === gesture.id);
        if (!gesture?.dragging || !touch || touch.clientY - gesture.y < 65) {
            reset();
            return;
        }
        start.current = null;
        sheet.current?.removeAttribute('data-sheet-dragging');
        onDismiss();
    }

    return { sheet, reset, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: reset } };
}
