export interface SpotlightPayload {
  id: number;
  label: string;
  actionType: 'scroll' | 'click' | 'type' | 'navigate' | 'export' | 'inspect' | 'confirm';
  rect: { top: number; left: number; width: number; height: number } | null;
  element?: HTMLElement | null;
}

export interface ScreenInspectionSummary {
  urlPath: string;
  scrollPosition: {
    scrollTop: number;
    maxScrollTop: number;
    percentScrolled: number;
    containerTag: string;
  };
  hasOpenModal: boolean;
  headings: string[];
  clickableControls: string[];
  formFields: Array<{ label: string; type: string; valuePreview: string }>;
  visibleExportTargets: string[];
}

function isInsideVoiceHud(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest('[data-voice-hud="true"]'));
}

function isElementVisible(el: HTMLElement): boolean {
  if (isInsideVoiceHud(el)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 4 && rect.height > 4;
}

function isInViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.bottom > -40 && rect.top < window.innerHeight + 40 && rect.right > -40 && rect.left < window.innerWidth + 40;
}

function getElementAccessibleLabel(el: HTMLElement): string {
  const explicit =
    el.getAttribute('data-voice-label') ||
    el.getAttribute('aria-label') ||
    el.getAttribute('title') ||
    el.getAttribute('placeholder');
  if (explicit && explicit.trim()) return explicit.trim().replace(/\s+/g, ' ').slice(0, 80);

  if (el.id) {
    const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (labelEl?.textContent?.trim()) {
      return labelEl.textContent.trim().replace(/\s+/g, ' ').slice(0, 80);
    }
  }
  const parentLabel = el.closest('label');
  if (parentLabel?.textContent?.trim()) {
    return parentLabel.textContent.trim().replace(/\s+/g, ' ').slice(0, 80);
  }
  const prevLabel = el.previousElementSibling;
  if (prevLabel && prevLabel.tagName === 'LABEL' && prevLabel.textContent?.trim()) {
    return prevLabel.textContent.trim().replace(/\s+/g, ' ').slice(0, 80);
  }

  const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  return text.slice(0, 80);
}

export function findPrimaryScrollContainer(): HTMLElement | Window {
  // 1. If a modal/dialog is open and scrollable, scroll inside the modal first
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], .fixed.inset-0')
  ).filter((el) => !isInsideVoiceHud(el) && isElementVisible(el));

  for (let i = dialogs.length - 1; i >= 0; i--) {
    const dialog = dialogs[i];
    const scrollables = [dialog, ...Array.from(dialog.querySelectorAll<HTMLElement>('*'))].filter((node) => {
      if (isInsideVoiceHud(node)) return false;
      const st = window.getComputedStyle(node);
      return (st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight - node.clientHeight > 40;
    });
    if (scrollables.length > 0) {
      scrollables.sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight));
      return scrollables[0];
    }
  }

  // 2. Check primary workspace scrollable containers (main, chat scroll feed, inner panels)
  const candidates = Array.from(document.querySelectorAll<HTMLElement>('main, [data-scroll-container], div, section'))
    .filter((node) => {
      if (isInsideVoiceHud(node)) return false;
      const rect = node.getBoundingClientRect();
      if (rect.width < 260 || rect.height < 220) return false;
      const st = window.getComputedStyle(node);
      return (st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight - node.clientHeight > 60;
    })
    .sort((a, b) => {
      const aArea = a.clientWidth * a.clientHeight;
      const bArea = b.clientWidth * b.clientHeight;
      return bArea - aArea;
    });

  if (candidates.length > 0) {
    return candidates[0];
  }

  return window;
}

