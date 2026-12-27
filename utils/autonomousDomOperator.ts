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
  formFields: Array<{ label: string; type: string; valuePreview: string; options?: string[] }>;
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
  if (explicit && explicit.trim()) return explicit.trim().replace(/\s+/g, ' ').slice(0, 140);

  if (el.id) {
    const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (labelEl?.textContent?.trim()) {
      return labelEl.textContent.trim().replace(/\s+/g, ' ').slice(0, 120);
    }
  }
  const parentLabel = el.closest('label');
  if (parentLabel?.textContent?.trim()) {
    return parentLabel.textContent.trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  const prevLabel = el.previousElementSibling;
  if (prevLabel && prevLabel.tagName === 'LABEL' && prevLabel.textContent?.trim()) {
    return prevLabel.textContent.trim().replace(/\s+/g, ' ').slice(0, 120);
  }

  const heading = el.querySelector<HTMLElement>('h1, h2, h3, h4');
  if (heading?.innerText?.trim()) {
    return heading.innerText.trim().replace(/\s+/g, ' ').slice(0, 140);
  }

  const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  return text.slice(0, 120);
}

function getWindowScrollMetrics(): { scrollTop: number; maxScrollTop: number; canScroll: boolean } {
  const rootEl = document.scrollingElement || document.documentElement;
  const scrollTop = window.scrollY || rootEl.scrollTop || 0;
  const maxScrollTop = Math.max(0, rootEl.scrollHeight - window.innerHeight);
  const bodyOverflow = window.getComputedStyle(document.body).overflowY;
  const htmlOverflow = window.getComputedStyle(document.documentElement).overflowY;
  const locked = bodyOverflow === 'hidden' || htmlOverflow === 'hidden';
  return {
    scrollTop,
    maxScrollTop,
    canScroll: !locked && maxScrollTop > 40,
  };
}

export function findPrimaryScrollContainer(): HTMLElement | Window {
  // 1. If an interactive modal/dialog is open and scrollable, scroll inside the modal first
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')
  ).filter((el) => {
    if (isInsideVoiceHud(el) || !isElementVisible(el)) return false;
    const st = window.getComputedStyle(el);
    return st.pointerEvents !== 'none';
  });

  for (let i = dialogs.length - 1; i >= 0; i--) {
    const dialog = dialogs[i];
    const scrollables = [dialog, ...Array.from(dialog.querySelectorAll<HTMLElement>('*'))].filter((node) => {
      if (isInsideVoiceHud(node)) return false;
      const st = window.getComputedStyle(node);
      return (st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight - node.clientHeight > 30;
    });
    if (scrollables.length > 0) {
      scrollables.sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight));
      return scrollables[0];
    }
  }

  // 2. Respect explicit primary inner scroll containers (e.g. AI Agent chat feed)
  const explicitPrimaries = Array.from(
    document.querySelectorAll<HTMLElement>('[data-scroll-container="primary"]')
  ).filter((node) => {
    if (isInsideVoiceHud(node) || !isElementVisible(node)) return false;
    const st = window.getComputedStyle(node);
    return (st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight - node.clientHeight > 40;
  });
  if (explicitPrimaries.length > 0) {
    return explicitPrimaries[0];
  }

  // 3. Prefer native window/page scrolling whenever the page itself is scrollable
  //    (prevents inner max-h sub-cards like Markets Watchlist/News from hijacking page scroll)
  const winMetrics = getWindowScrollMetrics();
  if (winMetrics.canScroll) {
    return window;
  }

  // 4. Fallback: if the window itself cannot scroll, pick the largest visible scrollable panel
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
    const winMetrics = getWindowScrollMetrics();
    scrollTop = winMetrics.scrollTop;
    maxScrollTop = winMetrics.maxScrollTop;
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
      const isSelect = el instanceof HTMLSelectElement;
      return {
        label: getElementAccessibleLabel(el) || inp.name || inp.type || 'Field',
        type: isSelect ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : inp.type || 'text',
        valuePreview: String(inp.value || '').slice(0, 40),
        ...(isSelect
          ? {
              options: Array.from(el.options)
                .slice(0, 12)
                .map((o) => o.text.trim() || o.value),
            }
          : {}),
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
  const c = candidateText.toLowerCase().replace(/\s+/g, ' ').trim();
  const q = query.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!c || !q) return 0;
  if (c === q) return 100;
  if (c.startsWith(q)) return 90;
  if (q.length >= 16 && q.startsWith(c)) return 86;
  if (c.includes(q)) return 78;
  if (q.length >= 16 && q.includes(c) && c.length >= 12) return 72;
  const qWords = q.split(/\s+/).filter((w) => w.length > 1);
  if (qWords.length === 0) return 0;
  let hits = 0;
  for (const w of qWords) {
    if (c.includes(w)) hits++;
  }
  if (hits === qWords.length) return 70;
  if (hits > 0) return Math.round((hits / qWords.length) * 58);
  return 0;
}

