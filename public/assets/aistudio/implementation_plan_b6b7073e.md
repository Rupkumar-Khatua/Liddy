# Liddy Finance: Autonomous Voice Sphere, Radial Theme Transition, Fullscreen Stability & Streamlined USD Pricing

Upgrade the workspace experience across four focused areas: orchestrate a clean CSS-animated floating Voice orb directly inside Voice Context (removing the top header Voice launcher while restoring the 3D kinetic sphere and frosted glass bottom dock), introduce a circular radial reveal wipe for Light and Dark mode switching, eliminate the runtime errors triggered when opening AI Agent or Vision Studio in fullscreen/new browser tabs, and simplify Pricing to four crisp USD plan cards plus one concise highlights line with zero local currency conversion clutter.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core UX and layout choices have been confirmed from your answers and will govern this implementation:
>
> - **Voice Mode Entry**: Removed from the workspace top header navigation; users launch Voice Mode from inside **AI Agent** and control active sessions via the **Floating Orb Dock** when navigating across tabs.
> - **Inside Voice Interface**: **3D kinetic sphere with glass bottom dock** — restoring the atmospheric Three.js particle/kinetic sphere centerpiece paired with a translucent frosted glass bottom control dock and full autonomous dictation across every workspace tool and window.
> - **Theme Transition**: **Circular radial reveal wipe from the theme button** — expanding outward smoothly from the exact coordinates of the clicked Light/Dark toggle button.
> - **USD Pricing Layout**: **Four clean USD cards plus one short highlights line** — zero INR/Rupee conversions, zero live FX estimation rows, and no comparison table sprawl.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Autonomous Voice Context & Floating Orb Dock**: Centralizes the compact floating orb dock directly inside the global Voice Provider so any workspace tab shows a minimal, distraction-free orb that smoothly morphs via pure CSS animations between **White** (idle/listening) and **Blue** (active/thinking/speaking) with zero status text and zero stop button (closing cleanly on spoken exit commands). Inside full-screen Voice Mode, restores the rich **3D kinetic sphere with frosted glass bottom dock** while executing autonomous voice commands to open/close any window, scan receipts, add transactions, create invoices, query portfolios, or launch AI Agent/Vision Studio workflows.
  2. **Circular Radial Theme Reveal**: Replaces abrupt or uneven theme class toggling with an expanding circular View Transition wipe originating directly from the clicked theme button in the header, top bar, or settings modal.
  3. **Fullscreen & New-Tab Button Resilience**: Eliminates unhandled runtime crashes and error boundary fallbacks (`"View hit a temporary issue"`) when pressing **AI Agent** or **Vision Studio** in standalone fullscreen mode or fresh browser tabs.
  4. **Clutter-Free USD Pricing**: Removes all INR/Rupee currency banners, local conversion estimates, FX refresh controls, and dense feature comparison grids in favor of four scannable USD plan cards plus a single-line value summary.
- **Target Audience & Context**: Founders, finance leads, and individual operators opening workspace views directly in full-screen browser tabs, dictating hands-free financial tasks while browsing dashboards, switching lighting ergonomics, and evaluating straightforward USD tiers.
- **Key Value**: Effortless hands-free workspace orchestration without visual noise, silky full-viewport theme switching, rock-solid navigation into flagship creative/AI views, and immediate pricing clarity.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Entering & Using Voice Mode**:
   - The workspace top navigation bar no longer shows a Voice pill or button; instead, users trigger **Voice Mode** directly inside the **AI Agent** header or composer dock (or via direct route).
   - **Full-Screen Voice View**: Presents the interactive **3D kinetic sphere** floating over a clean ambient canvas with a **frosted glass bottom dock** containing essential controls (microphone mute/unmute, minimize to floating orb, and direct close) cleanly grounded below the sphere.
   - **Autonomous Cross-Tab Control & Floating Orb Dock**: When the user asks Liddy to open another window (e.g., *"Open Expenses and add $42 for software"* or *"Show me AI Agent and draft a report"* or *"Open Vision Studio and build a 6-slide deck"*), the interface automatically switches to that tab, collapses Voice Mode into the compact **Floating Orb Dock** in the corner, performs the task, and lets the orb's CSS animation shift between calm **White** (idle/ready) and radiant **Blue** (processing/speaking) — with **no status label text** and **no stop button**. Saying *"Stop"*, *"Exit voice"*, or *"Close"* terminates and dismisses the session automatically.

2. **Switching Light / Dark Theme**:
   - Clicking the theme toggle button in the workspace header, landing top bar, or settings panel captures the button's screen center (`x`, `y`) and computes the exact corner-to-corner radius needed to cover the viewport.
   - Using synchronized View Transitions, the new theme sweeps smoothly across the entire screen inside an expanding circle from the button, preventing mismatched card-by-card color delays, with an instant CSS fade fallback if reduced motion is active or View Transitions are unavailable.

