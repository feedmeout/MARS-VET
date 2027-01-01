// The handlers of hub.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "location.reload()": function (event) {
        location.reload()
    },
    "dismissUpdate()": function (event) {
        dismissUpdate()
    },
    "hubEditSchool()": function (event) {
        hubEditSchool()
    },
    "window.HubI18n && window.HubI18n.choose('el')": function (event) {
        window.HubI18n && window.HubI18n.choose('el')
    },
    "window.HubI18n && window.HubI18n.choose('en')": function (event) {
        window.HubI18n && window.HubI18n.choose('en')
    },
    "handleLogout()": function (event) {
        handleLogout()
    },
    "location.reload(true)": function (event) {
        location.reload(true)
    },
    "showTab('my-classes', this)": function (event) {
        showTab('my-classes', this)
    },
    "showTab('students', this)": function (event) {
        showTab('students', this)
    },
    "showTab('content-library', this)": function (event) {
        showTab('content-library', this)
    },
    "showTab('analytics-hub', this)": function (event) {
        showTab('analytics-hub', this)
    },
    "showTab('help', this)": function (event) {
        showTab('help', this)
    },
    "showTab('admin', this)": function (event) {
        showTab('admin', this)
    },
    "mcV2OpenCreateClassModal()": function (event) {
        mcV2OpenCreateClassModal()
    },
    "mcToggleAttnRail()": function (event) {
        mcToggleAttnRail()
    },
    "mcV2CloseCreateClassModal()": function (event) {
        mcV2CloseCreateClassModal()
    },
    "if (event.key === 'Escape') mcV2CloseCreateClassModal()": function (event) {
        if (event.key === 'Escape') mcV2CloseCreateClassModal()
    },
    "if (event.key === 'Enter') mcV2SubmitCreateClass()": function (event) {
        if (event.key === 'Enter') mcV2SubmitCreateClass()
    },
    "mcV2SyncNewClassLocks()": function (event) {
        mcV2SyncNewClassLocks()
    },
    "mcV2SubmitCreateClass()": function (event) {
        mcV2SubmitCreateClass()
    },
    "clSwitchSubtab('subjects-manager', this)": function (event) {
        clSwitchSubtab('subjects-manager', this)
    },
    "clSwitchSubtab('content-editor', this)": function (event) {
        clSwitchSubtab('content-editor', this)
    },
    "clSwitchSubtab('scene-builder', this)": function (event) {
        clSwitchSubtab('scene-builder', this)
    },
    "clSwitchSubtab('instructional-materials', this)": function (event) {
        clSwitchSubtab('instructional-materials', this)
    },
    "showStoryMode('create')": function (event) {
        showStoryMode('create')
    },
    "showStoryMode('edit')": function (event) {
        showStoryMode('edit')
    },
    "showStoryMode('templates')": function (event) {
        showStoryMode('templates')
    },
    "goToStep(1)": function (event) {
        goToStep(1)
    },
    "goToStep(2)": function (event) {
        goToStep(2)
    },
    "goToStep(3)": function (event) {
        goToStep(3)
    },
    "goToStep(4)": function (event) {
        goToStep(4)
    },
    "goToStep(5)": function (event) {
        goToStep(5)
    },
    "goToStep(6)": function (event) {
        goToStep(6)
    },
    "handleOtherOption(this, 'story-specialization-other')": function (event) {
        handleOtherOption(this, 'story-specialization-other')
    },
    "removeCharacter(this)": function (event) {
        removeCharacter(this)
    },
    "addCharacter()": function (event) {
        addCharacter()
    },
    "removeDecisionPoint(this)": function (event) {
        removeDecisionPoint(this)
    },
    "addDecisionPoint()": function (event) {
        addDecisionPoint()
    },
    "this.parentElement.remove()": function (event) {
        this.parentElement.remove()
    },
    "addMediaItem(1)": function (event) {
        addMediaItem(1)
    },
    "addMediaItem(2)": function (event) {
        addMediaItem(2)
    },
    "this.parentElement.parentElement.remove()": function (event) {
        this.parentElement.parentElement.remove()
    },
    "addVocabItemNew()": function (event) {
        addVocabItemNew()
    },
    "previewFullStory()": function (event) {
        previewFullStory()
    },
    "saveStoryDraft()": function (event) {
        saveStoryDraft()
    },
    "exportStoryJSON()": function (event) {
        exportStoryJSON()
    },
    "publishStory()": function (event) {
        publishStory()
    },
    "previousStep()": function (event) {
        previousStep()
    },
    "nextStep()": function (event) {
        nextStep()
    },
    "pickScenarioForEdit()": function (event) {
        pickScenarioForEdit()
    },
    "goToEditTab(1)": function (event) {
        goToEditTab(1)
    },
    "goToEditTab(2)": function (event) {
        goToEditTab(2)
    },
    "goToEditTab(3)": function (event) {
        goToEditTab(3)
    },
    "goToEditTab(4)": function (event) {
        goToEditTab(4)
    },
    "goToEditTab(5)": function (event) {
        goToEditTab(5)
    },
    "goToEditTab(6)": function (event) {
        goToEditTab(6)
    },
    "addEditCharacter()": function (event) {
        addEditCharacter()
    },
    "renderEditRoleChecks()": function (event) {
        renderEditRoleChecks()
    },
    "updateEditExpected(Number(this.dataset.index), this.dataset.part, this.value)": function (event) {
        updateEditExpected(Number(this.dataset.index), this.dataset.part, this.value)
    },
    "switchRoleInfoLocation(this.value)": function (event) {
        switchRoleInfoLocation(this.value)
    },
    "switchWritingLocation(this.value)": function (event) {
        switchWritingLocation(this.value)
    },
    "addEditDecisionPoint()": function (event) {
        addEditDecisionPoint()
    },
    "switchARContentLocation(this.value)": function (event) {
        switchARContentLocation(this.value)
    },
    "addARImage()": function (event) {
        addARImage()
    },
    "addARVideo()": function (event) {
        addARVideo()
    },
    "addVocabItem()": function (event) {
        addVocabItem()
    },
    "updateHelperWords(this.value)": function (event) {
        updateHelperWords(this.value)
    },
    "prevEditTab()": function (event) {
        prevEditTab()
    },
    "resetScenarioChanges()": function (event) {
        resetScenarioChanges()
    },
    "saveScenarioChanges()": function (event) {
        saveScenarioChanges()
    },
    "nextEditTab()": function (event) {
        nextEditTab()
    },
    "this.style.borderColor='var(--primary)'": function (event) {
        this.style.borderColor='var(--primary)'
    },
    "this.style.borderColor='transparent'": function (event) {
        this.style.borderColor='transparent'
    },
    "selectTemplate('guided-protocol')": function (event) {
        selectTemplate('guided-protocol')
    },
    "this.style.borderColor='var(--accent)'": function (event) {
        this.style.borderColor='var(--accent)'
    },
    "selectTemplate('reconstruction')": function (event) {
        selectTemplate('reconstruction')
    },
    "this.style.borderColor='#4E5F94'": function (event) {
        this.style.borderColor='#4E5F94'
    },
    "selectTemplate('parallel-worlds')": function (event) {
        selectTemplate('parallel-worlds')
    },
    "this.style.borderColor='var(--secondary)'": function (event) {
        this.style.borderColor='var(--secondary)'
    },
    "selectTemplate('inheritance')": function (event) {
        selectTemplate('inheritance')
    },
    "this.style.borderColor='#B3261E'": function (event) {
        this.style.borderColor='#B3261E'
    },
    "selectTemplate('ripple')": function (event) {
        selectTemplate('ripple')
    },
    "this.style.borderColor='#319795'": function (event) {
        this.style.borderColor='#319795'
    },
    "selectTemplate('confluence')": function (event) {
        selectTemplate('confluence')
    },
    "openSubjectEditor()": function (event) {
        openSubjectEditor()
    },
    "closeSubjectEditor()": function (event) {
        closeSubjectEditor()
    },
    "saveSubject()": function (event) {
        saveSubject()
    },
    "sbPickScenario()": function (event) {
        sbPickScenario()
    },
    "sbPickLocation()": function (event) {
        sbPickLocation()
    },
    "sbSelectLocation()": function (event) {
        sbSelectLocation()
    },
    "sbHandleImageUpload(this)": function (event) {
        sbHandleImageUpload(this)
    },
    "sbOpenLibrary(this)": function (event) {
        sbOpenLibrary(this)
    },
    "sbModeKey(event)": function (event) {
        sbModeKey(event)
    },
    "sbSetMode('hotspots')": function (event) {
        sbSetMode('hotspots')
    },
    "sbSetMode('objects')": function (event) {
        sbSetMode('objects')
    },
    "sbSetPoolQuery(this.value)": function (event) {
        sbSetPoolQuery(this.value)
    },
    "sbPoolSearchKey(event)": function (event) {
        sbPoolSearchKey(event)
    },
    "sbRenderPreview()": function (event) {
        sbRenderPreview()
    },
    "sbDeleteScene()": function (event) {
        sbDeleteScene()
    },
    "sbSaveScene()": function (event) {
        sbSaveScene()
    },
    "switchMaterialsTab('qr-section', this)": function (event) {
        switchMaterialsTab('qr-section', this)
    },
    "switchMaterialsTab('cards-section', this)": function (event) {
        switchMaterialsTab('cards-section', this)
    },
    "generateQRs()": function (event) {
        generateQRs()
    },
    "printQRs()": function (event) {
        printQRs()
    },
    "pmStoryVersionChanged()": function (event) {
        pmStoryVersionChanged()
    },
    "pmPrintChanged()": function (event) {
        pmPrintChanged()
    },
    "printPhysicalCards('team')": function (event) {
        printPhysicalCards('team')
    },
    "printPhysicalCards('teacher')": function (event) {
        printPhysicalCards('teacher')
    },
    "ahSwitchSubtab('analytics', this)": function (event) {
        ahSwitchSubtab('analytics', this)
    },
    "ahSwitchSubtab('leaderboard', this)": function (event) {
        ahSwitchSubtab('leaderboard', this)
    },
    "ahSwitchSubtab('data', this)": function (event) {
        ahSwitchSubtab('data', this)
    },
    "switchDataTab('session')": function (event) {
        switchDataTab('session')
    },
    "switchDataTab('collaboration')": function (event) {
        switchDataTab('collaboration')
    },
    "switchDataTab('storytelling')": function (event) {
        switchDataTab('storytelling')
    },
    "switchDataTab('language')": function (event) {
        switchDataTab('language')
    },
    "switchDataTab('writing')": function (event) {
        switchDataTab('writing')
    },
    "switchDataTab('navigation')": function (event) {
        switchDataTab('navigation')
    },
    "mcHelpGo('new-class')": function (event) {
        mcHelpGo('new-class')
    },
    "mcHelpGo('teams')": function (event) {
        mcHelpGo('teams')
    },
    "mcHelpGo('settings')": function (event) {
        mcHelpGo('settings')
    },
    "mcHelpGo('print')": function (event) {
        mcHelpGo('print')
    },
    "mcHelpGo('session')": function (event) {
        mcHelpGo('session')
    },
    "subjHelpGo('subject')": function (event) {
        subjHelpGo('subject')
    },
    "subjHelpGo('story')": function (event) {
        subjHelpGo('story')
    },
    "subjHelpGo('scene')": function (event) {
        subjHelpGo('scene')
    },
    "subjHelpGo('class')": function (event) {
        subjHelpGo('class')
    },
    "mcSetResearchMode(this.checked)": function (event) {
        mcSetResearchMode(this.checked)
    },
    "mcSetTeacherPin()": function (event) {
        mcSetTeacherPin()
    },
    "loadTeacherList()": function (event) {
        loadTeacherList()
    },
    "exportDataCSV()": function (event) {
        exportDataCSV()
    },
    "exportDataJSON()": function (event) {
        exportDataJSON()
    },
});

