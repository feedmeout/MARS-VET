// The next station opens in this page. Other stories open a new page.
(function () {
    const id = new URLSearchParams(location.search).get('scenario') || 'hvac-refrigeration-01';
    const files = Array.from(document.getElementById('scene-files').content.querySelectorAll('script'));
    const stations = files.filter(s => s.getAttribute('src').startsWith('js/ar-scenes/' + id + '_'));
    const catalogue = id.startsWith('tourism-') ? 'scenarios-tourism.js' : 'scenarios-hvac.js';
    // Keep the full set for custom stories. Only markup from the template runs.
    for (const script of files) {
        if (!stations.length || stations.includes(script) || script.getAttribute('src') === catalogue) {
            document.write(script.outerHTML);
        }
    }
})();
