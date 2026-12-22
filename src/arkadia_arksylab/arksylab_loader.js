// arkadia_arksylab — loader modulow ESM w swiecie izolowanym rozszerzenia.
// MAIN world nie widzi chrome.runtime, dlatego loader pracuje w swiecie
// izolowanym (brak "world" w manifescie) i wstawia <script type="module">
// z adresem chrome.runtime.getURL('arksylab_main.js') do wspolnego DOM.
(function () {
  'use strict';

  if (window.__arkadia_arksylab_loader__) return;
  window.__arkadia_arksylab_loader__ = true;

  var url = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
      url = chrome.runtime.getURL('arksylab_main.js');
    }
  } catch (e) { /* loader nigdy nie moze przerwac klienta */ }

  if (!url || !document.documentElement) return;

  var s = document.createElement('script');
  s.type = 'module';
  s.src = url;
  document.documentElement.appendChild(s);
})();
