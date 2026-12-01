/**
 * Code.gs — Web App entry point and the ONLY client-callable API surface.
 * Every api* function delegates to a service through handle_() (auth + rate limit + error envelope).
 * Client-supplied identity/role/status values are never trusted; services re-check everything.
 */

function doGet(e) {
  var page;
  try {
    Auth_currentUser_();
    page = HtmlService.createHtmlOutputFromFile('index');
  } catch (err) {
    var t = HtmlService.createTemplateFromFile('login');
    t.message = err && err.name === 'AppError' ? err.message : ERR_TH.INTERNAL;
    t.code = err && err.code ? err.code : ERR.INTERNAL;
    t.schoolName = APP.SCHOOL_NAME_TH;
    page = t.evaluate();
  }
  return page
    .setTitle(APP.NAME + ' — ระบบบริหารจัดการข่าวประชาสัมพันธ์')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

// ---------- Session ----------
function apiBootstrap() {
  return handle_('bootstrap', function (user) {
    Auth_touchLogin_(user);
    var perms = Object.keys(PERM).map(function (k) { return PERM[k]; }).filter(function (p) { return Authz_can_(user, p); });
    return {
      app: { name: APP.NAME, full_name: APP.FULL_NAME, school: APP.SCHOOL_NAME_TH, env: getProp_(PROP.APP_ENV, 'production') },
      user: { user_id: user.user_id, full_name: user.full_name, email: user.email, position: user.position, phone: user.phone,
        department_id: user.department_id, roles: user.roles, roles_th: user.roles.map(function (r) { return ROLE_NAMES_TH[r]; }) },
      permissions: perms,
      is_staff: Auth_isStaff_(user),
      unread: Notify_unreadCount_(user),
      ai_enabled: toBool_(Settings_get_('ai_enabled'))
    };
  });
}

function apiLookups() { return handle_('lookups', function () { return News_lookups_(); }); }

// ---------- User portal ----------
function apiUserDashboard() { return handle_('userDashboard', function (u) { return News_userDashboard_(u); }); }
function apiSaveDraft(payload) { return handle_('saveDraft', function (u) { return News_saveDraft_(u, payload); }); }
function apiSubmitNews(newsId, rowVersion, idempotencyKey) { return handle_('submitNews', function (u) { return News_submit_(u, newsId, rowVersion, idempotencyKey); }); }
function apiListMyNews(query) { return handle_('listMyNews', function (u) { return News_listMine_(u, query); }); }
function apiGetNewsDetail(newsId) { return handle_('getNewsDetail', function (u) { return News_getDetail_(u, newsId); }); }
function apiUploadAttachment(p) { return handle_('uploadAttachment', function (u) { return News_uploadAttachment_(u, p || {}); }); }
function apiAddDriveLink(p) { return handle_('addDriveLink', function (u) { return News_addDriveLink_(u, p || {}); }); }
function apiUpdateAttachment(p) { return handle_('updateAttachment', function (u) { return News_updateAttachment_(u, p || {}); }); }
function apiDeleteAttachment(id) { return handle_('deleteAttachment', function (u) { return News_deleteAttachment_(u, id); }); }
function apiDownloadAttachment(id) { return handle_('downloadAttachment', function (u) { return News_downloadAttachment_(u, id); }); }
function apiAddComment(newsId, text, visibility) { return handle_('addComment', function (u) { return News_addComment_(u, newsId, text, visibility); }); }
function apiListNotifications(query) { return handle_('listNotifications', function (u) { return Notify_listMine_(u, query); }); }
function apiMarkNotificationsRead(ids, all) { return handle_('markRead', function (u) { return Notify_markRead_(u, ids, !!all); }); }
function apiSubmitSurvey(newsId, scores) { return handle_('submitSurvey', function (u) { return News_submitSurvey_(u, newsId, scores || {}); }); }

// ---------- Workflow ----------
function apiTransition(newsId, toStatus, remark, rowVersion) { return handle_('transition', function (u) { return News_transition_(u, newsId, toStatus, remark, rowVersion); }); }

// ---------- Admin portal ----------
function apiAdminList(query) { return handle_('adminList', function (u) { return News_listAdmin_(u, query); }); }
function apiAdminDashboard(filters) { return handle_('adminDashboard', function (u) { return Report_adminDashboard_(u, filters); }); }
function apiAssignCandidates(role) { return handle_('assignCandidates', function (u) { return Assignment_candidates_(u, role); }); }
function apiAssign(p) { return handle_('assign', function (u) { return Assignment_assign_(u, p || {}); }); }
function apiCancelAssignment(id) { return handle_('cancelAssignment', function (u) { return Assignment_cancel_(u, id); }); }
function apiSetPriority(newsId, priority, rowVersion) { return handle_('setPriority', function (u) { return Assignment_setPriority_(u, newsId, priority, rowVersion); }); }
function apiSetDue(newsId, dueAt, rowVersion) { return handle_('setDue', function (u) { return Assignment_setDue_(u, newsId, dueAt, rowVersion); }); }
function apiBoard(query) { return handle_('board', function (u) { return Assignment_board_(u, query); }); }
function apiCalendar(fromIso, toIso) { return handle_('calendar', function (u) { return Assignment_calendar_(u, fromIso, toIso); }); }
function apiExportNewsCsv(filters) { return handle_('exportCsv', function (u) { return Report_exportNewsCsv_(u, filters); }); }

// ---------- AI Content Assistant / content workspace ----------
function apiContentWorkspace(newsId) { return handle_('contentWorkspace', function (u) { return Content_workspace_(u, newsId); }); }
function apiContentGenerate(newsId, type) { return handle_('contentGenerate', function (u) { return Content_generate_(u, newsId, type); }); }
function apiContentSave(newsId, type, data, baseContentId) { return handle_('contentSave', function (u) { return Content_save_(u, newsId, type, data, baseContentId); }); }
function apiContentHistory(newsId, type) { return handle_('contentHistory', function (u) { return Content_history_(u, newsId, type); }); }
function apiContentSubmitReview(newsId, rowVersion) { return handle_('contentSubmitReview', function (u) { return Content_submitForReview_(u, newsId, rowVersion); }); }
function apiBriefSave(taskId, brief) { return handle_('briefSave', function (u) { return Content_saveBrief_(u, taskId, brief || {}); }); }
function apiPromptsList() { return handle_('promptsList', function (u) { return Prompts_list_(u); }); }
function apiPromptSave(name, content) { return handle_('promptSave', function (u) { return Prompts_save_(u, name, content); }); }

// ---------- Media production ----------
function apiMediaTasks(query) { return handle_('mediaTasks', function (u) { return Media_tasks_(u, query); }); }
function apiMediaTask(taskId) { return handle_('mediaTask', function (u) { return Media_taskDetail_(u, taskId); }); }
function apiMediaUpload(p) { return handle_('mediaUpload', function (u) { return Media_upload_(u, p || {}); }); }
function apiMediaSubmit(taskId) { return handle_('mediaSubmit', function (u) { return Media_submitTask_(u, taskId); }); }
function apiMediaDownload(versionId) { return handle_('mediaDownload', function (u) { return Media_download_(u, versionId); }); }
function apiMediaThumb(versionId) { return handle_('mediaThumb', function (u) { return Media_thumbnail_(u, versionId); }, { skipRateLimit: true }); }
function apiMediaLibrary(query) { return handle_('mediaLibrary', function (u) { return Media_library_(u, query); }); }

// ---------- Review / approval / publishing ----------
function apiReviewQueue() { return handle_('reviewQueue', function (u) { return Review_queue_(u); }); }
function apiReviewDetail(newsId) { return handle_('reviewDetail', function (u) { return Review_detail_(u, newsId); }); }
function apiReviewContent(newsId, p) { return handle_('reviewContent', function (u) { return Review_submitContent_(u, newsId, p || {}); }); }
function apiReviewMedia(versionId, p) { return handle_('reviewMedia', function (u) { return Review_submitMedia_(u, versionId, p || {}); }); }
function apiReviewFeedbackFile(reviewId) { return handle_('reviewFeedbackFile', function (u) { return Review_feedbackFile_(u, reviewId); }); }
function apiApprovalQueue() { return handle_('approvalQueue', function (u) { return Approval_queue_(u); }); }
function apiApprovalDetail(newsId) { return handle_('approvalDetail', function (u) { return Approval_detail_(u, newsId); }); }
function apiApprovalDecide(newsId, decision, remark, rowVersion) { return handle_('approvalDecide', function (u) { return Approval_decide_(u, newsId, decision, remark, rowVersion); }); }
function apiPublishQueue() { return handle_('publishQueue', function (u) { return Publishing_queue_(u); }); }
function apiPublishDetail(newsId) { return handle_('publishDetail', function (u) { return Publishing_detail_(u, newsId); }); }
function apiPublishSchedule(newsId, platformId, at) { return handle_('publishSchedule', function (u) { return Publishing_schedule_(u, newsId, platformId, at); }); }
function apiPublishRecord(newsId, platformId, p) { return handle_('publishRecord', function (u) { return Publishing_record_(u, newsId, platformId, p || {}); }); }
function apiPublishMetrics(publicationId, m) { return handle_('publishMetrics', function (u) { return Publishing_metrics_(u, publicationId, m || {}); }); }
function apiPublishEvidence(publicationId) { return handle_('publishEvidence', function (u) { return Publishing_evidence_(u, publicationId); }); }

// ---------- Reports & administration (Phase 6) ----------
function apiReportBuild(filters, kind) { return handle_('reportBuild', function (u) { return Report_build_(u, filters, kind); }); }
function apiReportExport(filters, kind, format) { return handle_('reportExport', function (u) { return Report_export_(u, filters, kind, format); }); }
function apiReportStaff() { return handle_('reportStaff', function (u) { return Report_staffOptions_(u); }); }
function apiRefDataList(table) { return handle_('refDataList', function (u) { return RefData_list_(u, table); }); }
function apiRefDataSave(table, row) { return handle_('refDataSave', function (u) { return RefData_save_(u, table, row || {}); }); }
function apiPermsMatrix() { return handle_('permsMatrix', function (u) { return Perms_matrix_(u); }); }
function apiPermsSetRole(roleId, permissionIds) { return handle_('permsSetRole', function (u) { return Perms_setRole_(u, roleId, permissionIds); }); }
function apiDiagnostics(includeAi) { return handle_('diagnostics', function (u) { return Diag_web_(u, includeAi); }, { skipRateLimit: true }); }
function apiBackupList() { return handle_('backupList', function (u) { return Backup_list_(u); }); }

// ---------- System management ----------
function apiUsersList(query) { return handle_('usersList', function (u) { return Users_list_(u, query); }); }
function apiUserSave(p) { return handle_('userSave', function (u) { return Users_save_(u, p || {}); }); }
function apiUserSetRoles(userId, roles) { return handle_('userSetRoles', function (u) { return Users_setRoles_(u, userId, roles); }); }
function apiSettingsList() { return handle_('settingsList', function (u) { return Settings_list_(u); }); }
function apiSettingUpdate(key, value) { return handle_('settingUpdate', function (u) { return Settings_update_(u, key, value); }); }
function apiAuditList(query) { return handle_('auditList', function (u) { return Audit_list_(u, query); }); }
function apiBackupNow() { return handle_('backupNow', function (u) { return Backup_manual_(u); }); }
