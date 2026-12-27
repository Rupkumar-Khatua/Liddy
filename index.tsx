import React from 'react';
import ReactDOM from 'react-dom/client';
import './src/index.css';
import App from './App';

// Protect React 19 DOM reconciliation against browser auto-translate / Google Translate
// wrapping text nodes in <font> elements, which otherwise throws NotFoundError on button switches.
if (typeof Node === 'function' && Node.prototype && !(window as any).__liddyDomTranslateGuard) {
  (window as any).__liddyDomTranslateGuard = true;
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child && child.parentNode !== this) {
      if (typeof console !== 'undefined') {
        console.warn('Skipped detached removeChild (likely external DOM/translation wrapper):', child);
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (typeof console !== 'undefined') {
        console.warn('Recovered detached insertBefore (likely external DOM/translation wrapper):', referenceNode);
      }
      return this.appendChild(newNode) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

try {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
} catch (err: any) {
  const recoveryFn = (window as any).__liddyShowBootRecovery;
  if (typeof recoveryFn === 'function') {
    recoveryFn(err?.message || 'Unable to start the Liddy interface.');
  } else {
    throw err;
  }
}