const SELECT_VALUE_ALIASES: Record<string, string[]> = {
  usd: ['$', 'usd', 'us dollar', 'dollar', 'dollars'],
  inr: ['₹', 'inr', 'rupee', 'rupees', 'rs'],
  eur: ['€', 'eur', 'euro', 'euros'],
  gbp: ['£', 'gbp', 'pound', 'pounds', 'sterling'],
  jpy: ['¥', 'jpy', 'yen'],
  aud: ['a$', 'aud', 'australian dollar'],
  cad: ['c$', 'cad', 'canadian dollar'],
  sgd: ['s$', 'sgd', 'singapore dollar'],
  aed: ['aed', 'dirham', 'dirhams'],
  chf: ['chf', 'franc', 'swiss franc'],
};

function findBestSelectOption(selectEl: HTMLSelectElement, rawVal: string): HTMLOptionElement | undefined {
  const needle = rawVal.toLowerCase().trim();
  const options = Array.from(selectEl.options);
  if (!needle) return undefined;

  // 1. Direct exact or substring match on value or label text
  const direct = options.find(
    (opt) =>
      opt.value.toLowerCase() === needle ||
      opt.text.toLowerCase().trim() === needle ||
      opt.text.toLowerCase().includes(needle) ||
      needle.includes(opt.value.toLowerCase())
  );
  if (direct) return direct;

  // 2. Alias match (e.g., "dollars" -> "USD ($)", "rupees" -> "INR (₹)")
  for (const aliases of Object.values(SELECT_VALUE_ALIASES)) {
    if (aliases.some((alias) => needle === alias || needle.includes(alias))) {
      const matched = options.find((opt) => {
        const valLower = opt.value.toLowerCase();
        const txtLower = opt.text.toLowerCase();
        return aliases.some((alias) => valLower === alias || txtLower.includes(alias));
      });
      if (matched) return matched;
    }
  }
  return undefined;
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

  const scrollWindowNow = () => {
    const rootEl = document.scrollingElement || document.documentElement;
    if (dir === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (dir === 'bottom') {
      window.scrollTo({ top: rootEl.scrollHeight, behavior: 'smooth' });
    } else if (dir === 'left' || dir === 'right') {
      window.scrollBy({ left: dir === 'right' ? deltaPx : -deltaPx, behavior: 'smooth' });
    } else {
      window.scrollBy({ top: dir === 'down' ? deltaPx : -deltaPx, behavior: 'smooth' });
    }
    onSpotlight(`Scrolling ${dir}`, 'scroll', null);
  };

  if (scroller === window) {
    scrollWindowNow();
  } else {
    const el = scroller as HTMLElement;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    const atTop = el.scrollTop <= 4;
    const winMetrics = getWindowScrollMetrics();

    if (
      winMetrics.canScroll &&
      (((dir === 'down' || dir === 'bottom') && atBottom) || ((dir === 'up' || dir === 'top') && atTop))
    ) {
      scrollWindowNow();
    } else {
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
  }

  await new Promise((r) => window.setTimeout(r, 260));
  const summary = inspectVisibleScreen();
  return {
    ok: true,
    detail: `Scrolled ${dir} (${summary.scrollPosition.percentScrolled}% down)`,
    percentScrolled: summary.scrollPosition.percentScrolled,
  };
}

const CLICKABLE_CONTROL_SELECTOR =
  'button, a[href], select, textarea, input:not([type="hidden"]):not([type="file"]), [data-voice-label], [role="tab"], [role="button"], [role="menuitem"], [role="combobox"], [role="switch"], [role="option"], [role="listbox"], [role="checkbox"], [role="radio"], summary, label';

function findBestClickableInRoot(
  root: Document | HTMLElement,
  cleanQuery: string
): { el: HTMLElement | null; label: string; score: number } {
  const elements = Array.from(root.querySelectorAll<HTMLElement>(CLICKABLE_CONTROL_SELECTOR)).filter(
    (el) => isElementVisible(el) && !(el as HTMLButtonElement).disabled
  );

  let bestEl: HTMLElement | null = null;
  let bestLabel = '';
  let bestScore = 0;

  for (const el of elements) {
    const label = getElementAccessibleLabel(el);
    const inp = el as HTMLInputElement;
    const headingText = el.querySelector<HTMLElement>('h1, h2, h3, h4')?.innerText || '';
    const candidateText = [
      el.getAttribute('data-voice-label') || '',
      el.getAttribute('aria-label') || '',
      label,
      headingText,
      el.getAttribute('title') || '',
      el.getAttribute('name') || '',
      inp.placeholder || '',
      el instanceof HTMLSelectElement ? el.options[el.selectedIndex]?.text || '' : '',
    ]
      .filter(Boolean)
      .join(' ');

    let score = Math.max(
      scoreMatch(el.getAttribute('data-voice-label') || '', cleanQuery),
      scoreMatch(label, cleanQuery),
      scoreMatch(headingText, cleanQuery),
      scoreMatch(candidateText, cleanQuery) - 4
    );
    if (score > 0 && isInViewport(el)) score += 6;
    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
      bestLabel = label || inp.placeholder || inp.name || el.tagName.toLowerCase();
    }
  }

  // Fallback: match visible clickable cards/rows/headings (e.g., news headlines or table rows without role="button")
  if (!bestEl || bestScore < 42) {
    const fallbackEls = Array.from(
      root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, tr, article, [class*="cursor-pointer"]')
    ).filter((el) => isElementVisible(el));

    for (const el of fallbackEls) {
      const txt = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 220);
      if (!txt) continue;
      let score = scoreMatch(txt, cleanQuery);
      if (score < 42) continue;
      const target =
        (el.closest('[role="button"], [data-voice-label], a[href], button, tr, article, [class*="cursor-pointer"]') as HTMLElement | null) ||
        el;
      if (!isElementVisible(target)) continue;
      if (isInViewport(target)) score += 6;
      if (score > bestScore) {
        bestScore = score;
        bestEl = target;
        bestLabel = (el.tagName.match(/^H[1-4]$/) ? txt : getElementAccessibleLabel(target)).slice(0, 140);
      }
    }
  }

  return { el: bestEl, label: bestLabel, score: bestScore };
}

