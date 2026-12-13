// The handlers of analytics/teacher-dashboard.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "window.MarsI18n && window.MarsI18n.choose('el')": function (event) {
        window.MarsI18n && window.MarsI18n.choose('el')
    },
    "window.MarsI18n && window.MarsI18n.choose('en')": function (event) {
        window.MarsI18n && window.MarsI18n.choose('en')
    },
    "refreshData()": function (event) {
        refreshData()
    },
    "toggleLADemoMode()": function (event) {
        toggleLADemoMode()
    },
    "exportData()": function (event) {
        exportData()
    },
    "showResearchExportPanel()": function (event) {
        showResearchExportPanel()
    },
    "clearDemoData()": function (event) {
        clearDemoData()
    },
    "switchTab('overview')": function (event) {
        switchTab('overview')
    },
    "switchTab('teams')": function (event) {
        switchTab('teams')
    },
    "switchTab('collaboration')": function (event) {
        switchTab('collaboration')
    },
    "switchTab('language')": function (event) {
        switchTab('language')
    },
    "switchTab('grades')": function (event) {
        switchTab('grades')
    },
    "recalculateGrades()": function (event) {
        recalculateGrades()
    },
    "exportGrades()": function (event) {
        exportGrades()
    },
    "closeSubmissionModal()": function (event) {
        closeSubmissionModal()
    },
});

// The markup the dashboard's own script writes (js/pages/analytics-dashboard/controller.js).
MVActions.define({
    "openSubmissionModal(Number(this.dataset.index))": function (event) {
        openSubmissionModal(Number(this.dataset.index))
    },
    "exportTableJSON('learning_analytics')": function (event) {
        exportTableJSON('learning_analytics')
    },
    "exportTableCSV('learning_analytics')": function (event) {
        exportTableCSV('learning_analytics')
    },
    "exportTableJSON('rashomon_sharing')": function (event) {
        exportTableJSON('rashomon_sharing')
    },
    "exportTableCSV('rashomon_sharing')": function (event) {
        exportTableCSV('rashomon_sharing')
    },
    "exportTableJSON('session_log')": function (event) {
        exportTableJSON('session_log')
    },
    "exportTableCSV('session_log')": function (event) {
        exportTableCSV('session_log')
    },
    "exportAnalysisDataset('json')": function (event) {
        exportAnalysisDataset('json')
    },
    "exportAnalysisDataset('csv')": function (event) {
        exportAnalysisDataset('csv')
    },
    "exportManipulationCheckDataset('json')": function (event) {
        exportManipulationCheckDataset('json')
    },
    "exportManipulationCheckDataset('csv')": function (event) {
        exportManipulationCheckDataset('csv')
    },
    "exportObserverCodingDataset('json')": function (event) {
        exportObserverCodingDataset('json')
    },
    "exportObserverCodingDataset('csv')": function (event) {
        exportObserverCodingDataset('csv')
    },
    "downloadAllResearchTables()": function (event) {
        downloadAllResearchTables()
    },
    "closeResearchExportPanel()": function (event) {
        closeResearchExportPanel()
    },
    "exportAllTablesJSON()": function (event) {
        exportAllTablesJSON()
    },
    "exportAllTablesCSV()": function (event) {
        exportAllTablesCSV()
    },
});
