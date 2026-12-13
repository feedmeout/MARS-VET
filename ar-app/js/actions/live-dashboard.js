// The handlers of teacher-dashboard/index.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "Dashboard.rememberClassForHub()": function (event) {
        Dashboard.rememberClassForHub()
    },
    "Dashboard.startNewSession()": function (event) {
        Dashboard.startNewSession()
    },
    "Dashboard.lockCurrentSession()": function (event) {
        Dashboard.lockCurrentSession()
    },
    "Dashboard.unlockCurrentSession()": function (event) {
        Dashboard.unlockCurrentSession()
    },
    "Dashboard.endCurrentSession()": function (event) {
        Dashboard.endCurrentSession()
    },
    "Dashboard.broadcastMessage()": function (event) {
        Dashboard.broadcastMessage()
    },
    "Dashboard.exportSession()": function (event) {
        Dashboard.exportSession()
    },
    "window.MarsI18n && window.MarsI18n.choose('el')": function (event) {
        window.MarsI18n && window.MarsI18n.choose('el')
    },
    "window.MarsI18n && window.MarsI18n.choose('en')": function (event) {
        window.MarsI18n && window.MarsI18n.choose('en')
    },
    "Dashboard._activateOnKey(event, this)": function (event) {
        Dashboard._activateOnKey(event, this)
    },
    "Dashboard.showNeedsAttention()": function (event) {
        Dashboard.showNeedsAttention()
    },
    "Dashboard.filterGroups(this.value)": function (event) {
        Dashboard.filterGroups(this.value)
    },
    "Dashboard.closeTeamSheet()": function (event) {
        Dashboard.closeTeamSheet()
    },
    "Dashboard.sendHint()": function (event) {
        Dashboard.sendHint()
    },
    "Dashboard.sendEncouragement()": function (event) {
        Dashboard.sendEncouragement()
    },
    "Dashboard.requestAttention()": function (event) {
        Dashboard.requestAttention()
    },
    "Dashboard.openGroupMessageModal()": function (event) {
        Dashboard.openGroupMessageModal()
    },
    "Dashboard.sendGroupMessage()": function (event) {
        Dashboard.sendGroupMessage()
    },
    "Dashboard.setScaffolding('high')": function (event) {
        Dashboard.setScaffolding('high')
    },
    "Dashboard.setScaffolding('low')": function (event) {
        Dashboard.setScaffolding('low')
    },
    "Dashboard.toggleTrails(this.checked)": function (event) {
        Dashboard.toggleTrails(this.checked)
    },
    "Dashboard.filterActivity(this.value)": function (event) {
        Dashboard.filterActivity(this.value)
    },
    "Dashboard.closeModal('broadcast-modal')": function (event) {
        Dashboard.closeModal('broadcast-modal')
    },
    "Dashboard.sendBroadcast()": function (event) {
        Dashboard.sendBroadcast()
    },
    "Dashboard.closeModal('group-message-modal')": function (event) {
        Dashboard.closeModal('group-message-modal')
    },
    "Dashboard.selectQuickMessage('Εξαιρετική ομαδική δουλειά! Συνεχίστε έτσι!')": function (event) {
        Dashboard.selectQuickMessage('Εξαιρετική ομαδική δουλειά! Συνεχίστε έτσι!')
    },
    "Dashboard.selectQuickMessage('Συζητήστε μεταξύ σας τι βρήκε ο καθένας πριν συνεχίσετε.')": function (event) {
        Dashboard.selectQuickMessage('Συζητήστε μεταξύ σας τι βρήκε ο καθένας πριν συνεχίσετε.')
    },
    "Dashboard.selectQuickMessage('Με την ησυχία σας — συζητήστε πριν προχωρήσετε.')": function (event) {
        Dashboard.selectQuickMessage('Με την ησυχία σας — συζητήστε πριν προχωρήσετε.')
    },
    "Dashboard.selectQuickMessage('Κοιτάξτε ξανά τη σκηνή για στοιχεία που ίσως σας ξέφυγαν.')": function (event) {
        Dashboard.selectQuickMessage('Κοιτάξτε ξανά τη σκηνή για στοιχεία που ίσως σας ξέφυγαν.')
    },
    "Dashboard.sendModalGroupMessage()": function (event) {
        Dashboard.sendModalGroupMessage()
    },
    "Dashboard.closeModal('alert-modal')": function (event) {
        Dashboard.closeModal('alert-modal')
    },
    "Dashboard.dismissAlert()": function (event) {
        Dashboard.dismissAlert()
    },
    "Dashboard.resolveAlert()": function (event) {
        Dashboard.resolveAlert()
    },
});
