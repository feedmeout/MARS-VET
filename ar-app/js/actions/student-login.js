// The handlers of student-login.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "window.LoginI18n && window.LoginI18n.choose('el')": function (event) {
        window.LoginI18n && window.LoginI18n.choose('el')
    },
    "window.LoginI18n && window.LoginI18n.choose('en')": function (event) {
        window.LoginI18n && window.LoginI18n.choose('en')
    },
    "handleLogin(event)": function (event) {
        handleLogin(event)
    },
    "handleGoogleLogin()": function (event) {
        handleGoogleLogin()
    },
    "continueAsGuest()": function (event) {
        continueAsGuest()
    },
    "showScreen('register-screen')": function (event) {
        showScreen('register-screen')
    },
    "showScreen('reset-screen')": function (event) {
        showScreen('reset-screen')
    },
    "handlePasswordReset(event)": function (event) {
        handlePasswordReset(event)
    },
    "showScreen('login-screen')": function (event) {
        showScreen('login-screen')
    },
    "handleRegister(event)": function (event) {
        handleRegister(event)
    },
    "checkEmailVerified()": function (event) {
        checkEmailVerified()
    },
    "resendVerification()": function (event) {
        resendVerification()
    },
    "goToApp()": function (event) {
        goToApp()
    },
    "handleLogout()": function (event) {
        handleLogout()
    },
});