// The markup the hub's own scripts write (js/pages/hub/controller.js).
MVActions.define({
    "MCAllStudents.filter(this.value)": function (event) {
        MCAllStudents.filter(this.value)
    },
    "gotoTab('my-classes')": function (event) {
        gotoTab('my-classes')
    },
    "mcSelectClass(this.dataset.className)": function (event) {
        mcSelectClass(this.dataset.className)
    },
    "sbSetObjectMotion(this.value)": function (event) {
        sbSetObjectMotion(this.value)
    },
    "sbSetObjectSize(this.value)": function (event) {
        sbSetObjectSize(this.value)
    },
    "sbRemoveObject()": function (event) {
        sbRemoveObject()
    },
    "sbSetHotspotRoles(Number(this.dataset.hotspot), this.value)": function (event) {
        sbSetHotspotRoles(Number(this.dataset.hotspot), this.value)
    },
    "sbRemoveHotspot(Number(this.dataset.hotspot))": function (event) {
        sbRemoveHotspot(Number(this.dataset.hotspot))
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'en', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'en', this.value)
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'el', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'el', this.value)
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'en', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'en', this.value)
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'el', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'el', this.value)
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'en', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'en', this.value)
    },
    "sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'el', this.value)": function (event) {
        sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'el', this.value)
    },
    "sbSetHotspotScalar(Number(this.dataset.hotspot), 'keyDetailRole', this.value)": function (event) {
        sbSetHotspotScalar(Number(this.dataset.hotspot), 'keyDetailRole', this.value)
    },
    "sbSetHotspotScalar(Number(this.dataset.hotspot), 'vocab', this.value)": function (event) {
        sbSetHotspotScalar(Number(this.dataset.hotspot), 'vocab', this.value)
    },
    "sbSetHotspotAnim(Number(this.dataset.hotspot), 'type', this.value)": function (event) {
        sbSetHotspotAnim(Number(this.dataset.hotspot), 'type', this.value)
    },
    "sbSetHotspotAnim(Number(this.dataset.hotspot), 'status', this.value)": function (event) {
        sbSetHotspotAnim(Number(this.dataset.hotspot), 'status', this.value)
    },
    "sbSetHotspotAnimText(Number(this.dataset.hotspot), 'en', this.value)": function (event) {
        sbSetHotspotAnimText(Number(this.dataset.hotspot), 'en', this.value)
    },
    "sbSetHotspotAnimText(Number(this.dataset.hotspot), 'el', this.value)": function (event) {
        sbSetHotspotAnimText(Number(this.dataset.hotspot), 'el', this.value)
    },
    "sbSetHotspotAnim(Number(this.dataset.hotspot), 'dir', this.value)": function (event) {
        sbSetHotspotAnim(Number(this.dataset.hotspot), 'dir', this.value)
    },
    "MCStudentRoster.selectAllShown(this.checked)": function (event) {
        MCStudentRoster.selectAllShown(this.checked)
    },
    "MCStudentRoster._moveTarget = this.value": function (event) {
        MCStudentRoster._moveTarget = this.value
    },
    "MCStudentRoster.moveSelected()": function (event) {
        MCStudentRoster.moveSelected()
    },
    "MCStudentRoster._formSize = this.value": function (event) {
        MCStudentRoster._formSize = this.value
    },
    "MCStudentRoster.formTeams()": function (event) {
        MCStudentRoster.formTeams()
    },
    "MCStudentRoster.takeAllOff()": function (event) {
        MCStudentRoster.takeAllOff()
    },
    "MCStudentRoster.filter(this.value)": function (event) {
        MCStudentRoster.filter(this.value)
    },
    "MCStudentRoster.refresh()": function (event) {
        MCStudentRoster.refresh()
    },
    "MCStudentRoster.queueAssign(this.dataset.email, this.value)": function (event) {
        MCStudentRoster.queueAssign(this.dataset.email, this.value)
    },
    "MCStudentRoster.toggleSelect(this.dataset.email, this.checked)": function (event) {
        MCStudentRoster.toggleSelect(this.dataset.email, this.checked)
    },
    "MCStudentRoster.takeOffTeam(this.dataset.email, this.dataset.team)": function (event) {
        MCStudentRoster.takeOffTeam(this.dataset.email, this.dataset.team)
    },
    "mcStartClassSession()": function (event) {
        mcStartClassSession()
    },
    "mcV2OpenLiveDashboard()": function (event) {
        mcV2OpenLiveDashboard()
    },
    "endClassSession()": function (event) {
        endClassSession()
    },
    "mcOpenPrintForClass()": function (event) {
        mcOpenPrintForClass()
    },
    "mcOpenLiveClass()": function (event) {
        mcOpenLiveClass()
    },
    "mcV2ResetDefaultClass()": function (event) {
        mcV2ResetDefaultClass()
    },
    "mcSettingsDeleteClass()": function (event) {
        mcSettingsDeleteClass()
    },
    "mcSettingsAssignCondition(this.value)": function (event) {
        mcSettingsAssignCondition(this.value)
    },
    "mcSettingsUpdateWeek(this.value)": function (event) {
        mcSettingsUpdateWeek(this.value)
    },
    "mcSessionMoveWeek()": function (event) {
        mcSessionMoveWeek()
    },
    "mcSettingsUpdateCefrLevel(this.value)": function (event) {
        mcSettingsUpdateCefrLevel(this.value)
    },
    "mcSettingsUpdateInfoMode(this.value)": function (event) {
        mcSettingsUpdateInfoMode(this.value)
    },
    "mcSettingsUpdateDeliberation(this.value)": function (event) {
        mcSettingsUpdateDeliberation(this.value)
    },
    "mcSettingsUpdateWeights(this.value)": function (event) {
        mcSettingsUpdateWeights(this.value)
    },
    "if (event.key === 'Enter') mcSettingsRenameClass();": function (event) {
        if (event.key === 'Enter') mcSettingsRenameClass();
    },
    "mcSettingsRenameClass()": function (event) {
        mcSettingsRenameClass()
    },
    "mcLoadPendingSubmissions()": function (event) {
        mcLoadPendingSubmissions()
    },
    "mcRenderGradingSubtab()": function (event) {
        mcRenderGradingSubtab()
    },
    "mcPpRefreshRoster()": function (event) {
        mcPpRefreshRoster()
    },
    "mcPpSave()": function (event) {
        mcPpSave()
    },
    "mcPpoLoad()": function (event) {
        mcPpoLoad()
    },
    "mcPpoSave()": function (event) {
        mcPpoSave()
    },
    "mcPpdFind()": function (event) {
        mcPpdFind()
    },
    "gradeTeamReport(this.dataset.gid)": function (event) {
        gradeTeamReport(this.dataset.gid)
    },
    "mcToggleGradedShowAll()": function (event) {
        mcToggleGradedShowAll()
    },
    "mcClassTabKey(event)": function (event) {
        mcClassTabKey(event)
    },
    "mcV2ShowTab(this.dataset.tab)": function (event) {
        mcV2ShowTab(this.dataset.tab)
    },
    "makeAdmin(this.dataset.teacherId)": function (event) {
        makeAdmin(this.dataset.teacherId)
    },
    "revokeTeacher(this.dataset.teacherId)": function (event) {
        revokeTeacher(this.dataset.teacherId)
    },
    "approveTeacher(this.dataset.teacherId)": function (event) {
        approveTeacher(this.dataset.teacherId)
    },
    "dismissPendingTeacher(this.dataset.teacherId)": function (event) {
        dismissPendingTeacher(this.dataset.teacherId)
    },
    "updateMediaURL(Number(this.dataset.index), this.value)": function (event) {
        updateMediaURL(Number(this.dataset.index), this.value)
    },
    "updateMediaCaption(Number(this.dataset.index), this.value)": function (event) {
        updateMediaCaption(Number(this.dataset.index), this.value)
    },
    "removeARImage(Number(this.dataset.index))": function (event) {
        removeARImage(Number(this.dataset.index))
    },
    "updateVocabItem(Number(this.dataset.index), 'term', this.value)": function (event) {
        updateVocabItem(Number(this.dataset.index), 'term', this.value)
    },
    "updateVocabItem(Number(this.dataset.index), 'definition', this.value)": function (event) {
        updateVocabItem(Number(this.dataset.index), 'definition', this.value)
    },
    "removeVocabItem(Number(this.dataset.index))": function (event) {
        removeVocabItem(Number(this.dataset.index))
    },
    "removeEditCharacter(Number(this.dataset.index))": function (event) {
        removeEditCharacter(Number(this.dataset.index))
    },
    "updateEditCharacter(Number(this.dataset.index), 'name', this.value)": function (event) {
        updateEditCharacter(Number(this.dataset.index), 'name', this.value)
    },
    "updateEditCharacter(Number(this.dataset.index), 'role', this.value)": function (event) {
        updateEditCharacter(Number(this.dataset.index), 'role', this.value)
    },
    "updateEditCharacter(Number(this.dataset.index), 'line', this.value)": function (event) {
        updateEditCharacter(Number(this.dataset.index), 'line', this.value)
    },
    "updateEditCharacter(Number(this.dataset.index), 'station', this.value)": function (event) {
        updateEditCharacter(Number(this.dataset.index), 'station', this.value)
    },
    "updateEditScene(Number(this.dataset.index), 'name', this.value)": function (event) {
        updateEditScene(Number(this.dataset.index), 'name', this.value)
    },
    "updateEditScene(Number(this.dataset.index), 'introduction', this.value)": function (event) {
        updateEditScene(Number(this.dataset.index), 'introduction', this.value)
    },
    "autoExpandTextarea(this)": function (event) {
        autoExpandTextarea(this)
    },
    "updateEditScene(Number(this.dataset.index), 'scenario', this.value)": function (event) {
        updateEditScene(Number(this.dataset.index), 'scenario', this.value)
    },
    "updateEditDecisionPoint(Number(this.dataset.index), 'location', this.value)": function (event) {
        updateEditDecisionPoint(Number(this.dataset.index), 'location', this.value)
    },
    "updateEditDecisionPoint(Number(this.dataset.index), 'question', this.value)": function (event) {
        updateEditDecisionPoint(Number(this.dataset.index), 'question', this.value)
    },
    "updateEditDecisionPoint(Number(this.dataset.index), 'options', this.value, Number(this.dataset.option))": function (event) {
        updateEditDecisionPoint(Number(this.dataset.index), 'options', this.value, Number(this.dataset.option))
    },
    "previewEditDecision(Number(this.dataset.index))": function (event) {
        previewEditDecision(Number(this.dataset.index))
    },
    "chooseEditAnswer(Number(this.dataset.index), this.value)": function (event) {
        chooseEditAnswer(Number(this.dataset.index), this.value)
    },
    "updateEditFeedback(Number(this.dataset.index), Number(this.dataset.option), this.dataset.lang, this.value)": function (event) {
        updateEditFeedback(Number(this.dataset.index), Number(this.dataset.option), this.dataset.lang, this.value)
    },
    "addEditDecisionOption(Number(this.dataset.index))": function (event) {
        addEditDecisionOption(Number(this.dataset.index))
    },
    "removeEditDecisionOption(Number(this.dataset.index), Number(this.dataset.option))": function (event) {
        removeEditDecisionOption(Number(this.dataset.index), Number(this.dataset.option))
    },
    "removeEditDecisionPoint(Number(this.dataset.index))": function (event) {
        removeEditDecisionPoint(Number(this.dataset.index))
    },
    "clearTemplate()": function (event) {
        clearTemplate()
    },
});