export function inspectVisibleScreen(): ScreenInspectionSummary {
  const scroller = findPrimaryScrollContainer();
  let scrollTop = 0;
  let maxScrollTop = 0;
  let containerTag = 'window';

  if (scroller === window) {
    scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    maxScrollTop = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  } else {
    const el = scroller as HTMLElement;
    scrollTop = el.scrollTop;
    maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    containerTag = el.tagName.toLowerCase();
  }

  const hasOpenModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).some(
    (el) => isElementVisible(el)
  );

  const headings = Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3, h4'))
    .filter((el) => isElementVisible(el))
    .map((el) => (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70))
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 18);

  const clickableControls = Array.from(
    document.querySelectorAll<HTMLElement>('button, a[href], [role="tab"], [role="button"], summary')
  )
    .filter((el) => isElementVisible(el) && isInViewport(el) && !(el as HTMLButtonElement).disabled)
    .map((el) => getElementAccessibleLabel(el))
    .filter((label) => label.length >= 2)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 36);

  const formFields = Array.from(document.querySelectorAll<HTMLElement>('input, textarea, select'))
    .filter((el) => {
      const inp = el as HTMLInputElement;
      return isElementVisible(el) && inp.type !== 'hidden' && inp.type !== 'file' && !inp.disabled;
    })
    .map((el) => {
      const inp = el as HTMLInputElement;
      return {
        label: getElementAccessibleLabel(el) || inp.name || inp.type || 'Field',
        type: el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : inp.type || 'text',
        valuePreview: String(inp.value || '').slice(0, 40),
      };
    })
    .slice(0, 18);

  const visibleExportTargets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-export-kind], [data-chart-card], svg.recharts-surface')
  )
    .filter((el) => isElementVisible(el))
    .map((el) => el.getAttribute('data-export-title') || el.getAttribute('data-export-kind') || 'Chart Visual')
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 10);

  return {
    urlPath: window.location.pathname,
    scrollPosition: {
      scrollTop: Math.round(scrollTop),
      maxScrollTop: Math.round(maxScrollTop),
      percentScrolled: maxScrollTop > 0 ? Math.round((scrollTop / maxScrollTop) * 100) : 0,
      containerTag,
    },
    hasOpenModal,
    headings,
    clickableControls,
    formFields,
    visibleExportTargets,
  };
}

function scoreMatch(candidateText: string, query: string): number {
  const c = candidateText.toLowerCase().trim();
  const q = query.toLowerCase().trim();
  if (!c || !q) return 0;
  if (c === q) return 100;
  if (c.startsWith(q)) return 88;
  if (c.includes(q)) return 75;
  const qWords = q.split(/\s+/).filter((w) => w.length > 1);
  if (qWords.length === 0) return 0;
  let hits = 0;
  for (const w of qWords) {
    if (c.includes(w)) hits++;
  }
  if (hits === qWords.length) return 68;
  if (hits > 0) return Math.round((hits / qWords.length) * 52);
  return 0;
}