3. **Opening AI Agent & Vision Studio in Fullscreen / New Tab**:
   - Opening the app directly in a standalone browser tab and pressing **AI Agent** or **Vision Studio** from Landing, Overview, Dashboard cards, or the Top Window Navigation loads cleanly into the workspace view with intact scrollbars, responsive canvas sizing, sanitized local storage hydration, and graceful media/fullscreen permission handling.

4. **Reviewing Pricing Tiers**:
   - Displays a crisp single-line highlight summary (perpetual free starter workspace + 5 complimentary AI & Studio runs, zero ads on paid plans, instant USD PayPal activation) above four balanced cards:
     - **Monthly — $15 / mo** (*Flexible monthly access, ad-free, unlimited AI & Studio*)
     - **Quarterly — $39 / 3 mos** (*Save 13% vs monthly billing*)
     - **Yearly Flagship — $119 / yr** (*Most Popular · Save 34% — $9.92/mo effective*)
     - **Enterprise Lifetime — $999 once** (*Pay once, own unlimited access & team Priority SLA forever*)

### Visual Identity & Theme

- **Aesthetic Direction**: Refined Swiss financial workspace paired with high-craft spatial depth in Voice Mode — calm neutral surfaces (`60%`), crisp structural cards with 1px hairline borders (`30%`), and deliberate electric blue/indigo action accents (`10%`).
- **Color Tokens & Optical Balance**: Preserves existing dark slate (`#0A0B0E` / `#13141A`) and daylight ivory/white (`#F8FAFC` / `#FFFFFF`) tokens, strictly eliminating uncoordinated flash transitions between surfaces during theme changes.
- **Typography & Tabular Discipline**: Display headings in geometric sans (`Plus Jakarta Sans` / editorial `Times New Roman` for Vision Studio masthead), clear single-line button labels (`whitespace-nowrap`), and `tabular-nums` alignment on all USD pricing figures (`$15`, `$39`, `$119`, `$999`) and savings callouts.
- **Zero Clutter & Clean Orbs**: Zero text badges or stop buttons attached to the compact floating orb; clean white-to-blue luminance glow via pure CSS keyframe animations and hardware-composited transforms.

### Interactive Feedback & Motion

- **Floating Orb States (CSS-Only Transitions)**:
  - *Idle / Listening*: Soft pearl-white radial gradient orb with subtle breathing pulse (`scale` + soft halo).
  - *Active / Thinking / Speaking*: Smooth CSS transition to vibrant cerulean-to-royal blue glow with gentle orbital shimmer ring during autonomous tool execution.
- **Theme Radial Wipe**: 450ms–550ms `cubic-bezier(0.22, 1, 0.36, 1)` circular `clip-path` expansion centered on the clicked button.
- **Error Boundary Recovery**: Even if a child chart or browser media API fails in a restricted tab context, defensive guards prevent uncaught render exceptions so users never see `"View hit a temporary issue"`.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Host the Floating Orb Dock Directly in Voice Context**
  - *Chosen Approach*: Mount and control the floating orb dock directly inside the global Voice Provider rather than only rendering it inside the overlay component, using pure CSS keyframe animations driven by simplified `idle` (white) vs. `active` (blue) state flags.
  - *Why*: Ensures the orb remains uninterrupted across every workspace tab switch, Voice route minimization, and autonomous window transition without unmounting or flickering.
  - *Alternatives Considered*: Keeping the floating orb embedded inside the full-screen overlay — avoided because route/tab unmounts can disrupt seamless transitions and tie compact orb styling too closely to full-screen Three.js lifecycles.

- **Decision 2: Restore 3D Kinetic Sphere + Frosted Glass Bottom Dock Over Minimalist Spectrum Bars**
  - *Chosen Approach*: Restore the interactive 3D kinetic sphere visualization inside Voice Mode paired with a compact, frosted glass bottom dock for essential actions (mute, minimize to orb, close) while letting voice commands autonomously handle window opening/closing and workspace edits.
  - *Why*: Matches the flagship futuristic assistant feel requested while keeping manual fallback affordances tucked subtly into a sleek glass bar instead of crowding the center canvas.

- **Decision 3: View Transitions API Radial Clip-Path Wipe for Theme Switching**
  - *Chosen Approach*: Snapshot old/new theme states cleanly with `document.startViewTransition` animated via an expanding `circle(...)` clip-path anchored at the clicked button's pointer coordinates, paired with synchronized root/body background styling.
  - *Why*: Native GPU-composited snapshot cross-wipe prevents multi-layer flash artifacts where some cards darken faster than the canvas, delivering a cohesive luxury feel.
  - *Alternatives Considered*: Slow CSS `transition: all` on every DOM node — avoided because global transition rules cause layout sluggishness and inconsistent border/text timing.