export async function clickElementAutonomous(
  query: string,
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void
): Promise<{
  ok: boolean;
  clickedLabel?: string;
  controlType?: string;
  currentValue?: string;
  availableOptions?: Array<{ value: string; label: string }>;
  hint?: string;
  availableControls?: string[];
  availableFields?: string[];
  error?: string;
}> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { ok: false, error: 'Target control label is required.' };

  const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).find(
    (el) => isElementVisible(el)
  );

  let match = activeModal ? findBestClickableInRoot(activeModal, cleanQuery) : { el: null, label: '', score: 0 };
  if (!match.el || match.score < 34) {
    const docMatch = findBestClickableInRoot(document, cleanQuery);
    if (docMatch.score > match.score) {
      match = docMatch;
    }
  }

  const { el: bestEl, label: bestLabel, score: bestScore } = match;

  if (!bestEl || bestScore < 34) {
    const screen = inspectVisibleScreen();
    return {
      ok: false,
      error: `Could not find a visible control matching "${cleanQuery}".`,
      availableControls: screen.clickableControls.slice(0, 14),
      availableFields: screen.formFields.map((f) => f.label).slice(0, 10),
    };
  }

  bestEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  await new Promise((r) => window.setTimeout(r, 140));
  onSpotlight(
    `${bestEl instanceof HTMLSelectElement ? 'Opening' : 'Clicking'} ${bestLabel.slice(0, 32)}`,
    'click',
    bestEl
  );
  await new Promise((r) => window.setTimeout(r, 220));

  bestEl.focus();

  if (bestEl instanceof HTMLSelectElement) {
    try {
      const pickerCapable = bestEl as HTMLSelectElement & { showPicker?: () => void };
      if (typeof pickerCapable.showPicker === 'function') {
        pickerCapable.showPicker();
      } else {
        bestEl.click();
      }
    } catch {
      bestEl.click();
    }
    return {
      ok: true,
      clickedLabel: bestLabel,
      controlType: 'select',
      currentValue: bestEl.value,
      availableOptions: Array.from(bestEl.options)
        .slice(0, 20)
        .map((o) => ({ value: o.value, label: o.text.trim() || o.value })),
      hint: 'Dropdown focused. Call fill_form_field with this label and the desired option value (or update_workspace_settings for global settings) to change selection.',
    };
  }

  bestEl.click();

  if (
    (bestEl instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(bestEl.type)) ||
    bestEl instanceof HTMLTextAreaElement
  ) {
    return {
      ok: true,
      clickedLabel: bestLabel,
      controlType: bestEl.tagName.toLowerCase(),
      hint: 'Input focused. Call fill_form_field to type text into it.',
    };
  }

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