export async function scrollScreenAutonomous(
  opts: {
    direction?: 'down' | 'up' | 'top' | 'bottom' | 'left' | 'right';
    amount?: 'small' | 'medium' | 'large' | 'page';
    pixels?: number;
    targetText?: string;
  },
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void
): Promise<{ ok: boolean; detail: string; percentScrolled: number }> {
  // Target section/heading scroll
  if (opts.targetText && opts.targetText.trim()) {
    const query = opts.targetText.trim();
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, section, article, [data-voice-section], button, label, th')
    ).filter((el) => isElementVisible(el));

    let bestEl: HTMLElement | null = null;
    let bestScore = 0;
    for (const el of candidates) {
      const text = (el.getAttribute('data-voice-section') || el.innerText || el.textContent || '')
        .trim()
        .slice(0, 140);
      const s = scoreMatch(text, query);
      if (s > bestScore) {
        bestScore = s;
        bestEl = el;
      }
    }

    if (bestEl && bestScore >= 40) {
      bestEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      const highlightEl = (bestEl.closest('section, article, .rounded-2xl, .rounded-3xl') as HTMLElement) || bestEl;
      await new Promise((r) => window.setTimeout(r, 260));
      onSpotlight(`Scrolled to ${query.slice(0, 32)}`, 'scroll', highlightEl);
      const summary = inspectVisibleScreen();
      return {
        ok: true,
        detail: `Scrolled directly to "${query}"`,
        percentScrolled: summary.scrollPosition.percentScrolled,
      };
    }
  }

  const scroller = findPrimaryScrollContainer();
  const dir = opts.direction || 'down';
  const viewportStep =
    scroller === window ? window.innerHeight : (scroller as HTMLElement).clientHeight || window.innerHeight;
  const mult =
    opts.amount === 'small' ? 0.35 : opts.amount === 'large' ? 0.92 : opts.amount === 'page' ? 0.85 : 0.62;
  const deltaPx = typeof opts.pixels === 'number' && Number.isFinite(opts.pixels)
    ? Math.max(80, Math.min(3000, Math.abs(opts.pixels)))
    : Math.round(viewportStep * mult);

  if (scroller === window) {
    if (dir === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (dir === 'bottom') {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    } else if (dir === 'left' || dir === 'right') {
      window.scrollBy({ left: dir === 'right' ? deltaPx : -deltaPx, behavior: 'smooth' });
    } else {
      window.scrollBy({ top: dir === 'down' ? deltaPx : -deltaPx, behavior: 'smooth' });
    }
    onSpotlight(`Scrolling ${dir}`, 'scroll', null);
  } else {
    const el = scroller as HTMLElement;
    if (dir === 'top') {
      el.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (dir === 'bottom') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else if (dir === 'left' || dir === 'right') {
      el.scrollBy({ left: dir === 'right' ? deltaPx : -deltaPx, behavior: 'smooth' });
    } else {
      el.scrollBy({ top: dir === 'down' ? deltaPx : -deltaPx, behavior: 'smooth' });
    }
    onSpotlight(`Scrolling ${dir}`, 'scroll', el);
  }

  await new Promise((r) => window.setTimeout(r, 260));
  const summary = inspectVisibleScreen();
  return {
    ok: true,
    detail: `Scrolled ${dir} (${summary.scrollPosition.percentScrolled}% down)`,
    percentScrolled: summary.scrollPosition.percentScrolled,
  };
}

export async function clickElementAutonomous(
  query: string,
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void
): Promise<{ ok: boolean; clickedLabel?: string; error?: string }> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { ok: false, error: 'Target control label is required.' };

  const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).find(
    (el) => isElementVisible(el)
  );
  const root: Document | HTMLElement = activeModal || document;

  const elements = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, a[href], [role="tab"], [role="button"], [role="menuitem"], summary, label, input[type="checkbox"], input[type="radio"]'
    )
  ).filter((el) => isElementVisible(el) && !(el as HTMLButtonElement).disabled);

  let bestEl: HTMLElement | null = null;
  let bestLabel = '';
  let bestScore = 0;

  for (const el of elements) {
    const label = getElementAccessibleLabel(el);
    let score = scoreMatch(label, cleanQuery);
    if (score > 0 && isInViewport(el)) score += 6;
    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
      bestLabel = label;
    }
  }

  if (!bestEl || bestScore < 34) {
    return {
      ok: false,
      error: `Could not find a visible control matching "${cleanQuery}". Call inspect_screen to see exact visible buttons.`,
    };
  }

  bestEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  await new Promise((r) => window.setTimeout(r, 140));
  onSpotlight(`Clicking ${bestLabel.slice(0, 32)}`, 'click', bestEl);
  await new Promise((r) => window.setTimeout(r, 240));

  bestEl.focus();
  bestEl.click();
  return { ok: true, clickedLabel: bestLabel };
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, val: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(el, val);
  } else {
    el.value = val;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export async function fillFieldAutonomous(
  fieldQuery: string,
  value: string,
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void,
  submit = false
): Promise<{ ok: boolean; fieldLabel?: string; value?: string; error?: string }> {
  const cleanQuery = String(fieldQuery || '').trim();
  const nextVal = String(value ?? '');
  if (!cleanQuery) return { ok: false, error: 'Field name or placeholder is required.' };

  const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).find(
    (el) => isElementVisible(el)
  );
  const root: Document | HTMLElement = activeModal || document;

  const fields = Array.from(root.querySelectorAll<HTMLElement>('input, textarea, select')).filter((el) => {
    const inp = el as HTMLInputElement;
    return isElementVisible(el) && inp.type !== 'hidden' && inp.type !== 'file' && !inp.disabled;
  });

  let bestEl: HTMLElement | null = null;
  let bestLabel = '';
  let bestScore = 0;

  for (const el of fields) {
    const inp = el as HTMLInputElement;
    const candidateText = [
      getElementAccessibleLabel(el),
      inp.placeholder || '',
      inp.name || '',
      inp.id || '',
      inp.type || '',
    ]
      .filter(Boolean)
      .join(' ');
    const score = scoreMatch(candidateText, cleanQuery);
    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
      bestLabel = getElementAccessibleLabel(el) || inp.placeholder || inp.name || 'Input';
    }
  }

  if (!bestEl || bestScore < 30) {
    return {
      ok: false,
      error: `Could not find a form input matching "${cleanQuery}". Call inspect_screen to see available fields.`,
    };
  }

  bestEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  await new Promise((r) => window.setTimeout(r, 120));
  onSpotlight(`Filling ${bestLabel.slice(0, 26)}`, 'type', bestEl);
  bestEl.focus();

  if (bestEl instanceof HTMLSelectElement) {
    const option = Array.from(bestEl.options).find(
      (opt) =>
        opt.value.toLowerCase() === nextVal.toLowerCase() ||
        opt.text.toLowerCase().includes(nextVal.toLowerCase())
    );
    if (option) {
      setNativeInputValue(bestEl, option.value);
    }
  } else if (bestEl instanceof HTMLInputElement || bestEl instanceof HTMLTextAreaElement) {
    const isTextLike = !['number', 'date', 'email', 'color'].includes(bestEl.type);
    if (isTextLike && nextVal.length <= 42) {
      // Smooth visible typing cadence so user sees Voice Mode typing live
      const step = Math.max(1, Math.ceil(nextVal.length / 8));
      for (let i = step; i <= nextVal.length; i += step) {
        setNativeInputValue(bestEl, nextVal.slice(0, i));
        await new Promise((r) => window.setTimeout(r, 28));
      }
      setNativeInputValue(bestEl, nextVal);
    } else {
      setNativeInputValue(bestEl, nextVal);
    }

    if (submit) {
      await new Promise((r) => window.setTimeout(r, 120));
      const form = bestEl.closest('form');
      if (form) {
        form.requestSubmit();
      } else {
        bestEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      }
    }
  }

  return { ok: true, fieldLabel: bestLabel, value: nextVal };
}

export async function closeActiveModalAutonomous(
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void
): Promise<{ ok: boolean; detail: string }> {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).filter(
    (el) => isElementVisible(el)
  );
  const topDialog = dialogs[dialogs.length - 1];
  if (topDialog) {
    const closeBtn = Array.from(topDialog.querySelectorAll<HTMLElement>('button')).find((b) => {
      const lbl = getElementAccessibleLabel(b).toLowerCase();
      return lbl.includes('close') || lbl.includes('dismiss') || lbl === 'x' || lbl === 'cancel';
    });
    if (closeBtn) {
      onSpotlight('Closing Modal', 'click', closeBtn);
      await new Promise((r) => window.setTimeout(r, 180));
      closeBtn.click();
      return { ok: true, detail: 'Closed active dialog.' };
    }
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  onSpotlight('Dismissed Popup', 'click', null);
  return { ok: true, detail: 'Sent Escape to dismiss active overlay.' };
}