- **Decision 4: Defensive Hydration & Browser-Context Guards for AI Agent & Vision Studio**
  - *Chosen Approach*: Harden every entry point and runtime listener inside AI Agent and Vision Studio against non-Element event targets (preventing computed-style type exceptions during touch/pointer handling), malformed local storage records, unavailable `navigator.mediaDevices` or fullscreen APIs in restricted tabs, and unmounted/zero-dimension chart containers. Also clean scroll locks reliably on every button click leading to those views.
  - *Why*: Standalone fullscreen browser tabs often enforce stricter browser feature policies or start with fresh storage/viewport states that expose edge-case exceptions inside heavy interactive studios.

- **Decision 5: Strict Four-Card USD-Only Pricing**
  - *Chosen Approach*: Strip all Rupee/INR symbols, geo-IP currency detectors, local conversion banners, and comparison tables from the pricing view, retaining only the single concise highlights line and four value-anchored USD cards.
  - *Why*: Eliminates cognitive overload and keeps eye flow locked onto savings anchors (`13% off`, `34% off flagship`, lifetime Enterprise value) and one-click checkout.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Hierarchy

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Application Root & Router                                               │
│  ├─ Body Scroll-Lock Coordinator (auto-resets on every view switch)     │
│  ├─ Theme Transition Coordinator (radial clip-path origin x, y, r)      │
│  └─ Global Voice Provider                                               │
│      ├─ Full-Screen Live Advisor (3D Kinetic Sphere + Glass Bottom Dock)│
│      ├─ Floating Orb Dock (CSS White Idle <-> Blue Active, 0 text/stop) │
│      └─ Autonomous Tool Dispatcher (Open/Close Views + Workspace Tasks) │
├─────────────────────────────────────────────────────────────────────────┤
│ Workspace Shell & Top Bar (Voice launcher removed; Theme Wipe toggle)   │
│  ├─ Overview / Expenses / Invoices / Scanner / Markets / Settings       │
│  ├─ AI Agent Studio ──► Voice Mode Entry + Resilient Chat & Chart View  │
│  ├─ Vision Studio   ──► Safe Touch/Pointer Canvas + Slide & Media Guards│
│  └─ USD Pricing     ──► 1 Highlights Line + 4 USD Cards ($15/$39/$119/$999)
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State Flows

- **Voice Visual & Autonomy State**:
  - Tracks connection mode (`full` vs `minimized` Floating Orb Dock), visual pulse mode (`white` idle/listening vs `blue` active/thinking/speaking), autonomous tool dispatch queue (`open_view`, `close_view`, `add_expense`, `create_invoice`, `scan_prompt`, `agent_prompt`, `vision_generate`, `portfolio_summary`, `stop_voice_mode`), and two-step confirmation guard strictly for destructive deletions.
  - Exposes safe retry recovery so re-opening Voice Mode after an interrupted socket or microphone refusal cleanly clears prior error locks.
- **Theme Reveal State**:
  - `toggleTheme(originEvent)` measures click coordinates relative to the viewport, sets radial CSS variables (`--theme-x`, `--theme-y`, `--theme-radius`), triggers `document.startViewTransition` to toggle the root `.dark` class atomically, and cleans up transition variables immediately on finish.
- **AI Agent & Vision Studio Safe State Hydration**:
  - Validates cached sessions, skills, connectors, mind-map nodes, and slide arrays with strict schema/fallback coercion on initialization so legacy or partial entries never throw during render.
  - Wraps global touch/pointer swipe detectors with strict DOM Element instance validation before reading computed styles, and guards media/fullscreen/chart APIs when running in fresh or restricted browser contexts.
- **Streamlined Pricing State**:
  - Retains USD PayPal order verification and free 5-generation quota status cleanly in the backend/context while removing client-side geo-IP currency conversion banners and multi-currency formatting branches from the Pricing UI.

### Interactive Component & State Mapping

- **Header Theme Button → Radial Theme Reveal**: Captures pointer/element bounds → computes max corner distance → fires atomic View Transition circular wipe → updates persisted dark/light preference with zero flash mismatch.
- **AI Agent Voice Trigger → Autonomous Voice Provider**: Opens Full-Screen **3D Kinetic Sphere + Glass Dock** → accepts spoken commands → if user requests another feature (e.g., creating an invoice or building slides), navigates to that window automatically, minimizes full view into the **Floating Orb Dock**, shifts orb CSS animation from **White → Blue → White**, and exits completely when user dictates *"stop"* or *"close"*.
- **AI Agent & Vision Studio Launch Buttons → Respective Views**: Invokes resilient view navigation + error-safe mount lifecycle (validated Element targets, sanitized storage, protected chart/media hooks) → renders immediately without triggering error fallbacks in fullscreen tabs.
- **USD Pricing Cards → PayPal USD Checkout**: Selects `$15` Monthly, `$39` Quarterly, `$119` Yearly Flagship, or `$999` Enterprise Lifetime → proceeds directly to USD checkout or free workspace onboarding.