function findBestFieldInRoot(
  root: Document | HTMLElement,
  cleanQuery: string
): { el: HTMLElement | null; label: string; score: number } {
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

  return { el: bestEl, label: bestLabel, score: bestScore };
}

export async function fillFieldAutonomous(
  fieldQuery: string,
  value: string,
  onSpotlight: (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => void,
  submit = false
): Promise<{
  ok: boolean;
  fieldLabel?: string;
  value?: string;
  selectedText?: string;
  availableOptions?: string[];
  error?: string;
}> {
  const cleanQuery = String(fieldQuery || '').trim();
  const nextVal = String(value ?? '');
  if (!cleanQuery) return { ok: false, error: 'Field name or placeholder is required.' };

  const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')).find(
    (el) => isElementVisible(el)
  );

  let match = activeModal ? findBestFieldInRoot(activeModal, cleanQuery) : { el: null, label: '', score: 0 };
  if (!match.el || match.score < 30) {
    const docMatch = findBestFieldInRoot(document, cleanQuery);
    if (docMatch.score > match.score) {
      match = docMatch;
    }
  }

  const { el: bestEl, label: bestLabel, score: bestScore } = match;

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
    const option = findBestSelectOption(bestEl, nextVal);
    if (!option) {
      return {
        ok: false,
        fieldLabel: bestLabel,
        error: `No option matching "${nextVal}" in "${bestLabel}".`,
        availableOptions: Array.from(bestEl.options)
          .slice(0, 20)
          .map((o) => `${o.text.trim()} [${o.value}]`),
      };
    }
    setNativeInputValue(bestEl, option.value);
    return { ok: true, fieldLabel: bestLabel, value: option.value, selectedText: option.text.trim() };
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
