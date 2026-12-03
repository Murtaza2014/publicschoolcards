/**
 * Lightweight bridge connecting the web app to native Android WebView capabilities
 * when packaged as an Android APK via Capacitor.
 * - Completely inert (no-op) in normal desktop/mobile browsers.
 * - Inside the Android APK, wires `window.print()` to Android PrintManager and
 *   intercepts `<a download href="blob:...|data:...">` exports (PDF, Excel, CSV, JSON)
 *   so files save directly to the device Downloads folder.
 */

interface AndroidSchoolBridgeInterface {
  printCurrentPage: (jobName: string) => void;
  saveBase64File: (base64Data: string, fileName: string, mimeType: string) => void;
}

declare global {
  interface Window {
    AndroidSchoolBridge?: AndroidSchoolBridgeInterface;
  }
}

let initialized = false;

function guessMimeType(fileName: string, fallback = 'application/octet-stream'): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return fallback;
}

async function blobUrlToBase64(url: string): Promise<{ base64: string; mimeType: string }> {
  const response = await fetch(url);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({ base64, mimeType: blob.type || 'application/octet-stream' });
    };
    reader.onerror = () => reject(new Error('Failed to read export blob'));
    reader.readAsDataURL(blob);
  });
}

export function isRunningInsideAndroidApk(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidSchoolBridge);
}

export function initAndroidBridge(): void {
  if (initialized || typeof window === 'undefined') return;
  const bridge = window.AndroidSchoolBridge;
  if (!bridge) return;
  initialized = true;

  // 1. Wire window.print() to native Android PrintManager
  window.print = () => {
    const jobName = (document.title || 'GHS_Result_Manager_Document')
      .replace(/[^a-zA-Z0-9 _-]+/g, '')
      .trim() || 'GHS_Result_Manager_Document';
    bridge.printCurrentPage(jobName);
  };

  // 2. Intercept programmatic & user <a download="..."> clicks for PDF, Excel, CSV, and JSON exports
  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedAnchorClick(this: HTMLAnchorElement) {
    const href = this.getAttribute('href') || this.href || '';
    const downloadAttr = this.getAttribute('download');

    if (downloadAttr !== null && (href.startsWith('blob:') || href.startsWith('data:'))) {
      const fileName = downloadAttr.trim() || `GHS_Export_${Date.now()}`;
      if (href.startsWith('data:')) {
        const commaIdx = href.indexOf(',');
        const header = commaIdx >= 0 ? href.slice(5, commaIdx) : '';
        const mimeMatch = header.split(';')[0] || guessMimeType(fileName);
        const rawPayload = commaIdx >= 0 ? href.slice(commaIdx + 1) : '';
        const base64 = header.includes(';base64')
          ? rawPayload
          : window.btoa(unescape(encodeURIComponent(decodeURIComponent(rawPayload))));
        bridge.saveBase64File(base64, fileName, mimeMatch);
        return;
      }

      void blobUrlToBase64(href)
        .then(({ base64, mimeType }) => {
          bridge.saveBase64File(base64, fileName, guessMimeType(fileName, mimeType));
        })
        .catch(() => {
          originalAnchorClick.call(this);
        });
      return;
    }

    originalAnchorClick.call(this);
  };
}
