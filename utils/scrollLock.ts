// Reference-counted body scroll lock manager.
// Prevents nested modals or rapid route transitions from leaving overflow='hidden' stuck on document.body.

const activeScrollLocks = new Set<symbol>();

function applyBodyOverflowState() {
  if (typeof document === 'undefined') return;
  if (activeScrollLocks.size > 0) {
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  }
}

export function acquireBodyScrollLock(): () => void {
  const token = Symbol('scroll_lock');
  activeScrollLocks.add(token);
  applyBodyOverflowState();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeScrollLocks.delete(token);
    applyBodyOverflowState();
  };
}

export function forceResetBodyScrollLock(): void {
  activeScrollLocks.clear();
  if (typeof document !== 'undefined') {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  }
}

export function getActiveScrollLockCount(): number {
  return activeScrollLocks.size;
}
