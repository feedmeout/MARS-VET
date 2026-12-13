// Part of hub.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
try { document.getElementById('help-research-mode-toggle').checked = localStorage.getItem('mvet-research-mode') === '1'; } catch (e) { /* storage unavailable: off */ }
