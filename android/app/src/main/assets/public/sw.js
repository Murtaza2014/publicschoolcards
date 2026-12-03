/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "aa58e175e2ba9e6093b070447dac356b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aa58e175e2ba9e6093b070447dac356b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "5b6b4ca7fac0a1a165bea5d35e985ff9"
  }, {
    "url": "index.html",
    "revision": "757dfd39606d120e2bf7adfd1336e6ad"
  }, {
    "url": "icon.svg",
    "revision": "dd837d22c22c862b8422d3188f351c60"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "fd1c6db3f14ceb957342dff2199c62bf"
  }, {
    "url": "src/assets/images/school_emblem_crest_1795838190946.jpg",
    "revision": "1112a36272c52bb26681ce12204f6759"
  }, {
    "url": "src/assets/images/pwa_app_icon_1795838189955.jpg",
    "revision": "8d1759888abfc9738ef24da6c47f5162"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BQJV6A36.js",
    "revision": null
  }, {
    "url": "assets/index.es-Cmd5tR_X.js",
    "revision": null
  }, {
    "url": "assets/index-T6-rhO8-.css",
    "revision": null
  }, {
    "url": "assets/index-CUrbHQkz.js",
    "revision": null
  }, {
    "url": "assets/html2canvas-0_EkccJg.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "fd1c6db3f14ceb957342dff2199c62bf"
  }, {
    "url": "icon.svg",
    "revision": "dd837d22c22c862b8422d3188f351c60"
  }, {
    "url": "pwa-192x192.png",
    "revision": "5b6b4ca7fac0a1a165bea5d35e985ff9"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aa58e175e2ba9e6093b070447dac356b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "aa58e175e2ba9e6093b070447dac356b"
  }, {
    "url": "manifest.webmanifest",
    "revision": "1cbe60f620f9f83d01af5074b44f3898"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//, /^\/assets\//, /^\/src\//, /^\/@/, /^\/node_modules\//, /\/[^/?]+\.[^/]+$/]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
